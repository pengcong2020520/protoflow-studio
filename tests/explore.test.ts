import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'
import { requestBytes, inputLimits } from '../shared/inputs'
import { branch, busy } from '../shared/project'
import { clean } from '../server/graph/sanitize'
const root = mkdtempSync(join(tmpdir(), 'protoflow-test-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { configure, settings } = await import('../server/harness/registry')
const { explore, signature } = await import('../server/workflow/explore')
after(() => rmSync(root, { recursive: true, force: true }))
test('探索、换一换、视觉继承和向下展开均校验三个不同配方', async () => {
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('习惯打卡', '阅读和散步')
  for (let i = 0; i < 4; i++) {
    const round = p.rounds.at(-1)
    if (i === 3) p.selected = round!.id + ':A'
    explore(p, i === 2 ? { parent: '', visualFrom: round!.id + ':A' } : {})
    assert.throws(() => explore(p), /已有任务/)
    while (busy(p)) await wait(5)
    assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
    assert.equal(p.rounds[i].cards.length, 3)
  }
  assert.equal(branch(p, p.rounds[3].id + ':B').length, 2)
  assert.equal(new Set(p.rounds.flatMap((r) => r.cards.map((c) => signature(c.recipe)))).size, 12)
  assert.throws(() => explore(p, { parent: 'bad' }))
})
test('不信任原型中的脚本、远程资源及事件属性', () => {
  assert.equal(
    clean(
      '<img src="file:///private"><button onclick="evil()" style="background:url(//evil)" data-action="go">前进</button><script>evil()</script>',
    ),
    '<button data-action="go">前进</button>',
  )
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
})
test('已有平台共享视觉，选择风格后后续探索继承同一套视觉', async () => {
  const { activeVisual } = await import('../shared/visual')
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
  p.selected = p.rounds[1].id + ':C'
  assert.deepEqual(activeVisual(p), sampleLooks[2])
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

test('非阻塞小尺寸建议经 DOM 自愈后不触发整页模型重画', async (t) => {
  const { chromePath } = await import('../server/harness/registry')
  if (!chromePath) return t.skip('缺少 Chromium')
  const { mock } = await import('../server/harness/mock.adapter')
  const base = mock.run.bind(mock)
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const project = create('自愈', '习惯打卡')
  const counts = { A: 0, B: 0, C: 0 }
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const value = await base(req)
    if (req.schema !== 'variant') return value
    const { plan } = JSON.parse(req.prompt.split('素材 JSON\n')[1])
    const key = plan.variantKey as keyof typeof counts
    counts[key]++
    if (key !== 'C') return value
    const original = value as import('../shared/contracts').Variant
    return {
      ...original,
      htmlFragment: original.htmlFragment
        .replace(
          '<button data-action="go"',
          '<button data-action="go" style="height:16px;padding:0;border:0"',
        )
        .replace(
          '今日习惯',
          '<span style="font-size:10px">标签一</span><span style="font-size:10px">标签二</span><span style="font-size:10px">标签三</span>',
        ),
    }
  })
  explore(project)
  while (busy(project)) await wait(5)
  assert.equal(project.job?.status, 'waiting', project.job?.steps.at(-1))
  assert.deepEqual(counts, { A: 1, B: 1, C: 1 })
})

test('实时显示三版预览，只有看图审查完成后才能选择', async () => {
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const p = create('异步审查', '习惯打卡')
  explore(p)
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
  const r = p.rounds[0]
  assert.equal(r.complete, true)
  assert.equal(r.cards.length, 3)
  assert.equal(r.reviewState, 'done')
  assert.equal(r.reviews?.length, 1)
  assert.equal(r.reviews![0].checks.length, 3)
})

test('单卡重画只重新绘制目标版，风格对比完整复核，保留其余两版', async (t) => {
  const { redrawCard } = await import('../server/workflow/explore')
  const { mock } = await import('../server/harness/mock.adapter')
  const base = mock.run.bind(mock)
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  // Compare round
  const p = create('单卡风格', '阅读打卡')
  explore(p)
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting')
  const round = p.rounds[0]
  const keptA = structuredClone(round.cards[0])
  const keptC = structuredClone(round.cards[2])
  let calls = 0
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema === 'visual-replacement') calls++
    return base(req)
  })
  redrawCard(p, { roundId: round.id, variantKey: 'B' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
  assert.equal(calls, 1)
  assert.deepEqual(round.cards[0], keptA)
  assert.deepEqual(round.cards[2], keptC)
  t.mock.restoreAll()

  // Shared visual round
  const p2 = create('单卡布局', '已有品牌', undefined, true)
  explore(p2)
  while (busy(p2)) await wait(5)
  assert.equal(p2.job?.status, 'waiting')
  const r2 = p2.rounds[0]
  const oldB = r2.cards[1].htmlFragment
  const keepA = structuredClone(r2.cards[0])
  let sharedCalls = 0
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema !== 'variant') return base(req)
    sharedCalls++
    const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
    return {
      variantKey: 'B',
      title: '重画后的布局',
      designRationale: '重画后的全新布局',
      recipe: {
        layoutSkeleton: 'redrawn-shared-b',
        infoDimension: 'redrawn-info-b',
        interactionModel: 'redrawn-action-b',
      },
      actions: [
        { actionId: 'go', label: '继续', kind: 'inline-state', stateDesc: '更新', suggestedTargetTitle: '' },
      ],
      htmlFragment:
        '<div style="width:375px;height:706px;background:' +
        data.visual.canvas +
        ';color:' +
        data.visual.ink +
        ';padding:24px"><section>重画内容</section><button data-action="go" style="height:44px;background:' +
        data.visual.primary +
        ';color:' +
        data.visual.onPrimary +
        '">继续</button></div>',
    }
  })
  redrawCard(p2, { roundId: r2.id, variantKey: 'B' })
  while (busy(p2)) await wait(5)
  assert.equal(p2.job?.status, 'waiting', p2.job?.steps.at(-1))
  assert.equal(sharedCalls, 1)
  assert.deepEqual(r2.cards[0], keepA)
  assert.notEqual(r2.cards[1].htmlFragment, oldB)
})

