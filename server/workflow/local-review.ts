import type { Variant } from '../../shared/contracts'
import type { FrameLayout, Round, VisualReview } from '../../shared/project'
import { composition, palette, sharedComposition, sharedStyle } from './composition'
import { layoutSimilarity } from './directions'
import { redrawKeys } from './review'

type Key = Variant['variantKey']

// Project boundaries stop here. The matching inputs contain neither markup
// nor user text, descriptors, case names, action labels or project ids.
function sample(r: Round, key: Key) {
  const raw = r.geometry?.[key]
  const boxes: FrameLayout = Array.isArray(raw)
    ? raw.slice(0, 200).filter((b) => Array.isArray(b) && b.length === 5 && b.every(Number.isFinite))
    : []
  const v = r.visuals?.[key]
  const colors =
    v &&
    [v.canvas, v.surface, v.ink, v.primary, v.accent].every(
      (c) => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c),
    )
      ? palette(v, boxes)
      : undefined
  return { boxes, layout: composition(boxes), colors }
}

function samples(rounds: Round[]) {
  return rounds.flatMap((r) => r.cards.map((card) => sample(r, card.variantKey)))
}

// Rerun after the image review, including after a partial replacement. Never
// merge local verdicts into model evidence or reuse local hits across changes.
export function withLocalReview(
  review: VisualReview,
  current: Round,
  history: Round[],
  workspace: Round[],
  replacing?: { key: Key; original: Round },
): VisualReview {
  const fresh = current.cards.map(({ variantKey: key }) => ({ key, ...sample(current, key) }))
  const past = samples(history)
  const shared = current.visualMode === 'shared'
  const peers = shared ? [] : samples(workspace)
  const hits: VisualReview['checks'] = []
  function compare(a: (typeof fresh)[number], b: ReturnType<typeof sample>, label: string) {
    const layout =
      (!shared && sharedComposition(a.layout, b.layout)) ||
      (Math.max(layoutSimilarity(a.boxes, b.boxes), layoutSimilarity(b.boxes, a.boxes)) >= 0.75
        ? '实测主要区域、文字和操作位置高度重合'
        : '')
    const style = !shared && a.colors && b.colors && sharedStyle(a.colors, b.colors)
    if (!layout && !style) return
    hits.push({
      pair: a.key + '/' + label,
      similarLayout: !!layout,
      similarStyle: !!style,
      evidence: [layout, style].filter(Boolean).join('，'),
    })
  }
  for (const [i, card] of fresh.entries()) {
    for (const other of fresh.slice(i + 1)) compare(card, other, other.key)
    past.forEach((s, n) => compare(card, s, 'H' + (n + 1)))
    // A manual redraw may only change the requested slot. Never invalidate
    // its accepted neighbours because another project has since been created.
    if (replacing && replacing.key !== card.key) continue
    if (replacing) compare(card, sample(replacing.original, card.key), 'OLD')
    peers.forEach((s, n) => compare(card, s, 'W' + (n + 1)))
  }
  return {
    ...review,
    local: { workspaceScreens: peers.length, hits },
    redraw: redrawKeys([...review.checks, ...(review.replacement ? [review.replacement] : []), ...hits]),
  }
}

export function conflicts(review: VisualReview) {
  const model = review.checks.filter((c) => c.similarLayout || c.similarStyle)
  const old = review.replacement
  if (old && (old.similarLayout || old.similarStyle)) model.push(old)
  // For cross-project matches send a generic reason only. Suppress even the
  // number, order and identity of other projects' matching screens.
  const unique = new Map<string, VisualReview['checks'][number]>()
  for (const hit of review.local?.hits ?? []) {
    const pair = hit.pair.replace(/\/W\d+$/, '/LOCAL')
    unique.set(pair + ':' + hit.evidence, { ...hit, pair })
  }
  return [...model, ...unique.values()]
}

// A workspace peer is never visible to the model. Local matching can
// confirm a conflict but cannot clear the other axis. Keep the model's
// narrower repair instruction only for pairs it could actually compare.
export function redesignScope(hits: VisualReview['checks'] = []) {
  if (hits.some((h) => h.pair.endsWith('/LOCAL'))) return 'both'
  const layout = hits.some((h) => h.similarLayout)
  const style = hits.some((h) => h.similarStyle)
  return layout === style ? 'both' : layout ? 'layout' : 'style'
}

// A second replacement can solve the latest conflict by reintroducing an
// earlier one. Keep the visible reasons for this slot, without stale pair
// labels (the other slot may itself have been replaced since that review).
export function previousConflicts(reviews: VisualReview[], key: Key) {
  const reasons = new Set<string>()
  for (const review of reviews) {
    if (!review.redraw.includes(key)) continue
    for (const hit of conflicts(review)) {
      if (hit.pair.split('/').includes(key)) reasons.add(hit.evidence)
    }
  }
  return reasons.size ? [...reasons].slice(-8) : undefined
}
