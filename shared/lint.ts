import type { Graph } from './contracts'
import type { Rule } from './project'
export type Issue = { nodeId: string; rule: string; message: string }
export function lint(g: Graph, rules: Rule[]) {
  const issues: Issue[] = [],
    targets = new Set<string>(),
    ids = new Set(g.nodes.map((n) => n.id))
  const on = (id: string) => rules.some((r) => r.id === id && r.enabled)
  for (const n of g.nodes) {
    const warn = (rule: string, message: string) => {
      if (on(rule)) issues.push({ nodeId: n.id, rule, message })
    }
    const orphan = (s: string) => warn('zero-orphan-actions', s)
    const text = [n.title, n.htmlFragment, ...n.actions.flatMap((a) => [a.label, a.stateDesc])].join(' ')
    if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text))
      warn('no-emoji', '页面包含 Emoji')
    const buttons = [...n.htmlFragment.matchAll(/<button\b[^>]*>/gi)].map(
      (b) => b[0].match(/\bdata-action=["']([^"']+)["']/i)?.[1],
    )
    for (const id of buttons)
      if (!id || !n.actions.some((a) => a.actionId === id)) orphan('存在未绑定动作的按钮')
    for (const a of n.actions) {
      if (!buttons.includes(a.actionId)) orphan('找不到按钮「' + a.label + '」')
      if (a.kind === 'inline-state') {
        if (!a.stateDesc.trim()) orphan('「' + a.label + '」缺少状态说明')
        continue
      }
      if (!ids.has(a.targetNodeId)) {
        orphan('「' + a.label + '」缺少目标页')
        continue
      }
      if (targets.has(a.targetNodeId)) warn('unique-entry', '「' + a.label + '」与其他按钮指向同一页')
      targets.add(a.targetNodeId)
    }
  }
  return issues
}
