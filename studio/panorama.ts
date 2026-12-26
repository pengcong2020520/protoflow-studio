import type { Graph, PageNode, Variant } from '../shared/contracts'
import { bindingIssue } from '../shared/bindings'
import { isReturn, targetName } from '../shared/destinations'
import { lint } from '../shared/lint'
import { initialRules } from '../shared/project'
import type { Step } from './flow'

export type Selection = {
  step: Step
  id: string
  recipe: Variant['recipe']
  actions: Variant['actions']
  htmlFragment: string
}
function requireValue(value: unknown, detail: string): asserts value {
  if (!value) throw Error(detail)
}

// Replay fixtures predate action IDs on steps. Permit a unique textual match only
// for these, never synthesize an entrance or guess between similar buttons.
function entrance(step: Step, actions: Variant['actions']) {
  const links = actions.filter((a) => a.kind !== 'inline-state' && !isReturn(a))
  const choose = (test: (a: Variant['actions'][number]) => boolean) => {
    const matches = links.filter(test)
    if (matches.length === 1) return matches[0]
  }
  return step.actionId
    ? choose(
        (a) =>
          a.actionId === step.actionId &&
          targetName(a) === step.name &&
          (!step.viaKind || step.viaKind === a.kind),
      )
    : (choose((a) => a.suggestedTargetTitle.trim() === step.name) ??
        choose((a) => a.label === step.via) ??
        choose((a) => !!step.via && a.label.includes(step.via)))
}
export function assemble(
  title: string,
  selected: Selection[],
  version: number,
  replay: boolean,
  rules = initialRules,
) {
  const drafted = new Map(selected.map((d) => [d.step.id, d]))
  const nodes: PageNode[] = [],
    edges: Graph['edges'] = []
  const seen = new Set<string>()
  const visit = (key: string, parent: PageNode | null, depth: number) => {
    const d = drafted.get(key)
    requireValue(d && !seen.has(key), '页面层级无效，请重新选择')
    seen.add(key)
    const n: PageNode = {
      id: d.id,
      code: 'L1-' + (nodes.length + 1),
      laneId: 'main',
      level: String(depth),
      title: parent ? d.step.name : '首屏',
      parentNodeId: parent?.id || null,
      placement: 'sub-row',
      recipe: d.recipe,
      htmlFragment: d.htmlFragment,
      actions: [],
    }
    const issue = bindingIssue(d)
    requireValue(!issue, n.title + ' · ' + issue)
    nodes.push(n)
    const links = new Map<string, Selection>()
    for (const k of d.step.children) {
      const child = drafted.get(k)
      requireValue(child && child.step.parent === key, '下级页面缺失，请重新选择')
      const a = entrance(child.step, d.actions)
      requireValue(
        a && !links.has(a.actionId),
        '请在「' + n.title + '」确认通往「' + child.step.name + '」的唯一入口',
      )
      links.set(a.actionId, child)
    }
    const ids = new Set<string>()
    for (const a of d.actions) {
      requireValue(!ids.has(a.actionId), n.title + '有重复的操作编号，请检查「' + a.label + '」')
      ids.add(a.actionId)
      const common = { actionId: a.actionId, label: a.label, anchorYRatio: 0.5 }
      const child = links.get(a.actionId)
      if (child) {
        n.actions.push({ ...common, targetNodeId: child.id, kind: a.kind, stateDesc: a.stateDesc })
        edges.push({
          id: child.step.id,
          fromNodeId: n.id,
          toNodeId: child.id,
          fromActionId: a.actionId,
          label: a.label,
          color: '#15876f',
        })
        continue
      }
      // Return is a stack operation, not a second incoming edge on the ancestor.
      const back =
        parent &&
        (isReturn(a) || (a.kind !== 'inline-state' && a.suggestedTargetTitle.trim() === parent.title))
      const omitted = a.kind !== 'inline-state' && !back
      requireValue(!omitted || replay, '「' + n.title + '」的「' + a.label + '」缺少下级页面，请核对入口')
      const stateDesc = back
        ? '返回「' + parent.title + '」'
        : omitted
          ? '示例未展开「' + (a.suggestedTargetTitle || a.label) + '」'
          : a.stateDesc
      n.actions.push({ ...common, targetNodeId: '', kind: back ? 'back' : 'inline-state', stateDesc })
    }
    d.step.children.forEach((id) => visit(id, n, depth + 1))
  }
  visit('first', null, 1)
  requireValue(
    seen.size === selected.length && new Set(nodes.map((n) => n.id)).size === nodes.length,
    '存在未连入主线或重复的页面',
  )
  // A toolbar shortcut can precede the primary action in DOM order. Keep the
  // longest verified journey on one row, preserving encounter order for ties.
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const deepest = nodes.reduce((a, b) => (Number(b.level) > Number(a.level) ? b : a))
  for (let n: PageNode | undefined = deepest; n; n = n.parentNodeId ? byId.get(n.parentNodeId) : undefined)
    n.placement = 'main-row'
  nodes.sort((a, b) => Number(b.placement === 'main-row') - Number(a.placement === 'main-row'))
  nodes.forEach((n, j) => {
    n.code = 'L1-' + (j + 1)
  })
  const graph: Graph = {
    version,
    nodes,
    edges,
    lanes: [{ id: 'main', code: 'L1', title, order: 1, locked: false }],
  }
  const [issue] = lint(graph, rules)
  if (issue) throw Error((nodes.find((n) => n.id === issue.nodeId)?.title || '页面') + ' · ' + issue.message)
  return graph
}

// Address text nodes rather than replacing HTML strings. The review cannot alter
// a control, its action ID, icons, markup or the immutable first page.
function copyOf(html: string) {
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) {
    const n = walker.currentNode as Text
    if (n.data.trim() && !n.parentElement?.closest('button,[data-action],svg')) nodes.push(n)
  }
  return { template, nodes }
}
export function reviewCopy(graph: Graph, edits: Record<string, string>) {
  return graph.nodes.map((n, j) =>
    j && !edits[n.id] ? copyOf(n.htmlFragment).nodes.map((node) => node.data.trim()) : [],
  )
}
export function withChanges(
  graph: Graph,
  changes: import('../shared/contracts').Output<'panorama-review'>['changes'],
) {
  const copy = structuredClone(graph)
  copy.nodes.forEach((node, j) => {
    const updates = changes.filter((c) => c.page === 'P' + (j + 1))
    if (!j || !updates.length) return
    const { template, nodes } = copyOf(node.htmlFragment)
    for (const c of updates) {
      const text = nodes[c.index]
      requireValue(text && text.data.trim() === c.before, '所选文字已变更，请重试')
      text.data = text.data.replace(c.before, () => c.after)
    }
    node.htmlFragment = template.innerHTML
  })
  return copy
}