test('闲时预生成可被 cancelJob 或前台探索任务自动抢占中断', async (t) => {
  const { cancelJob } = await import('../server/workflow/engine')
  const { mock } = await import('../server/harness/mock.adapter')
  const base = mock.run.bind(mock)
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const p = create('预生成抢占', '习惯打卡')
  let abortedCount = 0
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema === 'visual-recipes' && req.signal) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 400)
        req.signal!.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            abortedCount++
            reject(Object.assign(Error('已取消'), { name: 'AbortError' }))
          },
          { once: true },
        )
      })
    }
    return base(req)
  })
  const j1 = explore(p, { prefetch: true })
  await wait(25)
  assert.equal(cancelJob(p, j1.id).cancelled, true)
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'cancelled')
  assert.equal(abortedCount, 1)

  t.mock.restoreAll()
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema === 'visual-recipes' && !req.prompt.includes('FOREGROUND')) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 400)
        req.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            abortedCount++
            reject(Object.assign(Error('已取消'), { name: 'AbortError' }))
          },
          { once: true },
        )
      })
    }
    return base(req)
  })
  explore(p, { prefetch: true })
  await wait(25)
  explore(p, { prompt: 'FOREGROUND' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
  assert.ok(abortedCount >= 2)
})

test('等待过程进度文案不包含引擎标识、技能名、Schema 或代码片段', async () => {
  const { redrawCard } = await import('../server/workflow/explore')
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const forbidden =
    /(-cli\b|diverge-3-layouts|mobile-ui-html-spec|cleverless-prototype-design|visual-recipes|visual-replacement|visual-review|\bvariant\b|var\(--|data-action|正在生成\s*·)/i
  const p = create('文案校验', '阅读打卡')
  explore(p)
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting')
  assert.ok(p.job!.steps.length > 0)
  for (const s of p.job!.steps) assert.doesNotMatch(s, forbidden, '包含技术文案: ' + s)

  const r = p.rounds[0]
  redrawCard(p, { roundId: r.id, variantKey: 'A' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting')
  for (const s of p.job!.steps) assert.doesNotMatch(s, forbidden, '重画包含技术文案: ' + s)
})

test('explore 与 redrawCard 将 userRequest 与参考图传入模型并在结束后清理临时文件', async (t) => {
  const { redrawCard } = await import('../server/workflow/explore')
  const { mock } = await import('../server/harness/mock.adapter')
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const base = mock.run.bind(mock)
  const seen: { schema: string; prompt: string; images: string[]; readable: boolean }[] = []
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const readable =
      req.images.length > 0 && req.images.every((img) => existsSync(img) && readFileSync(img).length > 0)
    seen.push({ schema: req.schema, prompt: req.prompt, images: [...req.images], readable })
    return base(req)
  })
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8Dwn+tE038AEX8EUhdUoKAAAAAASUVORK5CYII=',
    'base64',
  )
  const p = create('专注计时', '设计番茄钟专注页面')
  const reqText = '屏幕中间放置大圆圈倒计时，底部提供停止与开始切换按钮'
  explore(p, {
    userRequest: reqText,
    referenceImages: [{ ext: 'png', data: pngBytes }],
  })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))

  const planCall = seen.find((c) => c.schema === 'visual-recipes')
  const variantCalls = seen.filter((c) => c.schema === 'variant')
  assert.ok(planCall, '应调用 visual-recipes')
  assert.ok(variantCalls.length >= 3, '应至少调用 3 次 variant')
  for (const call of [planCall, ...variantCalls]) {
    assert.ok(call.prompt.includes('最高优先级') || call.prompt.includes('严格落实用户最新明确要求'))
    assert.ok(call.prompt.includes(reqText))
    assert.equal(call.images.length, 1)
    assert.equal(call.readable, true)
    assert.equal(existsSync(call.images[0]), false, '参考图临时文件应在任务结束后清理')
  }

  seen.length = 0
  const redrawText = '将主圆圈改为细线进度环并突出暂停文案'
  const r = p.rounds[0]
  redrawCard(p, {
    roundId: r.id,
    variantKey: 'A',
    userRequest: redrawText,
    referenceImages: [{ ext: 'png', data: pngBytes }],
  })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
  const redrawCall = seen.find((c) => c.schema === 'visual-replacement')
  assert.ok(redrawCall, '应调用 visual-replacement')
  assert.ok(redrawCall.prompt.includes(redrawText))
  assert.equal(redrawCall.images.length, 1)
  assert.equal(redrawCall.readable, true)
  assert.equal(existsSync(redrawCall.images[0]), false, '单卡重画参考图临时文件应被清理')
})

