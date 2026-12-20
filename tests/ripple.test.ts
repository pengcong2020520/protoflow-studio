import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { examples } from '../shared/example'
import { sampleGraph } from '../server/harness/mock.adapter'
import type { Output, Variant, Graph } from '../shared/contracts'
const root = mkdtempSync(join(tmpdir(), 'protoflow-ripple-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { commit, restore } = await import('../server/graph/graph')
const { confirm, analyze, replacement } = await import('../server/graph/diff-ripple')
after(() => rmSync(root, { recursive: true, force: true }))
const raw: Output<'ripple-proposal'> = {
  proposalId: 'model-id',
  targetNodeId: 'incorrect',
  chosenVariantKey: 'A',
  summary: '调整打卡操作',
  impacts: [],
}
function setup(g: Graph, v: Variant) {
  const p = create('习惯打卡', '阅读和散步')
  const graph = commit(p, g)
  const old = graph.nodes[0]
  const plan = analyze(graph, old, v, replacement(graph, old, v), raw)
  p.proposal = plan
  return { p, plan, before: structuredClone(graph) }
}
test('仅采纳人工勾选项，拒绝重放，恢复图谱不复用版本号', () => {
  const g = sampleGraph()
  const v = structuredClone(examples[1])
  v.actions[0].suggestedTargetTitle = g.nodes[1].title
  const { p, plan, before } = setup(g, v)
  assert.equal(plan.targetNodeId, 'home')
  assert.notEqual(plan.proposalId, raw.proposalId)
  assert.deepEqual(p.graph, before)
  assert.ok(plan.impacts.some((i) => i.changeType === 'archive-orphan-node'))
  const after = confirm(p, plan.proposalId, [])
  assert.equal(after.nodes.length, before.nodes.length)
  assert.throws(() => confirm(p, plan.proposalId, []))
  assert.deepEqual(restore(p, 1), { ...before, version: 3 })
})
test('跨泳道冲突不能靠伪造勾选或旧确认单放行', () => {
  const g = sampleGraph()
  g.lanes[1].locked = true
  g.nodes[0].actions[0].targetNodeId = 'stats'
  const { p, plan, before } = setup(g, examples[2])
  const warning = plan.impacts.find((i) => i.laneLocked)!
  assert.equal(warning.autoSelected, false)
  assert.throws(() => confirm(p, plan.proposalId, [warning.impactId]), /锁定/)
  assert.deepEqual(p.graph, before)
  commit(p, before)
  assert.throws(() => confirm(p, plan.proposalId, []), /失效/)
})
test('新跳转必须补建目标，所选清理与新增一次提交', () => {
  const v = structuredClone(examples[1])
  // Same button ID, but the variant names a new destination.
  assert.equal(v.actions[0].actionId, sampleGraph().nodes[0].actions[0].actionId)
  const { p, plan, before } = setup(sampleGraph(), v)
  assert.throws(() => confirm(p, plan.proposalId, []), /失去目标/)
  assert.deepEqual(p.graph, before)
  const g = confirm(
    p,
    plan.proposalId,
    plan.impacts.map((i) => i.impactId),
  )
  assert.equal(g.version, 2)
  assert.equal(g.nodes.length, 4)
  assert.ok(g.nodes.some((n) => n.id === g.nodes[0].actions[0].targetNodeId))
  assert.equal(g.edges.filter((e) => e.fromNodeId === 'home').length, 1)
})
