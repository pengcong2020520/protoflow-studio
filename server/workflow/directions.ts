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

// The original plan can differ from the rendered result. Give the designer
// compact, measured positions of earlier screens in this project. No HTML,
// text, style labels, or geometry from other workspaces enters this hint.
export function occupiedAreas(rounds: Round[]) {
  return rounds
    .flatMap((r) =>
      r.cards.flatMap((c) => {
        const boxes = r.geometry?.[c.variantKey]
        if (!boxes?.length) return []
        const largest = boxes
          .filter(([kind, , , w, h]) => kind === 0 && h >= 115 && h <= 575 && w >= 96)
          .sort((a, b) => b[3] * b[4] - a[3] * a[4])
        const panels: FrameLayout = []
        for (const rect of largest) {
          if (!panels.some((prev) => rect.slice(1).every((v, i) => Math.abs(prev[i + 1] - v) < 24)))
            panels.push(rect)
          if (panels.length === 2) break
        }
        const area = (rect: number[]) => rect.slice(1, 5).map(Math.round)
        return [
          {
            regions: panels.map(area),
            controls: boxes
              .filter(([k]) => k === 2)
              .slice(0, 10)
              .map(area),
          },
        ]
      }),
    )
    .slice(-9)
}

export const occupiedGuide =
  'occupied 是本项目已画出的主区域和各按钮的实测 [左,上,宽,高] 像素，按 375×706 还原成黑白草图避让。重新安排大区域与主要操作的相对关系，避免沿用这些草图。'

function structure(html: string) {
  return html
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '<svg>')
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
