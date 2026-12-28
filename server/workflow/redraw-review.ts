import { createHash } from 'node:crypto'
import type { Variant } from '../../shared/contracts'
import { acceptedRound, type Round, type VisualReview } from '../../shared/project'
import { frameDoc } from '../../shared/render'
import { clean } from '../graph/sanitize'
import { avoidanceLimit } from './review'

type Key = Variant['variantKey']
type Pair = VisualReview['checks'][number]
type Inputs = NonNullable<Round['reviewInputs']>

// The judge sees A/B/C/H, while the designer sees D1…D9 in drawing
// order. A hidden older page or an anonymous workspace hit has no D label.
export function avoidanceFeedback(
  hits: Pair[],
  key: Key,
  earlier: number,
  others: Variant[],
  retired?: string,
) {
  const labels = [
    ...Array.from({ length: earlier }, (_, index) => 'H' + (index + 1)),
    ...others.map((card) => card.variantKey),
    'OLD',
  ].slice(-avoidanceLimit)
  return hits.map((hit) => {
    const other = hit.pair === retired ? 'OLD' : hit.pair.split('/').find((label) => label !== key)
    const index = other ? labels.indexOf(other) : -1
    return index < 0 ? hit : { ...hit, avoidLabel: 'D' + (index + 1) }
  })
}

// A/H1 on one sheet can describe H5/C on a later sheet. Tie a result to
// the two rendered documents and their slots, never to a sheet index alone.
export function reviewInputs(current: Round, history: Round[]) {
  const inputs: Inputs = {}
  let n = 0
  for (const r of [current, ...history]) {
    for (const card of r.cards) {
      const label = r === current ? card.variantKey : 'H' + ++n
      inputs[label] = createHash('sha256')
        .update(
          JSON.stringify([
            r.id,
            card.variantKey,
            r.visualMode,
            r.layoutGroup,
            frameDoc(clean(card.htmlFragment)),
          ]),
        )
        .digest('hex')
    }
  }
  return inputs
}

export function verifiedNeighbours(current: Round, history: Round[], target: Key) {
  const slots = new Map(Object.entries(reviewInputs(current, history)).map(([label, hash]) => [hash, label]))
  const checks = new Map<string, Pair>()
  const reused: Record<string, string> = {}
  for (const r of [current, ...history]) {
    const last = r.reviews?.at(-1)
    if (
      !last ||
      !r.reviewInputs ||
      !acceptedRound(r) ||
      r.reviewState !== 'done' ||
      current.visualMode !== r.visualMode ||
      current.layoutGroup !== r.layoutGroup
    )
      continue
    for (const check of last.checks) {
      const [left, right] = check.pair.split('/').map((k) => slots.get(r.reviewInputs![k]))
      if (!left || !right || left === target || right === target || left === right) continue
      if (left.startsWith('H') && right.startsWith('H')) continue
      const flip = left.startsWith('H') || (!right.startsWith('H') && left > right)
      const pair = flip ? right + '/' + left : left + '/' + right
      if (checks.has(pair)) continue
      const source = last.reused?.[check.pair] ?? check.pair
      if (typeof source !== 'string' || !/^(?:[ABC]|H[1-9]\d*)\/(?:[ABC]|H[1-9]\d*)$/.test(source)) continue
      // Keep the original wording. Show its original labels alongside the
      // new position so a reversed comparison is never attributed backwards.
      reused[pair] = flip ? source.split('/').reverse().join('/') : source
      checks.set(pair, { ...check, pair })
    }
  }
  return { checks: [...checks.values()], reused }
}

export function conflictSource(hit: Pair, history: Round[]) {
  const label = hit.pair.split('/')[1]
  if (!/^H[1-9]\d*$/.test(label)) return
  let offset = Number(label.slice(1)) - 1
  for (const r of history) {
    const card = r.cards[offset]
    if (card) return { label, ref: r.id + ':' + card.variantKey }
    offset -= r.cards.length
  }
}

export function redrawFailure(hit: Pair, target: Key, retired?: string) {
  const names = hit.pair.split('/').map((id) => {
    if (id === 'OLD' || (hit.pair === retired && id.startsWith('H'))) return '原 ' + target + ' 版'
    if (id === 'LOCAL') return '本机已有方案'
    if (id.startsWith('H')) return '历史方案 ' + id
    return id + ' 版'
  })
  const reason = [hit.similarLayout && '布局', hit.similarStyle && '风格'].filter(Boolean).join('和')
  return (
    names.join('与') +
    '的' +
    reason +
    '相似。已保留原方案。' +
    (hit.pair.split('/').includes(target)
      ? '可重画 ' + target + ' 版。'
      : '请先重画 ' + hit.pair[0] + ' 版。')
  )
}
