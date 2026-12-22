import { test } from 'node:test'
import assert from 'node:assert/strict'
import { H, W, TAG, layout } from '../shared/layout'
import { sampleGraph } from '../server/harness/mock.adapter'
import { normalize } from '../server/graph/graph'
import { anchors } from '../server/graph/anchors'
import { chromePath } from '../server/harness/registry'
import type { Graph, PageNode } from '../shared/contracts'

function assertClear(g: Graph) {
  const grid = layout(normalize(g))
  assert.equal(grid.routes.length, g.edges.length)
  type Rect = { left: number; top: number; right: number; bottom: number; id: string }
  const obstacles: Rect[] = grid.boxes.map(({ x, y, n }) => ({
    left: x,
    top: y - TAG,
    right: x + W,
    bottom: y + H,
    id: n.id,
  }))
  const hit = (a: Rect, b: Rect) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  for (const { edge, labelX: x, labelY: y, labelWidth: w } of grid.routes) {
    const label = { id: edge.id, left: x - w / 2, top: y - 13, right: x + w / 2, bottom: y + 13 }
    for (const box of obstacles) assert.ok(!hit(label, box), '标注重叠 ' + edge.id + ' / ' + box.id)
    obstacles.push(label)
  }
  const lines: Rect[] = []
  for (const { edge, points } of grid.routes) {
    for (const [i, [x, y]] of points.slice(1).entries()) {
      const [a, b] = points[i]
      assert.ok((x === a) !== (y === b), '只允许非零正交线段')
      const line = {
        id: edge.id,
        left: Math.min(a, x),
        right: Math.max(a, x),
        top: Math.min(b, y),
        bottom: Math.max(b, y),
      }
      for (const r of obstacles)
        if (r.id !== edge.id) assert.ok(!hit(line, r), '压字或穿屏 ' + edge.id + ' / ' + r.id)
      for (const r of lines)
        if (r.id !== edge.id) {
          const overlap =
            line.left <= r.right && line.right >= r.left && line.top <= r.bottom && line.bottom >= r.top
          assert.ok(!overlap, '交叉或共线 ' + edge.id + ' / ' + r.id)
        }
      lines.push(line)
    }
  }
  return grid
}
function fork(g: Graph, a: PageNode, id: string, y: number, sub = true) {
  const n = {
    ...g.nodes[2],
    id,
    parentNodeId: a.id,
    laneId: a.laneId,
    actions: [],
    placement: sub ? ('sub-row' as const) : ('main-row' as const),
    level: 'L3',
  }
  a.actions.push({
    actionId: id,
    targetNodeId: id,
    label: '展开' + id,
    kind: 'navigate',
    stateDesc: '',
    anchorYRatio: y,
  })
  g.nodes.push(n)
  return n
}
test('主排中间页分叉、子页再分叉和三个跨泳道入口互不相交', () => {
  const g = sampleGraph()
  const [home, detail, child, stats] = g.nodes
  child.parentNodeId = detail.id
  const detailAction = home.actions.pop()!
  detail.actions.push(detailAction)
  fork(g, detail, 'next', 0.59, false)
  const early = fork(g, detail, 'early', 0.22)
  fork(g, child, 'nested', 0.58)
  for (let i = 0; i < 3; i++) {
    const id = 'jump' + i
    const dest = i ? fork(g, home, id, 0.4 + i * 0.2, false) : stats
    if (!i) home.actions.push({ ...detailAction, actionId: id, targetNodeId: dest.id })
    else {
      dest.laneId = id
      dest.code = i + 2 + '.1'
      g.lanes.push({ ...g.lanes[1], id, order: i + 2 })
    }
  }
  const grid = assertClear(g)
  const get = (n: PageNode) => grid.boxes.find((v) => v.n.id === n.id)!
  assert.equal(get(early).x, get(detail).x)
  assert.ok(get(child).x > get(early).x)
  assert.equal(grid.routes.filter((r) => r.kind === 'lane').length, 3)
  for (const r of grid.routes.filter((r) => r.kind === 'branch')) {
    assert.equal(r.points.at(-1)![1], grid.boxes.find((v) => v.n.id === r.edge.toNodeId)!.y - TAG - 6)
  }
})
test('同一主排上多个父页的分支按序错位', () => {
  const g = sampleGraph()
  const [home, detail] = g.nodes
  const last = fork(g, detail, 'last', 0.48, false)
  for (const [i, parent] of [home, detail, last].entries()) {
    fork(g, parent, 'one' + i, 0.33)
    fork(g, parent, 'two' + i, 0.88)
  }
  assertClear(g)
})
test('底栏遮挡时收紧内容并重新采集按钮坐标', { skip: !chromePath }, async () => {
  const node = sampleGraph().nodes[0]
  const button = node.actions[0]
  node.htmlFragment =
    '<div style="width:375px;height:706px;display:flex;flex-direction:column"><div style="flex:1;overflow:auto"><div style="height:680px"></div><button data-action="' +
    button.actionId +
    '">详情</button></div><footer style="height:60px">语音</footer></div>'
  await anchors([node])
  assert.match(node.htmlFragment, /zoom:/)
  assert.ok(button.anchorYRatio * H < 646 && button.anchorYRatio * H > 530)
  const fitted = structuredClone(node)
  await anchors([node])
  assert.deepEqual(node, fitted)
})
test('叠卡标签只占露出的空间，按钮锚点随可见区域居中', { skip: !chromePath }, async () => {
  const node = sampleGraph().nodes[0],
    button = node.actions[0]
  node.htmlFragment =
    '<div style="width:375px;height:706px;position:relative"><button data-action="' +
    button.actionId +
    '" style="position:absolute;top:80px;width:300px;height:58px"><i data-icon="calendar"></i>查看排程</button><div style="position:absolute;top:120px;width:330px;height:240px;background:black">前景卡</div></div>'
  const [layout] = await anchors([node])
  assert.equal(button.anchorYRatio * H, 100)
  assert.ok(layout.some(([type, , y, , h]) => type === 2 && y === 80 && h === 40))
  assert.match(node.htmlFragment, /data-icon="calendar"/)
  assert.doesNotMatch(node.htmlFragment, /<svg/)
  const fitted = structuredClone(node)
  await anchors([node])
  assert.deepEqual(node, fitted)
})
test('窄按钮留出单行短标签的位置', { skip: !chromePath }, async () => {
  const node = sampleGraph().nodes[0]
  node.htmlFragment =
    '<div style="width:375px;height:706px"><button data-action="go" style="width:94px;height:38px;display:flex;align-items:center;font:14px monospace;gap:4px;padding:0 12px;border:2.5px solid"><span>ABC DEF</span><i data-icon="next"></i></button></div>'
  const [layout] = await anchors([node])
  assert.match(node.htmlFragment, /white-space:nowrap/)
  assert.ok(layout.some(([type, , , w, h]) => type === 2 && w === 94 && h === 38))
})

