import { randomUUID } from 'node:crypto'
import type { Graph, Impact, Output, PageNode, Variant } from '../../shared/contracts'
import { findCard, type Project, type Proposal } from '../../shared/project'
import { check, validate } from '../config/loader'
import { free, job, context } from '../workflow/engine'
import { current, locked, commit } from './graph'
import { persist } from './store'
import { clean } from './sanitize'
import { esc } from './html-renderer'
import { boardVisual } from '../../shared/visual'
import { carryTask, painted } from '../workflow/visual'
import { anchors } from './anchors'
function page(g: Graph, id: string) {
  const n = g.nodes.find((t) => t.id === id)
  check(n, '目标页面不存在')
  return n
}
export function replacement(g: Graph, old: PageNode, v: Variant) {
  const needed = new Map<string, string>()
  const actions = v.actions.map(({ suggestedTargetTitle: title, ...a }, i) => {
    const previous = old.actions.find((x) => x.actionId === a.actionId || x.label === a.label)
    let target = ''
    if (a.kind !== 'inline-state') {
      const known = g.nodes.find((n) => n.id !== old.id && n.title === title)
      // A reused button id is insufficient if the designer explicitly asked for a different destination.
      target = known?.id || (!title ? previous?.targetNodeId : '') || ''
      if (!g.nodes.some((t) => t.id === target)) {
        target = 'child_' + randomUUID().slice(0, 8)
        needed.set(target, title || a.label)
      }
    }
    return {
      ...a,
      targetNodeId: target,
      anchorYRatio: previous?.anchorYRatio ?? (i + 1) / (v.actions.length + 1),
    }
  })
  const next = { ...old, title: v.title, recipe: v.recipe, htmlFragment: clean(v.htmlFragment), actions }
  return { next, needed }
}
function child(parent: PageNode, id: string, title: string, i: number): PageNode {
  return {
    id,
    title,
    code: parent.code + '.' + (i + 1),
    level: 'L' + (Number(parent.level.replace(/\D/g, '') || 1) + 1),
    laneId: parent.laneId,
    parentNodeId: parent.id,
    placement: 'sub-row',
    recipe: { layoutSkeleton: 'status-panel', infoDimension: 'result', interactionModel: 'acknowledge' },
    htmlFragment:
      '<div style="padding:32px 22px;background:#f4f6f7;height:706px"><h2>' +
      esc(title) +
      '</h2><section style="background:white;padding:20px;border-radius:20px">来自 ' +
      esc(parent.title) +
      '</section></div>',
    actions: [],
  }
}
export function analyze(
  g: Graph,
  old: PageNode,
  v: Variant,
  change: ReturnType<typeof replacement>,
  raw: Output<'ripple-proposal'>,
): Proposal {
  const { next, needed } = change,
    impacts: Impact[] = []
  const incoming = g.edges.filter((e) => e.toNodeId === old.id).map((e) => e.fromNodeId)
  const outgoing = g.edges.filter((e) => e.fromNodeId === old.id).map((e) => e.toNodeId)
  const remaining = new Set(next.actions.map((a) => a.targetNodeId))
  const push = (
    id: string,
    scope: Impact['scope'],
    changeType: Impact['changeType'],
    reason: string,
    patchedNode: PageNode | null,
    laneLocked = false,
  ) => {
    impacts.push({
      impactId: randomUUID(),
      affectedNodeId: id,
      scope,
      changeType,
      reason,
      patchedNode,
      laneLocked,
      autoSelected: !laneLocked,
    })
  }
  for (const id of new Set([...incoming, ...outgoing, ...remaining])) {
    const n = g.nodes.find((t) => t.id === id)
    if (!n || n.id === old.id) continue
    const hint = raw.impacts.find((h) => h.affectedNodeId === id)
    const scope = n.laneId !== old.laneId ? 'cross-lane' : incoming.includes(id) ? 'upstream' : 'downstream'
    if (locked(g, n)) {
      push(id, scope, 'warning-locked-lane', n.title + ' 所在链路已锁定，跳过修改。', null, true)
      continue
    }
    const orphan =
      outgoing.includes(id) &&
      !remaining.has(id) &&
      !g.edges.some((e) => e.fromNodeId !== old.id && e.toNodeId === id)
    if (orphan && !incoming.includes(id) && !g.edges.some((e) => e.fromNodeId === id)) {
      push(id, scope, 'archive-orphan-node', '「' + n.title + '」原有的唯一入口已移除，建议归档。', null)
      continue
    }
    const patch = hint?.patchedNode
    if (
      patch &&
      patch.id === n.id &&
      patch.laneId === n.laneId &&
      hint.changeType === 'update-edge-and-copy'
    ) {
      push(id, scope, 'update-edge-and-copy', hint.reason, {
        ...n,
        title: patch.title,
        recipe: patch.recipe,
        htmlFragment: clean(patch.htmlFragment),
        actions: patch.actions,
      })
    } else if (
      incoming.includes(id) &&
      n.actions.some((a) => a.targetNodeId === old.id && a.label.includes(old.title)) &&
      old.title !== next.title
    ) {
      const actions = n.actions.map((a) =>
        a.targetNodeId === old.id ? { ...a, label: a.label.replace(old.title, next.title) } : a,
      )
      push(id, scope, 'update-edge-and-copy', '同步上游入口名称为「' + next.title + '」。', {
        ...n,
        actions,
        htmlFragment: n.htmlFragment.replaceAll(esc(old.title), esc(next.title)),
      })
    }
  }
  for (const [id, title] of needed) {
    const hint = raw.impacts.find(
      (h) => h.changeType === 'add-node' && (h.affectedNodeId === id || h.patchedNode?.title === title),
    )
    const base = child(next, id, title, impacts.length)
    const patch = hint?.patchedNode
    push(
      id,
      'downstream',
      'add-node',
      hint?.reason || '为新入口补建「' + title + '」状态页。',
      patch
        ? {
            ...base,
            title: patch.title,
            recipe: patch.recipe,
            htmlFragment: clean(patch.htmlFragment),
            actions: patch.actions,
          }
        : base,
    )
  }
  const proposal = validate('ripple-proposal', {
    proposalId: randomUUID(),
    targetNodeId: old.id,
    chosenVariantKey: v.variantKey,
    summary: raw.summary,
    impacts,
  })
  return { ...proposal, replacement: next, version: g.version }
}
export function propose(p: Project, id: string, variantId: string) {
  const g = current(p),
    old = page(g, id),
    v = findCard(p, variantId)
  check(
    v &&
      p.rounds.some(
        (r) => r.complete && r.version === g.version && r.nodeId === id && variantId.startsWith(r.id + ':'),
      ),
    '候选已失效，请重新生成',
  )
  check(!locked(g, old), '链路已锁定')
  return job(p, '联动分析', async (call, step) => {
    p.proposal = undefined
    const change = replacement(g, old, v)
    const related = new Set(
      g.edges
        .filter((e) => e.fromNodeId === id || e.toNodeId === id)
        .flatMap((e) => [e.fromNodeId, e.toNodeId]),
    )
    const visual = boardVisual(p)
    const raw = await call(
      'ripple-coordinator',
      'ripple-proposal',
      '生成联动确认单。保留受影响页的 id 和 laneId；needed 中每个新目标按给定 id 提供一个完整 add-node 状态页，不增加新的跳转。只在有实质变化时提出相邻页补丁。' +
        (visual ? carryTask : ''),
      {
        rules: context(p).rules,
        visual,
        old,
        next: change.next,
        needed: Object.fromEntries(change.needed),
        lanes: g.lanes,
        neighbors: g.nodes.filter((n) => n.id !== id && related.has(n.id)),
        chosenVariantKey: v.variantKey,
      },
      id,
      false,
    )
    if (visual)
      for (const { patchedNode } of raw.impacts)
        if (patchedNode) patchedNode.htmlFragment = painted(patchedNode.htmlFragment, visual)
    const proposal = analyze(g, old, v, change, raw)
    step('核对依赖、按钮和锁定范围')
    await anchors([
      proposal.replacement,
      ...proposal.impacts.flatMap((i) => (i.patchedNode ? [i.patchedNode] : [])),
    ])
    p.proposal = proposal
    persist(p, 'proposal.waiting_approval', proposal.proposalId)
    return 'waiting'
  })
}
export function confirm(p: Project, id: string, selected: string[]) {
  free(p)
  const plan = p.proposal,
    g = structuredClone(current(p))
  check(plan && plan.proposalId === id && plan.version === g.version, '确认单已失效，请重新分析')
  check(!locked(g, page(g, plan.targetNodeId)), '目标已锁定')
  check(
    Array.isArray(selected) &&
      selected.every((id) => plan.impacts.some((i) => i.impactId === id && !i.laneLocked)),
    '无效或锁定的联动项',
  )
  const touched = new Set([plan.targetNodeId])
  g.nodes = g.nodes.map((n) => (n.id === plan.targetNodeId ? plan.replacement : n))
  for (const i of plan.impacts) {
    if (!selected.includes(i.impactId)) continue
    const node = i.patchedNode
    if (i.changeType === 'add-node' && node) {
      check(!locked(g, node), '链路已锁定')
      g.nodes.push(node)
    } else {
      const n = page(g, i.affectedNodeId)
      check(!locked(g, n), '不能改动锁定页面')
      if (i.changeType === 'archive-orphan-node') g.nodes = g.nodes.filter((t) => t !== n)
      else if (node) g.nodes = g.nodes.map((t) => (t === n ? node : t))
    }
    touched.add(i.affectedNodeId)
  }
  const ids = new Set(g.nodes.map((n) => n.id))
  for (const n of g.nodes) {
    for (const a of n.actions)
      if (a.kind !== 'inline-state' && !ids.has(a.targetNodeId)) {
        check(
          !touched.has(n.id) && !p.graph!.nodes.some((t) => t.id === a.targetNodeId),
          '存在失去目标的跳转，请勾选对应补建项或取消相关修改',
        )
      }
  }
  g.lanes = g.lanes.filter((l) => g.nodes.some((n) => n.laneId === l.id))
  const result = commit(p, g)
  if (p.job) p.job.status = 'done'
  persist(p)
  return result
}
