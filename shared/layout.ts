import type { Graph, PageNode } from './contracts'
export const W = 375,
  H = 706,
  TAG = 28,
  GAP = 175
const LEFT = 60,
  HEAD = 124,
  ROW = H + 118 + TAG
type Box = { x: number; y: number; n: PageNode }
type Lane = Graph['lanes'][number] & { top: number; height: number }
type Edge = Graph['edges'][number]
export const short = (s: string, n = 10) => ([...s].length > n ? [...s].slice(0, n - 1).join('') + '…' : s)
export type Route = {
  edge: Edge
  kind: 'main' | 'branch' | 'lane' | 'link'
  points: number[][]
  label: string
  labelWidth: number
  labelX: number
  labelY: number
  d: string
}
const anchor = (n: PageNode, id: string) => n.actions.find((a) => a.actionId === id)?.anchorYRatio ?? 0.5
const center = (b: Box) => b.x + W / 2
function route(
  edge: Edge,
  kind: Route['kind'],
  points: number[][],
  labelX: number,
  labelY: number,
  label = short(edge.label, 9),
): Route {
  return {
    edge,
    kind,
    points,
    labelX,
    labelY,
    label,
    labelWidth: [...label].reduce((w, ch) => w + (/^[ -~]$/.test(ch) ? 9 : 15), 18),
    d: 'M' + points.map((p) => p.join(' ')).join(' L'),
  }
}

