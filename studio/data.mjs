// Bundle only the repository's built-in habit example.
import { validate } from '../server/config/loader'
import { clean } from '../server/graph/sanitize'
import { samplePages } from './habit'
import { demo } from '../shared/example'

export function samples() {
  const fragments = {}
  const collection = { habit: pack('habit', habitDemo(), fragments) }
  for (const { id, round } of samplePages()) collection[id] = pack(id, [round], fragments)
  return { collection, fragments }
}

// The older offline sample had just one CTA. Give it two real destinations.
function habitDemo() {
  const rounds = structuredClone(demo.rounds)
  for (const card of rounds[0].cards) {
    const v = rounds[0].visuals?.[card.variantKey]
    if (!v) throw Error('示例缺少视觉规范')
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
        ref: id === 'habit' ? round.id + ':' + key : undefined,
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
