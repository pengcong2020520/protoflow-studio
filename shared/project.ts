import type { Direction, Output, Variant, Visual } from './contracts'
// Rendered element kind, left, top, width, height in mobile pixels.
export type FrameLayout = number[][]
export type VisualReview = {
  checks: Output<'visual-review'>['checks']
  // Manual redraws compare the new page to its retired version separately.
  replacement?: Output<'visual-review'>['checks'][number]
  // Target pair -> matching labels in the original reviewer image.
  reused?: Record<string, string>
  // Only counts and anonymous conflicts. No other project's content or identity.
  local?: { workspaceScreens: number; hits: Output<'visual-review'>['checks'] }
  redraw: Variant['variantKey'][]
}
export type Round = {
  id: string
  parent: string
  depth: number
  kind: string
  nodeId: string
  version: number
  visualMode?: 'compare' | 'shared' | 'sample'
  // Only same-step alternatives count as history when the brand is locked.
  // Absent on legacy projects, present even for a first layout batch.
  layoutGroup?: string
  comparedScreens?: number
  // Server-side identities of the exact frames in the final accepted review.
  reviewInputs?: Record<string, string>
  geometry?: Partial<Record<Variant['variantKey'], FrameLayout>>
  directions?: Partial<Record<Variant['variantKey'], Direction & { key: string; display: string }>>
  reviews?: VisualReview[]
  screens?: Output<'screen-review'>['screens']
  reviewState?: 'pending' | 'done' | 'failed'
  visuals?: Partial<Record<Variant['variantKey'], Visual>>
  cards: Variant[]
  complete: boolean
}
// A stored "done" flag alone cannot certify a round. Check the final review,
// including all pairs after incremental repairs. Legacy records lack a count.
export function passedReview(reviews?: VisualReview[], history?: number) {
  const last = reviews?.at(-1)
  if (!last || !Array.isArray(last.redraw) || last.redraw.length || !Array.isArray(last.checks)) return false
  if (last.local !== undefined && (!Array.isArray(last.local?.hits) || last.local.hits.length)) return false
  const count = history ?? (last.checks.length - 3) / 3
  if (count < 0 || count % 3 !== 0 || last.checks.length !== 3 + 3 * count) return false
  const retired = last.replacement
  if (
    retired !== undefined &&
    (!retired ||
      !['A', 'B', 'C'].some((k) => retired.pair === k + '/H' + (count + 1)) ||
      retired.similarLayout !== false ||
      retired.similarStyle !== false ||
      typeof retired.evidence !== 'string' ||
      retired.evidence.trim().length < 4)
  )
    return false
  const pairs = new Set(['A/B', 'A/C', 'B/C'])
  for (let i = 1; i <= count; i++) for (const key of ['A', 'B', 'C']) pairs.add(key + '/H' + i)
  return (
    last.checks.every(
      (c) =>
        c &&
        c.similarStyle === false &&
        c.similarLayout === false &&
        typeof c.evidence === 'string' &&
        c.evidence.trim().length >= 4 &&
        pairs.delete(c.pair),
    ) && !pairs.size
  )
}

export function acceptedRound(r: Round) {
  return (
    r.complete &&
    r.cards.length === 3 &&
    (r.screens === undefined ||
      (Array.isArray(r.screens) &&
        r.screens.length > 0 &&
        r.cards.every((card) => {
          const last = r.screens!.findLast((s) => s?.key === card.variantKey)
          return (
            last?.revise === false &&
            !last.fix &&
            typeof last.evidence === 'string' &&
            last.evidence.trim().length >= 6
          )
        }))) &&
    ((r.visualMode !== 'compare' && r.layoutGroup === undefined && !r.reviewState) ||
      (r.reviewState === 'done' && passedReview(r.reviews, r.comparedScreens)))
  )
}

export type Rule = { id: string; label: string; enabled: boolean }
export type Job = {
  id: string
  type: string
  status: 'queued' | 'running' | 'waiting' | 'done' | 'error' | 'cancelled'
  priority?: 'foreground' | 'prefetch'
  roundId?: string
  targetKey?: Variant['variantKey']
  redrawConflict?: { label: string; ref: string }
  redrawnCard?: {
    card: Variant
    visual?: Visual
    direction?: Direction & { key: string; display: string }
  }
  errorCode?: string
  steps: string[]
}
// History numbers are relative to a review image. Look up the actual gallery
// position, which can differ after revisions, discarded batches or prefetch.
export function redrawProblem(job: Pick<Job, 'steps' | 'redrawConflict'>, variants: { ref?: string }[]) {
  const text = job.steps.at(-1) || '重画未完成，已保留原方案。'
  const source = job.redrawConflict
  if (!source?.ref) return text
  const slot = variants.findIndex((v) => v.ref === source.ref)
  if (slot < 0) return text
  const name = '第 ' + (Math.floor(slot / 3) + 1) + ' 轮 ' + 'ABC'[slot % 3] + ' 版'
  return text.replace('历史方案 ' + source.label, name)
}
export type Project = {
  id: string
  name: string
  createdAt: string
  rules: Rule[]
  messages: {
    from: 'me' | 'agent'
    text: string
    target?: string
    suggestions?: string[]
  }[]
  refs: { id: string; file: string; target: string; summary: string }[]
  rounds: Round[]
  brand?: boolean
  visualSource?: string
  selected: string
  job?: Job
  queued?: number
}
export const initialRules: Rule[] = [
  { id: 'no-emoji', label: '禁止 Emoji', enabled: true },
  { id: 'unique-entry', label: '唯一入口', enabled: true },
  { id: 'zero-orphan-actions', label: '零孤立按钮', enabled: true },
]
// A malformed navigation graph is never an optional project preference.
export function projectRules(flags?: readonly boolean[], prior: Rule[] = initialRules): Rule[] {
  return [
    ...initialRules.map((r, i) => ({
      ...r,
      enabled: r.id !== 'no-emoji' || (flags?.[i] ?? prior.find((p) => p.id === r.id)?.enabled ?? true),
    })),
    ...prior.filter((r) => !initialRules.some((initial) => initial.id === r.id)),
  ]
}
export function findCard(p: Project, id: string) {
  const [round, key] = id.split(':')
  return p.rounds.find((r) => r.id === round)?.cards.find((c) => c.variantKey === key)
}
export function branch(p: Project, id: string) {
  const path: Variant[] = []
  while (id) {
    const r = p.rounds.find((r) => id.startsWith(r.id + ':')),
      v = findCard(p, id)
    if (!r || !v || path.length > p.rounds.length) break
    path.unshift(v)
    id = r.parent
  }
  return path
}
export const busy = (p: Project) => ['queued', 'running'].includes(p.job?.status || '')
