import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Output, Variant } from '../shared/contracts'
import type { Request } from '../server/harness/types'
import { busy, type Project } from '../shared/project'

const root = mkdtempSync(join(tmpdir(), 'protoflow-review-tests-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { configure, settings, run } = await import('../server/harness/registry')
const { mock } = await import('../server/harness/mock.adapter')
const { explore } = await import('../server/workflow/explore')
const { validateReview, redrawKeys, reviewScreens } = await import('../server/workflow/review')
const { examples } = await import('../shared/example')
const original = mock.run.bind(mock)
configure({ ...settings, defaultAdapter: 'mock' })
after(() => rmSync(root, { recursive: true, force: true }))

const mark = (pair: string, similarLayout = true, similarStyle = false) => ({
  pair,
  similarLayout,
  similarStyle,
  evidence: '上方大卡，下面三行待办',
})
async function generate(p: Project, opts?: Parameters<typeof explore>[1]) {
  explore(p, opts)
  while (busy(p)) await wait(5)
  return p.job?.status
}

test('每张图校验图号与全部组合，拒绝遗漏、伪造、重复和空白依据', () => {
  const result = { imageCode: '876543', checks: [mark('A/B'), mark('A/C'), mark('B/C')] }
  const pairs = result.checks.map((c) => c.pair)
  assert.equal(validateReview(result, result.imageCode, pairs).length, 3)
  assert.throws(() => validateReview(result, '123456', pairs), /图编号/)
  assert.throws(
    () => validateReview({ ...result, checks: result.checks.slice(1) }, result.imageCode, pairs),
    /遗漏/,
  )
  for (const c of [mark('A/C'), mark('A/F'), { ...mark('A/B'), evidence: '     ' }])
    assert.throws(
      () => validateReview({ ...result, checks: [c, ...result.checks.slice(1)] }, result.imageCode, pairs),
      /无效/,
    )
})

test('排版或风格相似均触发重画，优先保留历史及尽量多的新方案', () => {
  assert.deepEqual(redrawKeys([mark('A/B', false, false)]), [])
  assert.deepEqual(redrawKeys([mark('A/B', false, true)]), ['B'])
  assert.deepEqual(redrawKeys([mark('A/B'), mark('A/C')]), ['A'])
  assert.deepEqual(redrawKeys([mark('A/B'), mark('A/C'), mark('B/C')]), ['B', 'C'])
  assert.deepEqual(redrawKeys([mark('A/B'), mark('A/H2'), mark('C/H3', false, true)]), ['A', 'C'])
  assert.deepEqual(redrawKeys([mark('A/H2'), mark('B/H2'), mark('C/H4')]), ['A', 'B', 'C'])
})

test('审查只收到实图，命中历史后替换两张、复审全部组合，保留其余页面及旧轮次', async (t) => {
  const p = create('review', '场景需求不应传给审查器')
  p.refs.push({ id: 'ignored', file: 'reference.png', target: '', summary: '不会出现在盲审中' })
  const authorized = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8Dwn+tE038AEX8EUhdUoKAAAAAASUVORK5CYII=',
    'base64',
  )
  const shots: string[] = []
  const redraws: string[] = []
  let saved: Variant | undefined
  t.mock.method(mock, 'run', async (req: Request) => {
    const response = await original(req)
    if (req.schema === 'visual-review') {
      assert.equal(req.agentId, 'quality-linter')
      assert.equal(req.images.length, 1)
      const [file] = req.images
      const bytes = readFileSync(file)
      assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
      assert.ok(bytes.readUInt32BE(16) >= 3 * 375)
      assert.ok(bytes.readUInt32BE(20) >= 706 * p.rounds.length)
      shots.push(file)
      const result = response as Output<'visual-review'>
      assert.ok(!req.prompt.includes(result.imageCode))
      assert.deepEqual(Object.keys(JSON.parse(req.prompt.split('素材 JSON\n')[1])), ['pairs'])
      assert.ok(!req.prompt.includes(p.messages[0].text))
      assert.equal(p.rounds.at(-1)?.complete, false)
      if (shots.length === 2) {
        saved = structuredClone(p.rounds[1].cards[2])
        for (const entry of result.checks) {
          if (entry.pair === 'A/H1') entry.similarLayout = true
          if (entry.pair === 'B/H2') entry.similarStyle = true
        }
      }
    } else if (req.schema === 'visual-replacement') {
      const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
      assert.equal(data.feedback.length, 1)
      assert.equal(data.feedback[0].pair.split('/')[0], data.key)
      assert.equal(data.discarded.length, 2)
      assert.equal(req.images.length, 1)
      assert.ok(req.images[0].endsWith('chat-0.png'))
      assert.deepEqual(readFileSync(req.images[0]), authorized)
      assert.ok(!req.prompt.includes(p.refs[0].summary))
      redraws.push(data.key)
    }
    return response
  })
  assert.equal(await generate(p), 'waiting', p.job?.steps.at(-1))
  const old = structuredClone(p.rounds[0])
  assert.equal(
    await generate(p, { referenceImages: [{ ext: 'png', data: authorized }] }),
    'waiting',
    p.job?.steps.at(-1),
  )
  const r = p.rounds[1]
  assert.deepEqual(p.rounds[0], old)
  assert.deepEqual(redraws.sort(), ['A', 'B'])
  assert.deepEqual(r.cards[2], saved)
  assert.deepEqual(
    r.reviews!.map((x) => [x.checks.length, x.redraw]),
    [
      [12, ['A', 'B']],
      [12, []],
    ],
  )
  for (const c of r.cards) {
    assert.equal(c.recipe.layoutSkeleton, r.directions![c.variantKey]!.key)
    assert.ok(c.htmlFragment.includes(r.visuals![c.variantKey]!.primary))
  }
  assert.ok(shots.length === 3 && shots.every((file) => !existsSync(file)))
})

test('漏读图号重试后仍失败，清理临时图片，不允许选用未通过的页面', async (t) => {
  const p = create('bad', '阅读')
  const files: string[] = []
  t.mock.method(mock, 'run', async (req: Request) => {
    const response = await original(req)
    if (req.schema !== 'visual-review') return response
    files.push(req.images[0])
    return { ...(response as object), imageCode: '000000' }
  })
  assert.equal(await generate(p), 'error')
  assert.equal(files.length, 2)
  assert.ok(files.every((f) => !existsSync(f)))
  assert.equal(p.rounds[0].complete, false)
  assert.throws(() => explore(p, { parent: p.rounds[0].id + ':A' }), /未完成/)
})

test('单张首屏有可见容器但截图为空白时，不把整张拼图送审', async () => {
  const cards = structuredClone(examples)
  cards[1].htmlFragment = '<div style="width:375px;height:706px;background:#ffffff"></div>'
  await assert.rejects(
    reviewScreens(cards, [], async () => assert.fail('空白首屏不应送审')),
    /空白首屏/,
  )
})

test('第四轮分图覆盖完整历史，不重复对照本轮方案', async () => {
  const batches: number[] = []
  const review = await reviewScreens(
    examples,
    [...examples, ...examples, ...examples],
    (id, key, task, data, images) => {
      assert.ok(Array.isArray(images))
      batches.push((data as { pairs: string[] }).pairs.length)
      return run(id, key, task, data, images)
    },
  )
  assert.equal(review.checks.length, 30)
  assert.deepEqual(batches, [12, 9, 9])
  assert.equal(new Set(review.checks.map((r) => r.pair)).size, 30)
  assert.ok(review.checks.some((c) => c.pair === 'C/H9'))
})

test('已指定统一视觉时不做风格去重，在线方案不能交给离线示例放行', async (t) => {
  const p = create('brand', '已有品牌', undefined, true)
  const spy = t.mock.method(mock, 'run')
  assert.equal(await generate(p), 'waiting')
  const review = spy.mock.calls.map((c) => c.arguments[0]).find((r) => r.schema === 'visual-review')
  assert.ok(review?.prompt.includes('只核对同一页面的不同布局'))
  assert.equal(p.rounds[0].reviews?.at(-1)?.checks.length, 3)
  assert.deepEqual(p.rounds[0].reviews?.at(-1)?.local, { workspaceScreens: 0, hits: [] })
  await assert.rejects(
    run('quality-linter', 'visual-review', '', {}, [], undefined, {
      ...settings,
      defaultAdapter: 'agy-cli',
      agentOverrides: { 'quality-linter': 'mock' },
    }),
    /可读图/,
  )
})

test('工作区拦住跨项目复用，重画只接收匿名原因，其他项目不进模型或新存档', async (t) => {
  const { visualPeers } = await import('../server/graph/store')
  const old = create('对照项目私有名', '对照项目描述')
  assert.equal(await generate(old), 'waiting')
  const prior = old.rounds[0]
  prior.cards[0].htmlFragment = prior.cards[0].htmlFragment.replace('>', '>用户不共享的内容')
  prior.visuals!.A!.name = '私有的艺术方向'
  prior.directions!.A!.brief = '私有的构思来源'
  old.rounds.push(
    { ...prior, complete: false },
    { ...prior, visualMode: 'shared' },
    { ...prior, visualMode: 'sample' },
  )
  const before = structuredClone(old)
  const fresh = create('新建任务', '一份不同需求')
  const peerIds = [old.id, old.id, fresh.id]
  assert.deepEqual(visualPeers(fresh, peerIds), [prior])
  assert.deepEqual(visualPeers(fresh), [])
  assert.deepEqual(visualPeers({ ...fresh, brand: true }, peerIds), [])
  const privateText = [
    old.id,
    old.name,
    old.messages[0].text,
    '用户不共享的内容',
    '私有的艺术方向',
    '私有的构思来源',
  ]
  const replacements: string[] = []
  t.mock.method(mock, 'run', async (req: Request) => {
    for (const word of privateText) assert.ok(!req.prompt.includes(word) && !req.instructions.includes(word))
    if (req.schema === 'visual-review') {
      assert.equal(req.images.length, 1)
      assert.equal(readFileSync(req.images[0]).readUInt32BE(20), 80 + 706 + 58)
      assert.equal(JSON.parse(req.prompt.split('素材 JSON\n')[1]).pairs.length, 3)
    }
    if (req.schema === 'visual-replacement') {
      const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
      assert.ok(data.feedback.some((f: { pair: string }) => f.pair === data.key + '/LOCAL'))
      assert.doesNotMatch(req.prompt, /\/W\d|peerIds|workspaceScreens/)
      assert.equal(req.images.length, 0)
      replacements.push(data.key)
    }
    return original(req)
  })
  assert.equal(await generate(fresh, { peerIds }), 'waiting', fresh.job?.steps.at(-1))
  assert.deepEqual(replacements.sort(), ['A', 'B', 'C'])
  const log = fresh.rounds[0].reviews!
  assert.ok(log[0].checks.every((c) => !c.similarStyle && !c.similarLayout))
  assert.ok(log[0].local!.hits.length >= 3)
  assert.deepEqual(log.at(-1)?.local, { workspaceScreens: 3, hits: [] })
  assert.deepEqual(old, before)
  for (const word of privateText) assert.ok(!JSON.stringify(fresh).includes(word))
})

test('复查反复发现同一位置相似时停止，不用失败轮次污染下一次生成', async (t) => {
  const p = create('review-limit', '阅读')
  let redraws = 0
  t.mock.method(mock, 'run', async (req: Request) => {
    const response = await original(req)
    if (req.schema === 'visual-replacement') {
      const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
      assert.equal(data.feedback[0].evidence, '冲突原因 ' + redraws)
      assert.deepEqual(
        data.avoid ?? [],
        Array.from({ length: redraws }, (_, i) => '冲突原因 ' + i),
      )
      redraws++
    }
    if (req.schema === 'visual-review') {
      const hit = (response as Output<'visual-review'>).checks[0]
      hit.similarStyle = true
      hit.evidence = '冲突原因 ' + redraws
    }
    return response
  })
  assert.equal(await generate(p), 'error')
  assert.match(p.job!.steps.at(-1)!, /看图复查仍有相似/)
  assert.equal(redraws, 3)
  assert.equal(p.rounds[0].complete, false)
  assert.equal(p.rounds[0].reviews?.length, 4)
  assert.equal(
    p.rounds[0].cards.find((c) => c.variantKey === 'B'),
    undefined,
  )
  t.mock.restoreAll()
  assert.equal(await generate(p), 'waiting')
  assert.equal(p.rounds[1].reviews![0].checks.length, 3)
})

test('增量看图审查仅发送涉及变更卡片的组合，跳过无关历史分片并合并结果', async () => {
  const history = [...examples, ...examples, ...examples] // three sheets, one prior round per image
  const initial = await reviewScreens(examples, history, (id, key, task, data, images) => {
    assert.ok(Array.isArray(images))
    return run(id, key, task, data, images)
  })
  assert.equal(initial.checks.length, 30)
  const asked: string[][] = []
  const incremental = await reviewScreens(
    examples,
    history,
    async (_id, _key, _task, data, images) => {
      const pairs = (data as { pairs: string[] }).pairs
      asked.push(pairs)
      const [file] = images as string[]
      const code = file
        .split('/')
        .at(-1)!
        .replace(/\.png$/, '')
      return {
        imageCode: code,
        checks: pairs.map((pair) => ({
          pair,
          similarLayout: false,
          similarStyle: false,
          evidence: '增量复核通过',
        })),
      } as never
    },
    { previous: initial.checks, changed: new Set(['C']) },
  )
  assert.equal(incremental.checks.length, 30)
  const sent = asked.flat()
  assert.equal(sent.length, 11) // C/A? No: A/C, B/C + C/H1..H9
  assert.ok(sent.every((pair) => pair.split('/').includes('C')))
  assert.equal(incremental.checks.filter((c) => c.evidence === '增量复核通过').length, 11)
  assert.equal(incremental.checks.filter((c) => c.evidence === '离线模拟对照').length, 19)
})
test('待审、失败、相似或缺少组合的记录均不能选用，也不会进入后续历史', async (t) => {
  const { acceptedRound, passedReview } = await import('../shared/project')
  const { visualOf } = await import('../shared/visual')
  const p = create('review-gate', '等待复核')
  const hold = Promise.withResolvers<void>()
  const reviewing = Promise.withResolvers<void>()
  t.mock.method(mock, 'run', async (req: Request) => {
    if (req.schema === 'visual-review') {
      reviewing.resolve()
      await hold.promise
      throw Error('429 复核繁忙')
    }
    return original(req)
  })
  explore(p)
  try {
    await reviewing.promise
    const round = p.rounds[0]
    assert.equal(round.cards.length, 3)
    assert.equal(round.reviewState, 'pending')
    assert.equal(round.complete, false)
    assert.equal(visualOf(p, round.id + ':A'), undefined)
    assert.throws(() => explore(p, { visualFrom: round.id + ':A' }), /视觉来源/)
    assert.throws(() => explore(p, { parent: round.id + ':B' }), /上级方案/)
  } finally {
    hold.resolve()
  }
  while (busy(p)) await wait(5)
  const rejected = p.rounds[0]
  assert.equal(p.job?.status, 'error')
  assert.equal(rejected.reviewState, 'failed')
  assert.equal(acceptedRound({ ...rejected, complete: true }), false)
  t.mock.restoreAll()
  assert.equal(await generate(p), 'waiting')
  const accepted = p.rounds.at(-1)!
  assert.equal(accepted.comparedScreens, 0)
  assert.equal(acceptedRound(accepted), true)
  const proof = structuredClone(accepted.reviews!)
  assert.equal(passedReview(proof, 3), false)
  proof[0].checks[0].similarStyle = true
  assert.equal(passedReview(proof), false)
  proof[0].checks[0] = proof[0].checks[1]
  assert.equal(passedReview(proof), false)
})

test('主动重画把目标原稿加入视觉与实测布局排除清单，原配方换标题也不能直接送审', async (t) => {
  const { redrawCard } = await import('../server/workflow/explore')
  const { occupiedAreas } = await import('../server/workflow/directions')
  const p = create('redraw-guide', '单卡更换')
  assert.equal(await generate(p), 'waiting')
  const r = structuredClone(p.rounds[0])
  const [a, b, c] = r.cards
  const expected = occupiedAreas([{ ...r, cards: [a, c, b] }])
  assert.equal(expected.length, 3)
  let draws = 0
  let reviewed = 0
  t.mock.method(mock, 'run', async (req: Request) => {
    const response = await original(req)
    if (req.schema === 'visual-replacement') {
      const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
      assert.deepEqual(data.occupied, expected)
      assert.ok(data.excludedVisuals.some((v: { name: string }) => v.name === r.visuals!.B!.name))
      assert.ok(data.excludedDirections.some((d: { brief: string }) => d.brief === r.directions!.B!.brief))
      assert.match(req.prompt, /附图最后一张是本次要替换的原稿/)
      assert.equal(req.images.length, 1)
      assert.equal(data.feedback, undefined)
      assert.equal(data.discarded.length, ++draws)
      const value = response as Output<'visual-replacement'>
      value.variant.recipe = b.recipe
    }
    if (req.schema === 'visual-review') reviewed++
    return response
  })
  redrawCard(p, { roundId: r.id, variantKey: 'B' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'error')
  assert.match(p.job!.steps.at(-1)!, /配方与已有方案重复/)
  assert.equal(draws, 2)
  assert.equal(reviewed, 0)
  assert.deepEqual(p.rounds[0], r)
})

test('重画未通过看图复核，原卡、视图、历史与审查结论保持不变', async (t) => {
  const { redrawCard } = await import('../server/workflow/explore')
  const p = create('atomic-review', '更换卡片')
  assert.equal(await generate(p), 'waiting')
  delete p.rounds[0].reviewInputs
  const before = structuredClone(p.rounds[0])
  let reviews = 0
  let redrawn = 0
  const pairs: string[][] = []
  t.mock.method(mock, 'run', async (req: Request) => {
    const response = await original(req)
    if (req.schema === 'visual-replacement') {
      const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
      if (redrawn++) {
        assert.equal(data.feedback.length, 1)
        assert.equal(data.feedback[0].pair, 'A/B')
        assert.equal(data.feedback[0].avoidLabel, 'D1')
        assert.equal(data.feedback[0].similarLayout, true)
      } else assert.equal(data.feedback, undefined)
    }
    if (req.schema === 'visual-review') {
      reviews++
      const value = response as Output<'visual-review'>
      pairs.push(value.checks.map((c) => c.pair))
      value.checks.find((c) => c.pair === 'A/B')!.similarLayout = true
    }
    return response
  })
  redrawCard(p, { roundId: before.id, variantKey: 'B' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'error')
  assert.equal(reviews, 2)
  assert.equal(redrawn, 2)
  assert.deepEqual(pairs, [
    ['A/B', 'A/C', 'B/C', 'B/H1'],
    ['A/B', 'B/C', 'B/H1'],
  ])
  assert.deepEqual(p.rounds[0], before)
})
test('重启将待审与伪完成的旧轮次标为失败，保留原预览供恢复', async () => {
  const { create, get, loadProjects, persist } = await import('../server/graph/store')
  const { demo } = await import('../shared/example')
  const p = create('restart-review', '重启审查')
  p.rounds = ['pending', 'done', 'failed'].map((status, index) => ({
    ...structuredClone(demo.rounds[0]),
    id: 'stored' + index,
    visualMode: 'compare' as const,
    complete: true,
    reviewState: status as 'pending' | 'done' | 'failed',
  }))
  p.job = { id: 'working', type: 'review', status: 'running', steps: [] }
  persist(p)
  loadProjects()
  const loaded = get(p.id)
  assert.equal(loaded.job?.status, 'error')
  assert.ok(loaded.rounds.every((r) => !r.complete && r.reviewState === 'failed' && r.cards.length === 3))
})
