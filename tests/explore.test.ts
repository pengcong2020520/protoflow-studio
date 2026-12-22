import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { branch, busy } from '../shared/project'
import { clean } from '../server/graph/sanitize'
const root = mkdtempSync(join(tmpdir(), 'protoflow-test-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { configure, settings } = await import('../server/harness/registry')
const { explore, signature } = await import('../server/workflow/explore')
after(() => rmSync(root, { recursive: true, force: true }))
test('探索、重选、融合和向下展开均校验三个不同配方', async () => {
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('习惯打卡', '阅读和散步')
  for (let i = 0; i < 4; i++) {
    const round = p.rounds.at(-1)
    if (i === 3) p.selected = round!.id + ':A'
    explore(p, i === 2 ? { fusion: [round!.id + ':A', round!.id + ':C'], prompt: '混合' } : {})
    assert.throws(() => explore(p), /已有任务/)
    while (busy(p)) await wait(5)
    assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
    assert.equal(p.rounds[i].cards.length, 3)
  }
  assert.equal(branch(p, p.rounds[3].id + ':B').length, 2)
  assert.equal(new Set(p.rounds.flatMap((r) => r.cards.map((c) => signature(c.recipe)))).size, 12)
  assert.throws(() => explore(p, { fusion: ['bad'] }))
})
test('不信任原型中的脚本、远程资源及事件属性', () => {
  assert.equal(
    clean(
      '<img src="file:///private"><button onclick="evil()" style="background:url(//evil)" data-action="go">前进</button><script>evil()</script>',
    ),
    '<button data-action="go">前进</button>',
  )
})
test('生成期间的对话按提交顺序排队，已发起任务不被覆盖', async () => {
  const { intake } = await import('../server/workflow/engine')
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('习惯打卡', '阅读和散步')
  const first = explore(p)
  const a = intake(p, '第一条'),
    b = intake(p, '第二条')
  assert.equal(p.job?.id, first.id)
  assert.equal(p.queued, 2)
  while (busy(p)) await wait(5)
  assert.equal(first.status, 'waiting')
  assert.equal(a.status, 'done')
  assert.equal(b.status, 'done')
  assert.equal(p.job?.id, b.id)
  assert.equal(p.queued, 0)
})
test('连续换两次后有九种构图、九套视觉规范和九个实际页面', async () => {
  const { distinct } = await import('../server/workflow/visual')
  const { repeatedLayout } = await import('../server/workflow/directions')
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('自由探索', '阅读打卡')
  for (let i = 0; i < 3; i++) {
    explore(p, { parent: '', fresh: i > 0 })
    while (busy(p)) await wait(5)
    assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
    const r = p.rounds[i]
    assert.equal(r.visualMode, 'compare')
    const history = p.rounds.slice(0, i)
    assert.ok(
      distinct(
        Object.values(r.visuals!),
        history.flatMap((prev) => Object.values(prev.visuals!)),
      ),
    )
    for (const c of r.cards) {
      assert.ok(!repeatedLayout(history, c.htmlFragment, r.geometry?.[c.variantKey]))
    }
  }
  const all = p.rounds.flatMap((r) => r.cards)
  assert.equal(all.length, 9)
  assert.equal(new Set(all.map((c) => c.recipe.layoutSkeleton)).size, 9)
  assert.equal(new Set(all.map((c) => c.htmlFragment)).size, 9)
  assert.equal(new Set(p.rounds.flatMap((r) => Object.values(r.directions!).map((d) => d.style))).size, 9)
  assert.throws(() =>
    explore(p, {
      parent: '',
      visualFrom: p.rounds[0].id + ':A',
      fusion: [p.rounds[2].id + ':A', p.rounds[2].id + ':C'],
    }),
  )
})
test('已有平台共享视觉，选择风格后布局、全景、单页重塑和历史快照各自继承', async () => {
  const { panorama, restore, commit } = await import('../server/graph/graph')
  const { activeVisual, boardVisual } = await import('../shared/visual')
  const { sampleLooks } = await import('../shared/example')
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('工作台', '已有品牌', undefined, true)
  const finish = async () => {
    while (busy(p)) await wait(5)
    assert.notEqual(p.job?.status, 'error', p.job?.steps.at(-1))
  }
  explore(p)
  await finish()
  assert.equal(p.rounds[0].visualMode, 'shared')
  assert.deepEqual(Object.values(p.rounds[0].visuals!), Array(3).fill(activeVisual(p)))
  explore(p, { fresh: true, parent: '' })
  await finish()
  p.visualSource = p.rounds[1].id + ':B'
  explore(p, { parent: '', visualFrom: p.visualSource })
  await finish()
  const look = sampleLooks[1]
  assert.deepEqual(Object.values(p.rounds[2].visuals!), Array(3).fill(look))
  panorama(p)
  await finish()
  assert.deepEqual(boardVisual(p), look)
  p.selected = p.rounds[1].id + ':C'
  assert.notDeepEqual(activeVisual(p), boardVisual(p))
  explore(p, { nodeId: p.graph!.nodes[0].id })
  await finish()
  assert.deepEqual(Object.values(p.rounds[3].visuals!), Array(3).fill(look))
  commit(p, p.graph!, sampleLooks[2])
  assert.deepEqual(boardVisual(p), sampleLooks[2])
  restore(p, 1)
  assert.deepEqual(boardVisual(p), look)
})
test('纯换肤、近似排版和复用上一轮色板会被识别', async () => {
  const { distinct, painted, usesPalette } = await import('../server/workflow/visual')
  const { layoutSimilarity, repeatedLayout } = await import('../server/workflow/directions')
  const { sampleLooks, demo } = await import('../shared/example')
  const { frameDoc } = await import('../shared/render')
  const v = sampleLooks[0]
  assert.ok(!distinct(sampleLooks, [{ ...v, name: '全新名称' }]))
  assert.ok(
    !distinct(sampleLooks, [
      {
        ...v,
        name: '仿制风格',
        motif: '改过图案',
        treatment: '改过文字',
        canvas: '#F8F3EA',
        primary: '#A63D25',
      },
    ]),
  )
  const html = demo.rounds[0].cards[0].htmlFragment
  assert.ok(repeatedLayout(demo.rounds, html.replaceAll(v.primary, '#333333')))
  assert.equal(
    layoutSimilarity(
      [
        [1, 10, 10, 100, 30],
        [2, 0, 90, 300, 44],
      ],
      [
        [1, 12, 16, 130, 30],
        [2, 0, 92, 300, 44],
      ],
    ),
    1,
  )
  const draft = painted(
    '<div style="background:var(--canvas);color:var(--primary)"><i data-icon="chat"></i><svg onload="bad"></svg></div>',
    v,
  )
  assert.ok(usesPalette(draft, v))
  assert.ok(!usesPalette(draft, sampleLooks[2]))
  assert.ok(frameDoc(draft).includes('<path d='))
  assert.ok(!frameDoc(draft).includes('onload'))
})
test('换一换时伪装成新方向的旧画面会被重绘，仍重复则拒绝整轮', async (t) => {
  const { mock } = await import('../server/harness/mock.adapter')
  const { exampleHtml } = await import('../shared/example')
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('自由探索', '阅读打卡')
  async function runRound() {
    explore(p, { parent: '', fresh: true })
    while (busy(p)) await wait(5)
    return p.job?.status
  }
  assert.equal(await runRound(), 'waiting')
  const original = mock.run.bind(mock)
  let redraws = 0
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const response = await original(req)
    if (req.schema !== 'variant') return response
    const { visual, plan } = JSON.parse(req.prompt.split('素材 JSON\n')[1])
    if (plan.variantKey !== 'A') return response
    redraws++
    return { ...(response as object), htmlFragment: exampleHtml(0, visual) }
  })
  assert.equal(await runRound(), 'error')
  assert.equal(redraws, 2)
  assert.equal(p.rounds.at(-1)?.complete, false)
  assert.match(p.job!.steps.at(-1)!, /过于相似/)
  t.mock.restoreAll()
  assert.equal(await runRound(), 'waiting')
  assert.equal(p.rounds.filter((r) => r.complete).length, 2)
})
test('首轮与重试接收模型原创的构图和风格，历史只作排除依据', async (t) => {
  const { mock } = await import('../server/harness/mock.adapter')
  const original = mock.run.bind(mock)
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('自由探索', '阅读打卡')
  const planned = new Map<string, { layout: string; style: string; brief: string }>()
  let calls = 0
  let rendered = 0
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
    const result = structuredClone(await original(req))
    if (req.schema === 'visual-recipes') {
      calls++
      // A retry can ask for more variety, but cannot supply a menu or assign a typeface.
      assert.ok(!('directionGroups' in data))
      assert.ok(!('direction' in data))
      assert.ok(!('visual' in data))
      assert.doesNotMatch(req.prompt.split('素材 JSON\n')[0], /\b(serif|sans|rounded|mono)\b/)
      assert.equal(data.excludedDirections.length, calls === 1 ? 0 : 3)
      const batch = result as import('../shared/contracts').Output<'visual-recipes'>
      for (const [i, r] of batch.recipes.entries()) {
        const token = String.fromCharCode(75 + calls * 3 + i)
        const key = calls === 1 ? 'invented-by-planner-' + token : r.recipe.layoutSkeleton
        r.recipe.layoutSkeleton = key
        r.direction = { layout: '空间 ' + token, style: '表现 ' + token, brief: '操作 ' + token }
        if (calls === 2 && i === 0) r.direction.layout = data.excludedDirections[0].layout + ' - 02'
        planned.set(key, r.direction)
        // The workflow may not impose specific lighting, corner or font combinations.
        r.visual.display = 'sans'
        r.visual.corners = 'small'
        r.visual.canvas = '#FFFFFF'
      }
    } else if (req.schema === 'variant') {
      assert.deepEqual(data.direction, planned.get(data.plan.recipe.layoutSkeleton))
      rendered++
    }
    return result
  })
  for (let i = 0; i < 2; i++) {
    explore(p)
    while (busy(p)) await wait(5)
    assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
    for (const c of p.rounds[i].cards) {
      const d = p.rounds[i].directions![c.variantKey]!
      assert.equal(d.key, c.recipe.layoutSkeleton)
      assert.equal(d.style, planned.get(d.key)?.style)
      assert.equal(d.display, 'sans')
      assert.equal(p.rounds[i].visuals![c.variantKey]!.canvas, '#FFFFFF')
    }
  }
  assert.equal(calls, 3)
  assert.equal(rendered, 6)
})
test('同一构图改编号、改名复用视觉或复用整段设计说明均会被识别', async () => {
  const { directionCollision } = await import('../server/workflow/directions')
  const first = { layout: '上下并列', style: '黑白剪影', brief: '按住移动来调整方向' }
  const next = { layout: '分区对照', style: '分层剪纸', brief: '按区域选择' }
  assert.equal(directionCollision([{ ...next, layout: '上下 并列-０２' }], [first]), 'layout')
  assert.equal(directionCollision([first, { ...next, style: first.style }], []), 'style')
  assert.equal(directionCollision([{ ...next, brief: first.brief }], [first]), 'brief')
  assert.equal(directionCollision([next], [first]), undefined)
})
test('对比度校验保留模型给出的原始颜色', async () => {
  const { contrastWarnings } = await import('../shared/visual')
  const { sampleLooks } = await import('../shared/example')
  const v = sampleLooks[0]
  assert.deepEqual(contrastWarnings(v), [])
  assert.deepEqual(contrastWarnings({ ...v, surface: v.ink }), ['正文'])
  const low = Object.freeze({ ...v, primary: '#0284C7', onPrimary: '#FFFFFF' })
  assert.deepEqual(contrastWarnings(low), ['主操作文字'])
})

