import type { Direction, Output, Variant, Visual } from './contracts'
// Rendered element kind, left, top, width, height in mobile pixels.
export type FrameLayout = number[][]
export type VisualReview = {
  checks: Output<'visual-review'>['checks']
  redraw: Variant['variantKey'][]
}
export type Round = {
  id: string
  parent: string
  depth: number
  kind: string
  nodeId: string
  version: number
  visualMode?: 'compare' | 'shared'
  geometry?: Partial<Record<Variant['variantKey'], FrameLayout>>
  directions?: Partial<Record<Variant['variantKey'], Direction & { key: string; display: string }>>
  reviews?: VisualReview[]
  reviewState?: 'pending' | 'done' | 'failed'
  visuals?: Partial<Record<Variant['variantKey'], Visual>>
  cards: Variant[]
  complete: boolean
}
export type Rule = { id: string; label: string; enabled: boolean }
export type Job = {
  id: string
  type: string
  status: 'queued' | 'running' | 'waiting' | 'done' | 'error' | 'cancelled'
  priority?: 'foreground' | 'prefetch'
  roundId?: string
  targetKey?: Variant['variantKey']
  redrawnCard?: {
    card: Variant
    visual?: Visual
    direction?: Direction & { key: string; display: string }
  }
  steps: string[]
}
export type Project = {
  id: string
  name: string
  createdAt: string
  rules: Rule[]
  messages: { from: 'me' | 'agent'; text: string; target?: string; suggestions?: string[] }[]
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
