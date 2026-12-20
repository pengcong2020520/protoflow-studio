import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialRules } from '../shared/project'
import { sampleGraph } from '../server/harness/mock.adapter'
import { normalize } from '../server/graph/graph'
import { layout, TAG } from '../shared/layout'
import { lint } from '../shared/lint'
import { render } from '../server/graph/html-renderer'
test('泳道间距、直角折线与标题避让', () => {
  const g = normalize(sampleGraph())
  const { boxes, routes } = layout(g)
  assert.deepEqual(
    boxes.slice(0, 2).map((b) => b.x),
    [60, 610],
  )
  for (const { points } of routes) {
    points.slice(1).forEach(([x, y], i) => assert.ok(x === points[i][0] || y === points[i][1]))
  }
  assert.equal(routes[0].points.at(-1)![0], 602)
  assert.equal(routes[1].points.at(-1)![1], boxes[2].y - TAG - 6)
  assert.equal(boxes[2].y - boxes[0].y, 706 + 118 + TAG)
  assert.ok(routes[1].points[0][0] < routes[0].points[0][0])
})
test('体检定位重复入口、无效按钮和表情，并尊重开关', () => {
  const g = normalize(sampleGraph())
  assert.deepEqual(lint(g, initialRules), [])
  g.nodes[1].actions[0].stateDesc = ''
  g.nodes[0].actions[1].targetNodeId = g.nodes[0].actions[0].targetNodeId
  g.nodes[2].title += '\u{1f60a}'
  assert.deepEqual(
    lint(g, initialRules)
      .map((i) => i.rule)
      .sort(),
    initialRules.map((r) => r.id).sort(),
  )
  assert.equal(lint(g, []).length, 0)
})
test('导出转义标题，禁止脚本与网络访问', () => {
  const g = normalize(sampleGraph())
  g.nodes[0].title = '<script>bad()</script>'
  const { html } = render(g, 'demo')
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('sandbox=""'))
  assert.equal(html.match(/<iframe /g)?.length, g.nodes.length)
})
test('一个入口下三个分支按按钮顺序排列，无相交线段', () => {
  const g = sampleGraph()
  const parent = g.nodes[0]
  for (let i = 0; i < 2; i++) {
    const id = 'extra' + i
    g.nodes.push({ ...g.nodes[2], id })
    parent.actions.push({ ...parent.actions[1], actionId: id, targetNodeId: id, anchorYRatio: 0.2 + i * 0.2 })
  }
  const { routes } = layout(normalize(g))
  const lines = routes.flatMap((r) =>
    r.points.slice(1).map(([x, y], i) => {
      const [a, b] = r.points[i]
      return { x1: Math.min(x, a), x2: Math.max(x, a), y1: Math.min(y, b), y2: Math.max(y, b) }
    }),
  )
  for (const a of lines.filter((l) => l.x1 === l.x2))
    for (const b of lines.filter((l) => l.y1 === l.y2))
      assert.ok(!(a.x1 > b.x1 && a.x1 < b.x2 && a.y1 < b.y1 && a.y2 > b.y1), '折线交叉')
})