test('探索接口校验参考图格式与数量并接受合法 base64 图片', async (t) => {
  const { once } = await import('node:events')
  const express = (await import('express')).default
  const { projects } = await import('../server/projects')
  configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
  const app = express()
  app.use(
    ['/api/projects/:id/explore/generate', '/api/projects/:id/explore/redraw'],
    express.json({ limit: requestBytes }),
  )
  app.use(express.json({ limit: '256kb' }))
  app.use('/api/projects', projects)
  app.use(((err, _req, res, _next) => {
    res.status(400).json({ error: err.message })
  }) as import('express').ErrorRequestHandler)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const port = (server.address() as import('node:net').AddressInfo).port
  const baseUrl = `http://127.0.0.1:${port}/api/projects`
  const p = create('接口参考图测试', '验证上传限制')
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8Dwn+tE038AEX8EUhdUoKAAAAAASUVORK5CYII='

  const post = async (body: unknown) =>
    fetch(`${baseUrl}/${p.id}/explore/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  const badMime = await post({ referenceImages: ['data:text/plain;base64,SGVsbG8='] })
  assert.equal(badMime.status, 400)
  for (const value of [
    'data:image/jpeg;base64,SGVsbG8=',
    validPng.replace('png', 'webp'),
    validPng + 'AA==',
    'data:image/jpeg;base64,/9j/2Q==',
  ]) {
    const response = await post({ referenceImages: [value] })
    assert.equal(response.status, 400)
  }
  assert.equal((await post({ userRequest: '文'.repeat(inputLimits.request + 1) })).status, 400)
  const tooMany = await post({ referenceImages: [validPng, validPng, validPng] })
  assert.equal(tooMany.status, 400)

  // Pad a real PNG with a standards-compliant ancillary chunk. The sum of
  // the encoded bodies exceeds the old route's 16 MiB limit.
  function picture(size: number) {
    const png = Buffer.from(validPng.split(',')[1], 'base64')
    const chunk = Buffer.alloc(size - png.length, 65)
    chunk.writeUInt32BE(chunk.length - 12, 0)
    chunk.write('tEXtDescription\0', 4, 'ascii')
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
    return (
      'data:image/png;base64,' +
      Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]).toString('base64')
    )
  }
  assert.equal((await post({ referenceImages: [picture(inputLimits.imageBytes + 1)] })).status, 400)
  const large = picture(7 * 1024 * 1024)
  const ok = await post({
    userRequest: '大圆圈倒计时',
    referenceImages: [large, large],
  })
  assert.equal(ok.status, 200)
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
})
