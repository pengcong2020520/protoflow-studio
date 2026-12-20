import type { Graph, PageNode } from './contracts'
export const W = 375,
  H = 706,
  TAG = 28,
  GAP = 175
type Box = { x: number; y: number; n: PageNode }
type Lane = Graph['lanes'][number] & { top: number; height: number }
export function layout(g: Graph) {
  const boxes = new Map<string, Box>(),
    lanes: Lane[] = []
  let top = 12,
    width = 600
  for (const l of [...g.lanes].sort((a, b) => a.order - b.order)) {
    const nodes = g.nodes.filter((n) => n.laneId === l.id)
    const main = nodes
      .filter((n) => n.placement === 'main-row')
      .sort((a, b) => a.level.localeCompare(b.level, undefined, { numeric: true }))
    const place = (n: PageNode, col: number, row: number) => {
      const x = 60 + col * (W + GAP),
        y = top + 116 + row * (H + 118 + TAG)
      boxes.set(n.id, { x, y, n })
      width = Math.max(width, x + W + 100)
    }
    main.forEach((n, i) => place(n, i, 0))
    const subs = nodes.filter((n) => n.placement === 'sub-row')
    const parent = (n: PageNode) => boxes.get(n.parentNodeId || '')
    const anchor = (n: PageNode) =>
      parent(n)?.n.actions.find((a) => a.targetNodeId === n.id)?.anchorYRatio ?? 0.5
    subs.sort((a, b) => (parent(a)?.x || 0) - (parent(b)?.x || 0) || anchor(a) - anchor(b))
    let next = 0
    for (const n of subs) {
      const col = Math.max(next, Math.round(((parent(n)?.x || 60) - 60) / (W + GAP)))
      place(n, col, 1)
      next = col + 1
    }
    const height = 116 + H + 66 + (subs.length ? H + TAG + 118 : 0)
    lanes.push({ ...l, top, height })
    top += height + 20
  }
  const routes: {
    edge: Graph['edges'][number]
    points: number[][]
    d: string
    labelX: number
    labelY: number
  }[] = []
  const tracks = new Map<string, number>()
  for (const edge of g.edges) {
    const a = boxes.get(edge.fromNodeId),
      b = boxes.get(edge.toNodeId)
    if (!a || !b) continue
    const ratio = a.n.actions.find((t) => t.actionId === edge.fromActionId)?.anchorYRatio ?? 0.5
    const y = Math.round(a.y + H * ratio),
      x = a.x + W
    const count = tracks.get(a.n.id) || 0
    tracks.set(a.n.id, count + 1)
    const offset = 12 * (count % 5)
    let pts: number[][],
      labelX = x + 82,
      labelY = y - 10
    if (a.y === b.y && b.x === x + GAP) {
      pts = [
        [x, y],
        [b.x - 8, y],
      ]
    } else if (a.n.laneId === b.n.laneId && a.y < b.y) {
      // Route siblings from the outside inward so each successive branch can
      // run above the last one without traversing its final vertical segment.
      const siblings = [...boxes.values()]
        .filter((v) => v.n.parentNodeId === a.n.id && v.y === b.y)
        .sort((a, b) => a.x - b.x)
      const index = Math.max(0, siblings.indexOf(b))
      const corridor = b.y - TAG - 26 - Math.min(index, 3) * 24,
        tx = b.x + W / 2
      const start = a.x,
        turn = start - 50 + Math.min(index, 3) * 12
      pts = [
        [start, y],
        [turn, y],
        [turn, corridor],
        [tx, corridor],
        [tx, b.y - TAG - 6],
      ]
      labelX = (turn + tx) / 2
      labelY = corridor - 8
    } else {
      const tx = b.x + W / 2,
        ty = b.y - TAG - 23
      if (a.n.laneId === b.n.laneId && a.y === b.y) {
        pts = [
          [x, y],
          [x + 40 + offset, y],
          [x + 40 + offset, ty - offset],
          [tx, ty - offset],
          [tx, b.y - TAG - 6],
        ]
      } else {
        const outer = width - 24 - offset,
          sy = a.y + H + 30
        pts = [
          [x, y],
          [x + 36 + offset, y],
          [x + 36 + offset, sy],
          [outer, sy],
          [outer, ty],
          [tx, ty],
          [tx, b.y - TAG - 6],
        ]
      }
      labelX = tx + 85
      labelY = ty - 6
    }
    routes.push({ edge, points: pts, d: 'M' + pts.map((p) => p.join(' ')).join(' L'), labelX, labelY })
  }
  return { lanes, boxes: [...boxes.values()], width, height: top, routes }
}
export const short = (s: string, n = 10) => ([...s].length > n ? [...s].slice(0, n - 1).join('') + '…' : s)
