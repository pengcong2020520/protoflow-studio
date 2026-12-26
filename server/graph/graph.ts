import { check, validate } from '../config/loader'
import type { Graph } from '../../shared/contracts'
import { clean } from './sanitize'

function unique(ids: string[]) {
  check(new Set(ids).size === ids.length, '重复的页面、泳道或动作编号')
}

export function normalize(g: Graph) {
  validate('panorama-graph', g)
  unique(g.nodes.map((n) => n.id))
  unique(g.lanes.map((l) => l.id))
  const ids = new Set(g.nodes.map((n) => n.id))
  for (const n of g.nodes) {
    check(
      g.lanes.some((l) => l.id === n.laneId),
      '页面未归入泳道',
    )
    unique(n.actions.map((a) => a.actionId))
    n.htmlFragment = clean(n.htmlFragment)
    check(n.htmlFragment, '页面内容为空')
  }
  g.edges = g.nodes.flatMap((n) =>
    n.actions
      .filter((a) => (a.kind === 'navigate' || a.kind === 'drawer') && ids.has(a.targetNodeId))
      .map((a) => ({
        id: JSON.stringify([n.id, a.actionId]),
        fromNodeId: n.id,
        fromActionId: a.actionId,
        toNodeId: a.targetNodeId,
        label: a.label,
        color: '#dc684a',
      })),
  )
  return g
}
