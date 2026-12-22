import type { Variant } from './contracts'

// A visual entry is not a new page if it just opens the same destination,
// updates this page, or returns to an ancestor.
export function destinations(card: Pick<Variant, 'actions'>, prior: string[] = []) {
  const seen = new Set(prior)
  return card.actions.flatMap((a) => {
    const title = a.suggestedTargetTitle.trim() || a.label.trim()
    if (a.kind === 'inline-state' || !title || /^(返回|后退|关闭|取消|上一步)/.test(title) || seen.has(title))
      return []
    seen.add(title)
    return [{ title, label: a.label, actionId: a.actionId }]
  })
}
