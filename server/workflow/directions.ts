import type { Round, FrameLayout } from '../../shared/project'

import type { Direction } from '../../shared/contracts'

export function labelKey(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/\d+$/, '')
}

// These fields come from the model. Compare them independently of recipe names and colors.
export function directionCollision(batch: Direction[], history: Direction[]) {
  for (const field of ['layout', 'style', 'brief'] as const) {
    const seen = new Set(history.map((d) => labelKey(d[field])))
    for (const d of batch) {
      const key = labelKey(d[field])
      if (!key || seen.has(key)) return field
      seen.add(key)
    }
  }
}

// One-to-one matching of nearby text, controls and large containers.
// Tiny shifts or changing a short caption should not count as a new layout.
export function layoutSimilarity(a: FrameLayout, b: FrameLayout) {
  const remaining = [...b]
  let matches = 0
  for (const [role, x, y, w, h] of a) {
    const i = remaining.findIndex(
      ([type, left, top, width, height]) =>
        role === type &&
        Math.abs(x - left) <= 14 &&
        Math.abs(y - top) <= 22 &&
        Math.abs(w - width) <= (role === 1 ? 52 : 24) &&
        Math.abs(h - height) <= 22,
    )
    if (i >= 0) {
      matches++
      remaining.splice(i, 1)
    }
  }
  return (2 * matches) / Math.max(1, a.length + b.length)
}
function structure(html: string) {
  return html
    .match(/<\w+\b[^>]*>/g)
    ?.map((tag) => {
      const name = tag.match(/^<\w+/)?.[0]
      const layout = tag.match(/\b(?:display|flex-direction|position|grid-template-columns)\s*:[^;"]+/g)
      return name + ':' + (layout?.sort().join() || '')
    })
    .join('/')
}
export function repeatedLayout(rounds: Round[], html: string, layout?: FrameLayout) {
  const skeleton = structure(html)
  return rounds.some(
    (round) =>
      (round.visualMode === 'compare' || round.visualMode === 'sample') &&
      round.cards.some((card) => {
        const previous = round.geometry?.[card.variantKey]
        if (layout?.length && previous?.length)
          return Math.max(layoutSimilarity(layout, previous), layoutSimilarity(previous, layout)) >= 0.75
        return structure(card.htmlFragment) === skeleton
      }),
  )
}
