// Optional, explicitly selected local examples. Never bundle the projects directory.
import { readFileSync, existsSync } from 'node:fs'
import { validate } from '../server/config/loader'
import { clean } from '../server/graph/sanitize'
import { demo } from '../shared/example'

const read = (file) => JSON.parse(readFileSync(file, 'utf-8'))
export function samples(manifest) {
  const sources = existsSync(manifest) ? read(manifest) : {}
  const collection = {},
    fragments = {}
  for (const [id, file] of Object.entries(sources.pages || {})) {
    if (!existsSync(file)) continue
    const rounds = read(file)
      .rounds.slice(id.endsWith('-locked') ? 1 : 0)
      .filter((r) => r.complete && r.cards.length === 3 && r.visuals)
    // Include only explicitly selected extra rounds from the local review sandbox.
    for (const extra of sources.rounds?.[id] || []) {
      if (!existsSync(extra.file)) continue
      const r = read(extra.file).rounds.find((r) => r.id === extra.id)
      if (r?.complete && r.cards.length === 3 && r.visuals && !rounds.some((p) => p.id === r.id))
        rounds.push(r)
    }
    if (!rounds.length) continue
    collection[id] = pack(id, rounds, fragments)
  }
  collection.habit ??= pack('habit', habitDemo(), fragments)
  const board = sources.panorama && validate('panorama-graph', read(sources.panorama).graph)
  if (board)
    for (const n of board.nodes) {
      fragments[n.id] = clean(n.htmlFragment)
      n.htmlFragment = ''
    }
  return { collection, fragments, board }
}
// The older offline sample had just one CTA. Give it two real destinations
// without changing the historical sample used by the production smoke test.
function habitDemo() {
  const rounds = structuredClone(demo.rounds)
  for (const card of rounds[0].cards) {
    const v = rounds[0].visuals[card.variantKey]
    card.actions = ['习惯详情', '每周报告'].map((label, index) => ({
      actionId: index ? 'week' : 'record',
      label,
      kind: 'navigate',
      suggestedTargetTitle: label,
      stateDesc: '',
    }))
    const buttons = card.actions
      .map(
        ({ actionId, label }, index) =>
          '<button data-action="' +
          actionId +
          '" style="flex:1;min-height:51px;border-radius:12px;border:1px solid ' +
          v.primary +
          ';background:' +
          (index ? v.surface : v.primary) +
          ';color:' +
          (index ? v.ink : v.onPrimary) +
          ';font-weight:600">' +
          label +
          '</button>',
      )
      .join('')
    card.htmlFragment = card.htmlFragment.replace(
      /<button data-action="go"[\s\S]*?<\/button>/,
      '<div style="display:flex;gap:12px;margin-top:auto">' + buttons + '</div>',
    )
  }
  return rounds
}
function pack(id, rounds, fragments) {
  const variants = []
  for (const round of rounds) {
    for (const v of round.cards) {
      const key = v.variantKey,
        index = variants.length,
        ref = id + index
      fragments[ref] = clean(validate('variant', v).htmlFragment)
      variants.push({
        id: ref,
        index,
        recipe: v.recipe,
        ref: round.id + ':' + key,
        title: v.title,
        key,
        v: round.visuals[key],
        styleSummary: round.directions?.[key]?.style,
        layout: round.directions?.[key]?.layout || v.designRationale.split(/[。；]/)[0],
        why: v.designRationale,
        actions: v.actions,
      })
    }
  }
  return { variants, reviews: rounds.map((r) => r.reviews) }
}
