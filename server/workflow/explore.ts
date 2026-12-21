import { directionCollision, labelKey, repeatedLayout } from './directions'
import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { type Project, type Round, findCard, branch } from '../../shared/project'
import type { Direction, Variant, Visual } from '../../shared/contracts'
import { persist } from '../graph/store'
import { check, validate } from '../config/loader'
import { activeVisual, boardVisual, visualOf } from '../../shared/visual'
import { painted, paintTask, usesPalette, distinct, directionTask, describeVisual } from './visual'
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
    // Only accepted batches enter the exclusion history.
    const excludedRecipes = p.rounds.filter((r) => r.complete).flatMap((r) => r.cards.map((c) => c.recipe))
    if (node) excludedRecipes.push(node.recipe)
    const excluded = excludedRecipes.map(signature)
    const previous = p.rounds
      .filter((r) => r.visualMode === 'compare' && r.complete)
      .flatMap((r) => Object.values(r.visuals ?? {}))
    const data = { ...context(p, nodeId), path, node, prompt, sources, excludedRecipes, visual: inherited }
    const outline = (values: Variant[]) => values.map(({ htmlFragment, ...summary }) => summary)
    const priorDirections = compare
      ? p.rounds
          .filter((r) => r.complete && r.visualMode === 'compare')
          .flatMap((r) =>
            Object.values(r.directions ?? {}).map(({ layout, style, brief }) => ({ layout, style, brief })),
          )
      : []
    const planning = {
      ...data,
      compare,
      excludedVisuals: compare ? previous : undefined,
      excludedDirections: compare ? priorDirections : undefined,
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
    type Proposal = Plan & { visual: Visual; direction?: Direction }
    async function plan(feedback = ''): Promise<Proposal[]> {
      const task =
        '只规划三套新方案。' +
        (node ? '替换指定页面。' : path.length ? '为路径最后一页的核心操作规划下一层。' : '设计首屏。') +
        (sources.length ? '按指令融合来源页面。' : '') +
        '每套骨架必须不同，排除历史配方。' +
        (feedback ? '上次校验未通过，' + feedback + '。请按需求独立重新构思，避免同义改名。' : '')
      let plans: Proposal[]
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
          task + directionTask(compare) + describeVisual,
          planning,
          nodeId,
          true,
        )
        const brand = result.recipes.find((r) => r.variantKey === 'A')?.visual ?? result.recipes[0].visual
        plans = result.recipes.map((r) => ({ ...r, visual: compare ? r.visual : brand }))
      }
      const sig = plans.map((r) => signature(r.recipe))
      const redundant =
        new Set(plans.map((r) => r.variantKey)).size < 3 ||
        (['layoutSkeleton', 'infoDimension', 'interactionModel'] as const).some(
          (field) => new Set(plans.map((r) => labelKey(r.recipe[field]))).size < 3,
        ) ||
        sig.some((s) => excluded.includes(s)) ||
        (compare &&
          plans.some((r) =>
            excludedRecipes.some(
              (prev) => labelKey(prev.layoutSkeleton) === labelKey(r.recipe.layoutSkeleton),
            ),
          ))
      let reason = redundant ? '页面骨架、信息组织或操作方式重复' : ''
      if (compare && !reason) {
        const field = directionCollision(
          plans.map((r) => r.direction!),
          priorDirections,
        )
        if (field) reason = '方向描述 ' + field + ' 重复或无效'
        else if (
          !distinct(
            plans.map((r) => r.visual),
            previous,
          )
        )
          reason = '视觉名称、主色、图形或用色与材质过于接近'
      }
      if (reason) {
        if (!feedback) return plan(reason)
        throw Error(reason + '，请换一换')
      }
      return plans
    }
    const plans = await plan()
    if (compare)
      round.directions = Object.fromEntries(
        plans.map(({ variantKey, recipe, direction, visual }) => [
          variantKey,
          { ...direction!, key: recipe.layoutSkeleton, display: visual.display },
        ]),
      )
    round.visuals = Object.fromEntries(plans.map((r) => [r.variantKey, r.visual]))
    step('绘制三版页面与操作控件')
    const results = await Promise.allSettled(
      plans.map(async ({ visual, direction, ...plan }) => {
        let issue = ''
        for (let attempt = 0; attempt < 2; attempt++) {
          const v = await call(
            agent,
            'variant',
            '只渲染指定 plan 的完整页面。HTML 使用内联样式，按钮使用 data-action，禁止遗漏动作。' +
              paintTask +
              (compare
                ? '按自己提出的 direction 落实版面、视觉和操作细节，忠实表现具体业务对象。不要省略核心操作或额外引入无关功能。所有按钮留出完整的点击区域。'
                : '复用指定视觉，避免重复首屏构图。') +
              issue,
            {
              ...data,
              excludedRecipes: undefined,
              visual,
              plan,
              direction: compare ? direction : undefined,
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