export function layout(g: Graph) {
  const boxes = new Map<string, Box>(),
    lanes: Lane[] = []
  const incoming = new Map(g.edges.map((e) => [e.toNodeId, e]))
  const parent = (n: PageNode) => boxes.get(n.parentNodeId || incoming.get(n.id)?.fromNodeId || '')
  const order = (n: PageNode) =>
    parent(n)?.n.actions.find((a) => a.targetNodeId === n.id)?.anchorYRatio ?? 0.5
  let top = 108,
    width = 600
  for (const l of [...g.lanes].sort((a, b) => a.order - b.order)) {
    const nodes = g.nodes.filter((n) => n.laneId === l.id)
    const main = nodes
      .filter((n) => n.placement === 'main-row')
      .sort((a, b) => a.level.localeCompare(b.level, undefined, { numeric: true }))
    const place = (n: PageNode, col: number, row: number) => {
      const x = LEFT + col * (W + GAP),
        y = top + HEAD + row * ROW
      boxes.set(n.id, { x, y, n })
      width = Math.max(width, x + W + LEFT)
    }
    main.forEach((n, i) => place(n, i, 0))
    let pending = nodes.filter((n) => n.placement === 'sub-row'),
      depth = 0
    // Assign one generation at a time. Keep sibling groups contiguous and in
    // parent order, including when several groups compete for the last column.
    while (pending.length) {
      let ready = pending.filter(
        (n) => parent(n) || !pending.some((p) => p.id === (n.parentNodeId || incoming.get(n.id)?.fromNodeId)),
      )
      if (!ready.length) ready = pending // malformed parent cycle
      ready.sort((a, b) => (parent(a)?.x || 0) - (parent(b)?.x || 0) || order(a) - order(b))
      depth++
      const groups = Map.groupBy(ready, (n) => parent(n))
      let next = 0,
        free = Math.max(main.length - ready.length, 0)
      for (const [p, group] of groups) {
        const desired = p ? Math.round((p.x - LEFT) / (W + GAP)) - Math.floor((group.length - 1) / 2) : 0
        const skip = Math.max(0, Math.min(free, desired - next))
        next += skip
        free -= skip
        for (const n of group) place(n, next++, depth)
      }
      pending = pending.filter((n) => !boxes.has(n.id))
    }
    const last = nodes.filter((n) => boxes.get(n.id)!.y === top + HEAD + depth * ROW)
    const outlets = g.edges.filter(
      (e) => last.some((n) => n.id === e.fromNodeId) && !nodes.some((n) => n.id === e.toNodeId),
    )
    const height = HEAD + H + Math.max(54, 34 * outlets.length + 28) + depth * ROW
    lanes.push({ ...l, top, height })
    top += height + 20
  }
  const pairs = g.edges.flatMap((edge) => {
    const a = boxes.get(edge.fromNodeId),
      b = boxes.get(edge.toNodeId)
    return a && b ? [{ edge, a, b }] : []
  })
  const routes: Route[] = []
  for (const { edge, a, b } of pairs) {
    const y = Math.round(a.y + H * anchor(a.n, edge.fromActionId)),
      x = a.x + W
    const tx = center(b),
      ty = b.y - TAG - 6
    if (a.y === b.y && b.x === x + GAP) {
      routes.push(
        route(
          edge,
          'main',
          [
            [x, y],
            [b.x - 8, y],
          ],
          x + GAP / 2 - 4,
          y - 22,
        ),
      )
    } else if (a.n.laneId === b.n.laneId && b.y === a.y + ROW) {
      // Fan out from the bottom. The outermost child turns first, so
      // no horizontal segment passes through a sibling's final drop.
      const across = pairs.filter((p) => p.a.y === a.y && p.b.y === b.y).sort((l, r) => l.b.x - r.b.x)
      const siblings = across.filter((p) => p.a === a)
      const i = siblings.findIndex((p) => p.edge === edge)
      // Reserve the left half for long downward links from a shared entry.
      const rail =
        a.x === LEFT &&
        pairs.some((p) => p.a === a && p.b.x === LEFT && p.b.y > a.y && p.b.n.laneId !== a.n.laneId)
      const sx = rail
          ? center(a) + (W * i) / (2 * siblings.length)
          : a.x + (W * (i + 1)) / (siblings.length + 1),
        sy = a.y + H
      const rank = across.findIndex((p) => p.edge === edge)
      const outer = tx < sx ? rank : across.length - 1 - rank
      const turn = sy + 20 + outer * Math.min(20, 42 / across.length)
      const pts =
        sx === tx
          ? [
              [sx, sy],
              [tx, ty],
            ]
          : [
              [sx, sy],
              [sx, turn],
              [tx, turn],
              [tx, ty],
            ]
      const r = route(edge, 'branch', pts, tx, ty - 28)
      r.labelX += r.labelWidth / 2 + 12
      routes.push(r)
    } else if (a.x === LEFT && b.x === LEFT && a.y < b.y && a.n.laneId !== b.n.laneId) {
      // Nested left-hand tracks, with the farthest destination on the outside.
      const links = pairs
        .filter((p) => p.a === a && p.b.x === LEFT && p.b.y > a.y && p.b.n.laneId !== a.n.laneId)
        .sort((l, r) => r.b.y - l.b.y)
      const i = links.findIndex((p) => p.edge === edge)
      const track = 16 + (i * 22) / Math.max(2, links.length - 1)
      const sx = LEFT + 139 + (i * 44) / links.length,
        sy = a.y + H,
        turn = sy + 24 + i * 34
      const end = b.y + 68
      routes.push(
        route(
          edge,
          'lane',
          [
            [sx, sy],
            [sx, turn],
            [track, turn],
            [track, end],
            [b.x - 8, end],
          ],
          LEFT + 56,
          turn,
          short(edge.label, 4) + ' · ' + short(b.n.code, 4),
        ),
      )
    } else {
      // Non-adjacent or reverse navigation goes above the target's title.
      const offset = pairs.filter((p) => p.a === a).findIndex((p) => p.edge === edge) * 12
      const turn = b.y - TAG - 24 - offset,
        via = x + 28 + offset
      routes.push(
        route(
          edge,
          'link',
          [
            [x, y],
            [via, y],
            [via, turn],
            [tx, turn],
            [tx, ty],
          ],
          tx + 98,
          turn - 17,
        ),
      )
    }
  }
  return { lanes, boxes: [...boxes.values()], width, height: top, routes }
}