test('实测不可读时只重画受影响的一版，保留其构图与视觉约定', async (t) => {
  const { chromePath } = await import('../server/harness/registry')
  if (!chromePath) return t.skip('缺少 Chromium')
  const { mock } = await import('../server/harness/mock.adapter')
  const base = mock.run.bind(mock)
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const project = create('设计规范', '习惯打卡')
  const counts = { A: 0, B: 0, C: 0 }
  let choice: unknown
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const value = await base(req)
    if (req.schema !== 'variant') return value
    const { plan, visual } = JSON.parse(req.prompt.split('素材 JSON\n')[1])
    const key = plan.variantKey as keyof typeof counts
    counts[key]++
    if (key !== 'B') return value
    if (counts.B === 1) {
      choice = { plan, visual }
      const original = value as import('../shared/contracts').Variant
      return {
        ...original,
        htmlFragment:
          original.htmlFragment +
          '<p style="position:absolute;top:80px;color:#fff;background:#fff">不可见文字</p>',
      }
    }
    assert.deepEqual({ plan, visual }, choice)
    assert.match(req.prompt, /正文与背景同色/)
    return value
  })
  explore(project)
  while (busy(project)) await wait(5)
  assert.equal(project.job?.status, 'waiting', project.job?.steps.at(-1))
  assert.deepEqual(counts, { A: 1, B: 2, C: 1 })
  assert.ok(!project.rounds[0].cards[1].htmlFragment.includes('不可见文字'))
})
