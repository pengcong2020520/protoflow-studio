import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Output, Variant } from '../shared/contracts'
import type { Request } from '../server/harness/types'
import { busy, acceptedRound, type Project } from '../shared/project'

const root = mkdtempSync(join(tmpdir(), 'protoflow-craft-tests-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { configure, settings } = await import('../server/harness/registry')
const { mock } = await import('../server/harness/mock.adapter')
const { explore, redrawCard } = await import('../server/workflow/explore')
const { validateCraft } = await import('../server/workflow/craft')
const original = mock.run.bind(mock)
configure({ ...settings, defaultAdapter: 'mock' })
after(() => rmSync(root, { recursive: true, force: true }))

async function generate(p: Project, opts?: Parameters<typeof explore>[1]) {
  explore(p, opts)
  while (busy(p)) await wait(5)
  return p.job?.status
}
const issue = '请把主标题和数字分开，增加两行间距'
const message = (req: Request) => JSON.parse(req.prompt.split('素材 JSON\n')[1])
const revised = (v: Variant) => ({
  ...v,
  htmlFragment: v.htmlFragment.replace('style="', 'style="line-height:1.54;'),
})

test('逐页验收校验图号、编号、独立证据与修改意见，不接受漏页和矛盾结论', () => {
  const sample = {
    key: 'B' as const,
    focus: '进度',
    action: '继续',
    evidence: '大字与主操作相邻',
    revise: false,
    fix: '',
  }
  const result = { imageCode: '774651', screens: [sample] }
  assert.equal(validateCraft(result, result.imageCode, ['B']).length, 1)
  assert.throws(() => validateCraft(result, '222222', ['B']), /图编号/)
  assert.throws(() => validateCraft(result, result.imageCode, ['B', 'C']), /遗漏/)
  assert.throws(
    () => validateCraft({ ...result, screens: [sample, sample] }, result.imageCode, ['B']),
    /重复/,
  )
  for (const fields of [
    { focus: ' ' },
    { action: ' ' },
    { evidence: '      ' },
    { revise: true },
    { fix: issue },
  ]) {
    assert.throws(() =>
      validateCraft({ ...result, screens: [{ ...sample, ...fields }] }, result.imageCode, ['B']),
    )
  }
})

test('先盲审真实截图，只精修被退回的单页并复验，再执行整组去重；选定样张随首屏绘制继承', async (t) => {
  const p = create('单页质量', '仅绘制者可读的项目要求')
  const batches: string[][] = [],
    files: string[] = [],
    fixed: string[] = [],
    inherited: string[] = []
  let untouched: Variant[] = []
  t.mock.method(mock, 'run', async (req: Request) => {
    const reply = await original(req)
    if (req.schema === 'screen-review') {
      const result = reply as Output<'screen-review'>
      assert.deepEqual(Object.keys(message(req)), ['keys'])
      assert.equal(req.agentId, 'quality-linter')
      assert.equal(req.images.length, 1)
      assert.ok(!req.prompt.includes(result.imageCode))
      assert.ok(!req.prompt.includes(p.messages[0].text))
      const image = readFileSync(req.images[0])
      assert.equal(image.subarray(1, 4).toString(), 'PNG')
      files.push(req.images[0])
      batches.push(message(req).keys)
      if (batches.length === 1) {
        untouched = structuredClone(p.rounds[0].cards.filter((c) => c.variantKey !== 'B'))
        Object.assign(result.screens[1], { revise: true, fix: issue })
      }
    }
    if (req.schema === 'variant') {
      const d = message(req)
      if (d.styleSource) inherited.push(d.styleSource)
      if (d.repair) {
        assert.equal(d.repair.fix, issue)
        assert.equal(d.repair.original.variantKey, 'B')
        fixed.push(d.plan.variantKey)
        return revised(reply as Variant)
      }
    }
    if (req.schema === 'visual-review') {
      const layouts = p.rounds[1]?.visualMode === 'shared'
      assert.deepEqual(
        batches,
        layouts ? [['A', 'B', 'C'], ['B'], ['A', 'B', 'C']] : [['A', 'B', 'C'], ['B']],
      )
      assert.equal(req.prompt.includes('只核对同一页面'), layouts)
    }
    return reply
  })
  assert.equal(await generate(p), 'waiting', p.job?.steps.at(-1))
  assert.deepEqual(fixed, ['B'])
  const round = p.rounds[0]
  assert.equal(round.screens?.length, 4)
  assert.deepEqual(
    round.cards.filter((c) => c.variantKey !== 'B'),
    untouched,
  )
  assert.ok(acceptedRound(round))
  assert.ok(!acceptedRound({ ...round, screens: round.screens!.slice(0, 3) }))
  assert.ok(!acceptedRound({ ...round, screens: round.screens!.slice(1) }))
  assert.ok(acceptedRound({ ...round, screens: undefined }))
  assert.equal(await generate(p, { parent: '', visualFrom: round.id + ':B' }), 'waiting')
  assert.deepEqual(inherited, Array(3).fill(round.cards[1].htmlFragment))
  assert.ok(files.length === 3 && files.every((f) => !existsSync(f)))
})

test('既有品牌也要逐页验收，反复退回时禁止选用；手动重画失败保留原卡和原记录', async (t) => {
  const p = create('拒绝不合格稿', '主题一致', undefined, true)
  assert.equal(await generate(p), 'waiting')
  const good = structuredClone(p.rounds[0])
  assert.ok(good.screens?.length === 3)
  t.mock.method(mock, 'run', async (req: Request) => {
    const reply = await original(req)
    if (req.schema === 'variant' && message(req).repair) return revised(reply as Variant)
    if (req.schema === 'screen-review') {
      const row = (reply as Output<'screen-review'>).screens.find((x) => x.key === 'A')!
      Object.assign(row, { revise: true, fix: issue })
    }
    return reply
  })
  redrawCard(p, { roundId: good.id, variantKey: 'A' })
  while (busy(p)) await wait(5)
  assert.equal(p.job?.status, 'error')
  assert.deepEqual(p.rounds[0], good)
  assert.equal(await generate(p), 'error')
  assert.ok(!acceptedRound(p.rounds[1]))
  assert.match(p.job!.steps.at(-1)!, /逐页验收/)
})

test('清洗时丢失绘制内容先要求重绘，不能静默交付空图', async (t) => {
  const p = create('静态图案', '精绘主物件')
  let attempts = 0
  t.mock.method(mock, 'run', async (req: Request) => {
    const reply = await original(req)
    if (req.schema === 'variant' && message(req).plan.variantKey === 'C') {
      const v = reply as Variant
      if (++attempts === 1)
        return {
          ...v,
          htmlFragment:
            v.htmlFragment + '<svg viewBox="0 0 32 32"><image href="https://example.invalid"/></svg>',
        }
      assert.match(req.prompt, /静态图形未能完整保留/)
    }
    return reply
  })
  assert.equal(await generate(p), 'waiting')
  assert.equal(attempts, 2)
})
