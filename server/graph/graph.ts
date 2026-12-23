import { activeVisual, boardVisual } from '../../shared/visual'
import { carryTask, painted } from '../workflow/visual'
import type { Visual } from '../../shared/contracts'
import { anchors } from './anchors'
import { check, save, read, validate } from '../config/loader'
import { dir, persist } from './store'
import { publish } from '../workflow/sse-bus'
import { context, job } from '../workflow/engine'
import type { Graph, PageNode } from '../../shared/contracts'
import type { Project } from '../../shared/project'
import { lint } from '../../shared/lint'
import { clean } from './sanitize'
export function current(p: Project) {
  check(p.graph, '请先生成全景')
  return p.graph
}
export function locked(g: Graph, n: PageNode) {
  return !!g.lanes.find((l) => l.id === n.laneId)?.locked
}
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
      .filter((a) => a.kind !== 'inline-state' && ids.has(a.targetNodeId))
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
export function commit(p: Project, graph: Graph, visual: Visual | null = boardVisual(p) ?? null) {
  const g = normalize(structuredClone(graph))
  g.version = (p.graph?.version || 0) + 1
  const base = dir(p.id)
  const issues = lint(g, p.rules)
  save(base + '/snapshots/' + g.version + '.json', g)
  const next = {
    ...p,
    graphVisuals: { ...p.graphVisuals, [g.version]: visual },
    graph: g,
    proposal: undefined,
    versions: [...p.versions, g.version],
  }
  // project.json is the authoritative commit point. graph.json is a readable mirror.
  save(base + '/graph.json', g)
  try {
    persist(next, 'graph.updated', g.version)
  } catch (e) {
    if (p.graph) save(base + '/graph.json', p.graph)
    throw e
  }
  Object.assign(p, next)
  publish(p.id, 'lint.report', issues)
  return g
}
export function restore(p: Project, version: number) {
  check(p.versions.includes(version), '快照不存在')
  const graph = read<Graph | null>(dir(p.id) + '/snapshots/' + version + '.json', null)
  check(graph, '快照丢失')
  return commit(p, graph, p.graphVisuals?.[version] ?? null)
}
export function panorama(p: Project) {
  return job(p, '全景编排', async (call, step) => {
    const old = p.graph
    const ctx = context(p)
    const visual = activeVisual(p)
    step('编排泳道与跳转')
    const g = await call(
      'panorama-composer',
      'panorama-graph',
      '根据 path 与需求生成完整全景，至少两个非空泳道，每条 2–4 页，优先保留已选主干和按钮。每条泳道从左到右排列主线，分叉页用 sub-row。每页用精炼的内联 HTML，按钮要带 data-action。edges 由系统根据动作重算，可返回空数组。已锁定泳道按原 ID 保留，无需返回其页面。' +
        (visual ? carryTask : ''),
      {
        ...ctx,
        visual,
        existing: old?.lanes,
        lockedPages: old?.nodes
          .filter((n) => locked(old, n))
          .map((n) => ({ id: n.id, laneId: n.laneId, title: n.title })),
      },
      '',
      false,
    )
    for (const l of g.lanes) l.locked = false
    if (visual) for (const n of g.nodes) n.htmlFragment = painted(n.htmlFragment, visual)
    if (old) {
      const fixed = old.lanes.filter((l) => l.locked)
      const keep = new Set(fixed.map((l) => l.id))
      const nodes = old.nodes.filter((n) => keep.has(n.laneId))
      g.lanes = [...fixed, ...g.lanes.filter((l) => !keep.has(l.id))]
      g.nodes = [...nodes, ...g.nodes.filter((n) => !keep.has(n.laneId) && !nodes.some((o) => o.id === n.id))]
      for (const n of nodes)
        for (const a of n.actions)
          if (old.nodes.some((t) => t.id === a.targetNodeId))
            check(
              g.nodes.some((t) => t.id === a.targetNodeId),
              '锁定页面的目标会丢失，已保留原图',
            )
    }
    g.lanes = g.lanes.filter((l) => g.nodes.some((n) => n.laneId === l.id))
    check(g.lanes.length >= 2, '未生成两条有效泳道，请重试')
    step('校验页面、连线与规则')
    await anchors(g.nodes.filter((n) => !locked(g, n)))
    commit(p, g, visual ?? null)
    return 'done'
  })
}