test('按实测后字号、前景色及点击位置识别不可读控件，区分建议与遮挡', { skip: !chromePath }, async () => {
  const results: { blocking: boolean; problems: string[] }[] = []
  const button = '<button data-action="go" style="height:44px;width:144px">查看日程</button>'
  const samples = [
    '<div style="background:white;color:white">相同颜色</div>' + button,
    '<div style="position:relative">' +
      button +
      '<div style="position:absolute;inset:0;background:white"></div></div>',
    '<div style="zoom:.8;font-size:14px"><p>今天</p><p>明天</p><p>昨天</p></div><button data-action="go" style="height:16px">查看</button>',
    '<div style="background:black;color:white">清晰</div>' + button,
  ]
  await anchors(
    samples.map((htmlFragment) => ({ ...sampleGraph().nodes[0], htmlFragment })),
    (report) => results.push(report),
  )
  assert.deepEqual(
    results.map((r) => r.blocking),
    [true, true, false, false],
  )
  assert.match(results[0].problems.join(), /同色/)
  assert.match(results[1].problems.join(), /遮挡/)
  assert.match(results[2].problems.join(), /12px.*过小/)
  assert.deepEqual(results[3].problems, [])
})

test('只在新方案的已知底色上校正低对比度，跳过渐变并保持已选稿原文', { skip: !chromePath }, async () => {
  const candidate = sampleGraph().nodes[0]
  candidate.htmlFragment =
    '<div style="background:#fff;font-size:12px"><span style="color:rgba(31,36,33,.3)">今日 09:40</span><span style="color:#efeaea;background:linear-gradient(black,white)">复杂背景</span><button style="height:44px;background:#1f6e58;color:white" data-action="go">继续</button></div>'
  const selected = structuredClone(candidate)
  await anchors([selected])
  assert.equal(selected.htmlFragment, candidate.htmlFragment)
  const reports: string[][] = []
  await anchors([candidate], (report) => reports.push(report.problems))
  assert.deepEqual(reports, [[]])
  assert.notEqual(candidate.htmlFragment, selected.htmlFragment)
  assert.match(candidate.htmlFragment, /color:rgba\(31, 36, 33, 0\.[6-9]\d*\).*今日 09:40/)
  assert.match(candidate.htmlFragment, /color:#efeaea;background:linear-gradient\(black,white\)/)
  assert.match(candidate.htmlFragment, /data-action="go">继续/)
  const previous = candidate.htmlFragment
  await anchors([candidate], () => {})
  assert.equal(candidate.htmlFragment, previous)
})
