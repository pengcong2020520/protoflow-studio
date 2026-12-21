import { availableDirections, repeatedLayout } from './directions'
import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { type Project, type Round, findCard, branch } from '../../shared/project'
import type { Variant, Visual } from '../../shared/contracts'
import { persist } from '../graph/store'
import { check, validate } from '../config/loader'
import { activeVisual, boardVisual, visualOf } from '../../shared/visual'
import { painted, paintTask, usesPalette, readable, distinct, directionTask, describeVisual } from './visual'
import { context, job } from './engine'
export const signature = (r: Variant['recipe']) =>
  [r.layoutSkeleton, r.infoDimension, r.interactionModel]
    .map((s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    .join('+')
export function explore(
  p: Project,
  opts: {
    parent?: string
    fusion?: string[]
    prompt?: string
    nodeId?: string
    repair?: boolean
    visualFrom?: string
    fresh?: boolean
  } = {},
) {
  const { parent = p.selected, fusion = [], prompt = '', nodeId = '', repair, visualFrom, fresh } = opts
  const node = p.graph?.nodes.find((n) => n.id === nodeId)
  check(!nodeId || (node && !p.graph?.lanes.find((l) => l.id === node.laneId)?.locked), '页面不存在或已锁定')
  check(!parent || findCard(p, parent), '上级方案不存在')
  const sources = fusion.map((id) => findCard(p, id))
  if (fusion.length)
    check(
      p.rounds.some(
        (r) =>
          r.complete && !r.nodeId && r.parent === parent && fusion.every((id) => id.startsWith(r.id + ':')),
      ),
      '请在同一轮中选择融合来源',
    )
  check(
    !fusion.length ||
      (sources.every(Boolean) && new Set(fusion).size === fusion.length && [2, 3].includes(fusion.length)),
    '请选择 2–3 个不同方案',
  )
  check(!fresh || (!node && !parent && !fusion.length && !visualFrom), '仅首屏可以重新探索视觉')
  if (visualFrom)
    check(
      typeof visualFrom === 'string' &&
        !node &&
        !parent &&
        (!fusion.length || fusion.includes(visualFrom)) &&
        p.rounds.some((r) => r.complete && !r.nodeId && !r.parent && visualFrom.startsWith(r.id + ':')) &&
        findCard(p, visualFrom) &&
        visualOf(p, visualFrom),
      '无效的视觉来源',
    )
  const inherited = node
    ? boardVisual(p)
    : parent
      ? visualOf(p, parent)
      : fresh
        ? undefined
        : visualFrom
          ? visualOf(p, visualFrom)
          : activeVisual(p)
  const compare = !!fresh || (!node && !parent && !inherited && !p.brand && !fusion.length)
  const agent = repair ? 'quality-linter' : node ? 'ripple-coordinator' : 'architect-diverger'
  const kind = node ? '单页重塑' : fusion.length ? '融合方案' : compare ? '视觉探索' : '布局探索'
  const path = branch(p, parent)
  return job(p, kind, async (call, step) => {
    // Failed partial batches must not consume the only remaining group on retry.
    const excludedRecipes = p.rounds.filter((r) => r.complete).flatMap((r) => r.cards.map((c) => c.recipe))
    if (node) excludedRecipes.push(node.recipe)
    const excluded = excludedRecipes.map(signature)
    const previous = p.rounds
      .filter((r) => r.visualMode === 'compare' && r.complete)
      .flatMap((r) => Object.values(r.visuals ?? {}))
    const data = { ...context(p, nodeId), path, node, prompt, sources, excludedRecipes, visual: inherited }
    const outline = (values: Variant[]) => values.map(({ htmlFragment, ...summary }) => summary)
    const groups = compare ? availableDirections(p.rounds) : []
    const planning = {
      ...data,
      compare,
      excludedVisuals: compare
        ? previous.map(({ name, motif, canvas, primary }) => ({ name, motif, canvas, primary }))
        : undefined,
      path: outline(path),
      sources: outline(sources.filter((c): c is Variant => !!c)),
    }
    const round: Round = {
      id: randomUUID(),
      parent,
      kind,
      nodeId,
      depth: path.length + 1,
      version: p.graph?.version || 0,
      cards: [],
      geometry: compare ? {} : undefined,
      visualMode: compare ? 'compare' : 'shared',
      visuals: {},
      complete: false,
    }
    p.rounds.push(round)
    step(compare ? '为同一需求设计三种独立视觉方向' : '在统一视觉下探索三种布局与操作方式')
    type Plan = ReturnType<typeof validate<'recipes'>>['recipes'][number]
    async function plan(retry = false): Promise<(Plan & { visual: Visual })[]> {
      const task =
        '只规划三套新方案。' +
        (node ? '替换指定页面。' : path.length ? '为路径最后一页的核心操作规划下一层。' : '设计首屏。') +
        (sources.length ? '按指令融合来源页面。' : '') +
        '每套骨架必须不同，排除历史配方。' +
        (retry ? '请重新构思，避免重复上轮布局和风格名。' : '')
      const choices = retry ? groups.slice(0, 1) : groups
      let plans: (Plan & { visual: Visual })[]
      if (inherited) {
        const result = await call(
          agent,
          'recipes',
          task + '三套均沿用 visual，交互与布局各自独立。',
          planning,
          nodeId,
          false,
        )
        plans = result.recipes.map((r) => ({ ...r, visual: inherited }))
      } else {
        const result = await call(
          agent,
          'visual-recipes',
          task +
            directionTask(compare, previous) +
            describeVisual +
            (choices.length
              ? ' 从 directionGroups 中按需求选择最适合业务的一整组 A/B/C，不要跨组混用。每个方向都要遵循对应的构图和艺术方向。recipe.layoutSkeleton 必须原样填写该方向的 key，visual.display 按该方向的 display 字段。内容、图形、材料与配色应贴合具体业务。'
              : '') +
            (retry && choices.length
              ? '请逐项核对 A/B/C 各自指定的 key 与 display，严格原样返回。'
              : retry && compare && !choices.length
                ? '三者 display 分别为 serif、mono、sans，三套 primary 必须不同，至少一个浅底与一个深底。'
                : ''),
          { ...planning, directionGroups: choices.length ? choices : undefined },
          nodeId,
          !compare,
        )
        const brand = result.recipes.find((r) => r.variantKey === 'A')?.visual ?? result.recipes[0].visual
        plans = result.recipes.map((r) => ({ ...r, visual: readable(compare ? r.visual : brand) }))
      }
      const sig = plans.map((r) => signature(r.recipe))
      const redundant =
        [0, 1, 2].some((i) => new Set(sig.map((s) => s.split('+')[i])).size < 3) ||
        sig.some(
          (s) =>
            excluded.includes(s) ||
            (compare && excluded.some((prev) => prev.split('+')[0] === s.split('+')[0])),
        ) ||
        new Set(plans.map((r) => r.variantKey)).size < 3
      round.directions = choices.find((group) =>
        plans.every(
          (r) =>
            r.recipe.layoutSkeleton === group[r.variantKey]?.key &&
            r.visual.display === group[r.variantKey]?.display,
        ),
      )
      const mismatched = choices.length > 0 && !round.directions
      if (
        mismatched ||
        redundant ||
        (compare &&
          !distinct(
            plans.map((r) => r.visual),
            previous,
          ))
      ) {
        if (!retry) return plan(true)
        throw Error(redundant ? '布局与之前的方案重复，请换一换' : '视觉差异不足，请换一换或沿用已有风格')
      }
      return plans
    }
    const plans = await plan()
    round.visuals = Object.fromEntries(plans.map((r) => [r.variantKey, r.visual]))
    step('绘制三版页面与操作控件')
    const results = await Promise.allSettled(
      plans.map(async ({ visual, ...plan }) => {
        let issue = ''
        for (let attempt = 0; attempt < 2; attempt++) {
          const v = await call(
            agent,
            'variant',
            '只渲染指定 plan 的完整页面。HTML 使用内联样式，按钮使用 data-action，禁止遗漏动作。' +
              paintTask +
              (compare
                ? '如有 direction，严格按其空间构图和视觉语言实现。禁止退化为千篇一律的卡片清单。用简短文案保持留白。叠放的内容也要留出完整的按钮点击区域。'
                : '复用指定视觉，避免重复首屏构图。') +
              issue,
            {
              ...data,
              excludedRecipes: undefined,
              visual,
              plan,
              direction: round.directions?.[plan.variantKey],
            },
            nodeId,
          )
          const card = { ...v, ...plan, htmlFragment: painted(v.htmlFragment, visual) }
          const hasPalette = usesPalette(card.htmlFragment, visual)
          const [geometry] = await anchors([card])
          const repeated =
            compare &&
            repeatedLayout(
              p.rounds.filter((r) => r === round || r.complete),
              card.htmlFragment,
              geometry,
            )
          if (repeated || !hasPalette) {
            issue = repeated
              ? '排版和已有画面过于相似，请重构主要区域、阅读顺序和按钮位置。'
              : '请落实指定的背景 var(--canvas) 与主按钮 var(--primary)。'
            check(attempt === 0, '方案 ' + plan.variantKey + ' 仍不符合要求。' + issue)
            step('重新绘制 ' + plan.variantKey + ' · ' + issue)
            continue
          }
          check(!round.cards.some((c) => c.htmlFragment === card.htmlFragment), '卡片布局完全重复，请重试')
          if (geometry && compare) round.geometry![card.variantKey] = geometry
          round.cards.push(card)
          round.cards.sort((a, b) => a.variantKey.localeCompare(b.variantKey))
          step('方案 ' + card.variantKey + ' 已就绪 · ' + round.cards.length + '/3')
          persist(p, 'variant.ready', { jobId: p.job!.id, round: round.id, key: card.variantKey })
          break
        }
      }),
    )
    for (const r of results) if (r.status === 'rejected') throw r.reason
    validate('three-variants', { stepId: round.id, excludedRecipesApplied: excluded, variants: round.cards })
    round.complete = true
    return 'waiting'
  })
}
