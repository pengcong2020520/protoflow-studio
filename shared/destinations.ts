import type { Variant } from './contracts'

export const targetName = (action: { label: string; suggestedTargetTitle?: string }) =>
  action.suggestedTargetTitle?.trim() || action.label.trim()

// Old prototypes represented a stack pop as an inline state with this exact
// description. A screen whose name merely starts with 返回 or 后退 is a route.
export function popsHistory(action: { kind: string; stateDesc: string }) {
  return (
    action.kind === 'back' ||
    (action.kind === 'inline-state' && /^返回「[^」]+」$/.test(action.stateDesc.trim()))
  )
}

export function isReturn(action: Variant['actions'][number]) {
  if (popsHistory(action)) return true
  const label = action.label.trim()
  const title = action.suggestedTargetTitle.trim()
  const legacy = /^(?:返回|后退|返回上一页|返回上一级|上一步|返回首页|关闭|取消)$/
  if (action.kind === 'inline-state') return /^(?:返回|后退|返回上一级|返回上一页)$/.test(label)
  return (
    legacy.test(label) &&
    (!title || legacy.test(title) || /^(?:go[-_])?back$|^pf-back$/i.test(action.actionId))
  )
}

// A visual entry is not a new page if it just opens the same destination,
// updates this page, or returns to an ancestor.
export function destinations(card: Pick<Variant, 'actions'>, prior: string[] = []) {
  const seen = new Set(prior)
  return card.actions.flatMap((a) => {
    const title = targetName(a)
    if (a.kind === 'inline-state' || a.kind === 'back' || !title || isReturn(a) || seen.has(title)) return []
    seen.add(title)
    return [{ title, label: a.label, actionId: a.actionId, kind: a.kind }]
  })
}
