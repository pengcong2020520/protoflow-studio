import { destinations, isReturn } from '../../shared/destinations'
import { directionCollision, labelKey, repeatedLayout } from './directions'
import { reviewScreens } from './review'
import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { type Project, type Round, type VisualReview, findCard, branch } from '../../shared/project'
import type { Direction, Variant, Visual } from '../../shared/contracts'
import { persist } from '../graph/store'
import { check, validate } from '../config/loader'
import { activeVisual, boardVisual, visualOf } from '../../shared/visual'
import {
  painted,
  paintTask,
  usesPalette,
  distinct,
  directionTask,
  describeVisual,
  redesignTask,
} from './visual'
import { context, job } from './engine'

// Inspect raw actions before destinations() collapses equal titles. A list
// must use one detail entry for its selected row, not many competing routes.
export function entryIssue(
  card: Pick<Variant, 'htmlFragment' | 'actions'>,
  required: string[],
  first: boolean,
) {
  const buttons = [...card.htmlFragment.matchAll(/<button\b[^>]*\bdata-action=["']([^"']+)["']/gi)].map(
    (b) => b[1],
  )
  const routes = card.actions.filter((a) => a.kind !== 'inline-state' && !isReturn(a))
  const seen = new Set<string>()
  for (const a of routes) {
    const name = a.suggestedTargetTitle.trim() || a.label.trim()
    if (seen.has(name))
      return (
        '「' + name + '」只能有一个跳转入口。列表项用 inline-state 切换选中项，另设一个公共按钮进入详情。'
      )
    seen.add(name)
    if (
      buttons.filter((id) => id === a.actionId).length !== 1 ||
      card.actions.filter((b) => b.actionId === a.actionId).length !== 1
    )
      return '请为「' + name + '」绑定唯一且可见的 button data-action。'
  }
  const missing = required.filter((name) => !routes.some((a) => a.suggestedTargetTitle.trim() === name))
  if (missing.length)
    return (
      '保留通往「' +
      missing.join('」「') +
      '」的独立按钮，使用 navigate，suggestedTargetTitle 须逐字匹配 requiredPages。'
    )
  if (first && destinations(card).length < 2)
    return '请补齐至少两个不同的下级页面入口，每个都有独立的 button data-action、navigate 动作与 suggestedTargetTitle。'
  return ''
}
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
    requireBranches?: boolean
    requiredPages?: string[]
    visualFrom?: string
    fresh?: boolean
  } = {},
) {
  const { parent = p.selected, fusion = [], prompt = '', nodeId = '', repair, visualFrom, fresh } = opts
  const required = opts.requiredPages ?? []
  check(
    Array.isArray(required) &&
      required.length <= 30 &&
      required.every((n) => typeof n === 'string' && n.trim() && n.length <= 100),
    '目标页面列表无效',
  )
  const node = p.graph?.nodes.find((n) => n.id === nodeId)
  check(!nodeId || (node && !p.graph?.lanes.find((l) => l.id === node.laneId)?.locked), '页面不存在或已锁定')
  check(
    !parent || (findCard(p, parent) && p.rounds.some((r) => r.complete && parent.startsWith(r.id + ':'))),
    '上级方案不存在或未完成',
  )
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
    const history = p.rounds.filter((r) => r.visualMode === 'compare' && r.complete)
    const previous = history.flatMap((r) => Object.values(r.visuals ?? {}))
    const data = {
      ...context(p, nodeId),
      path,
      node,
      prompt,
      sources,
      excludedRecipes,
      visual: inherited,
      requiredPages: required.length ? required : undefined,
    }
    const outline = (values: Variant[]) => values.map(({ htmlFragment, ...summary }) => summary)
    const priorDirections = compare
      ? history.flatMap((r) =>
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
    const discarded: Proposal[] = []
    function conflict(plans: Proposal[]) {
      // Other replacements may still be in flight. Do not compare their old slots to themselves.
      const retired = discarded.filter((d) => !plans.includes(d))
      const oldRecipes = [...excludedRecipes, ...retired.map((d) => d.recipe)]
      const sig = plans.map((r) => signature(r.recipe))
      const redundant =
        new Set(plans.map((r) => r.variantKey)).size < 3 ||
        (['layoutSkeleton', 'infoDimension', 'interactionModel'] as const).some(
          (field) => new Set(plans.map((r) => labelKey(r.recipe[field]))).size < 3,
        ) ||
        sig.some((s) => excluded.includes(s)) ||
        (compare &&
          plans.some((r) =>
            oldRecipes.some((prev) => labelKey(prev.layoutSkeleton) === labelKey(r.recipe.layoutSkeleton)),
          ))
      let reason = redundant ? '页面骨架、信息组织或操作方式重复' : ''
      if (compare && !reason) {
        const field = directionCollision(
          plans.map((r) => r.direction!),
          [...priorDirections, ...retired.map((d) => d.direction!)],
        )
        if (field) reason = '方向描述 ' + field + ' 重复或无效'
        else if (
          !distinct(
            plans.map((r) => r.visual),
            [...previous, ...retired.map((d) => d.visual)],
          )
        )
          reason = '视觉名称、主色、图形或用色与材质过于接近'
      }
      return reason
    }
    async function plan(feedback = ''): Promise<Proposal[]> {
      const task =
        '只规划三套新方案。' +
        (node
          ? '替换指定页面。'
          : path.length
            ? '按 prompt 指定的上级入口规划下一层，不要改选其他操作。'
            : '按 prompt 指定的页面设计。') +
        (sources.length ? '按指令融合来源页面。' : '') +
        '每套骨架必须不同，排除历史配方。designRationale 用简明中文写出主角、第一步动作和布局依据，聚焦这一页的职责。' +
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
      const reason = conflict(plans)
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
    const discardedScreens: Round[] = []
    async function draw(initial: Proposal, feedback?: VisualReview['checks']) {
      const key = initial.variantKey
      let issue = ''
      for (let attempt = 0; attempt < 2; attempt++) {
        let proposal = initial
        let variant: Variant
        if (feedback) {
          const result = await call(
            agent,
            'visual-replacement',
            redesignTask(key, issue),
            { ...planning, current: plans, discarded, feedback, key },
            nodeId,
          )
          const { htmlFragment, actions, ...updated } = result.variant
          proposal = { ...updated, direction: result.direction, visual: result.visual }
          variant = result.variant
        } else {
          const { visual, direction, ...plan } = proposal
          const v = await call(
            agent,
            'variant',
            '只渲染指定 plan 的完整页面。HTML 使用内联样式，按钮使用 data-action，禁止遗漏动作。' +
              paintTask +
              (compare
                ? '按自己提出的 direction 落实版面、视觉和操作细节，忠实表现具体业务对象。不要省略核心操作或额外引入无关功能。所有按钮留出完整的点击区域。'
                : '复用指定视觉，避免重复首屏构图。') +
              issue,
            { ...data, excludedRecipes: undefined, visual, plan, direction: compare ? direction : undefined },
            nodeId,
          )
          variant = { ...v, ...plan }
        }
        const { visual, direction } = proposal
        const card = { ...variant, htmlFragment: painted(variant.htmlFragment, visual) }
        const defects = { blocking: false, problems: [] as string[] }
        const [geometry] = await anchors([card], (report) => Object.assign(defects, report))
        // All comparisons and the insertion are synchronous after measuring parallel candidates.
        const reason =
          feedback &&
          (proposal.variantKey !== key
            ? '请保持指定的方案编号'
            : conflict(plans.map((r) => (r.variantKey === key ? proposal : r))))
        const repeated =
          compare && repeatedLayout([...history, ...discardedScreens, round], card.htmlFragment, geometry)
        issue = reason
          ? reason + '，请重新构思。'
          : repeated
            ? '排版和已有画面过于相似，请重构主要区域、阅读顺序和按钮位置。'
            : !usesPalette(card.htmlFragment, visual)
              ? '请落实指定的背景 var(--canvas) 与主按钮 var(--primary)。'
              : ''
        if (opts.requireBranches || opts.requiredPages !== undefined)
          issue = entryIssue(card, required, !!opts.requireBranches) || issue
        if (!issue && defects.problems.length) {
          const note = '实测发现' + defects.problems.join('，')
          if (!attempt) issue = note + '。保持原方案与主任务，调整分组、间距和对比度，勿整体缩小页面。'
          else if (defects.blocking) issue = note
          else step('方案 ' + key + ' · ' + note + '，建议放大复核')
        }
        if (issue) {
          check(attempt === 0, '方案 ' + key + ' 仍不符合要求。' + issue)
          step('重新绘制 ' + key + ' · ' + issue)
          continue
        }
        check(!round.cards.some((c) => c.htmlFragment === card.htmlFragment), '卡片布局完全重复，请重试')
        if (feedback) {
          plans[plans.findIndex((p) => p.variantKey === key)] = proposal
          round.directions![key] = {
            ...direction!,
            key: proposal.recipe.layoutSkeleton,
            display: visual.display,
          }
          round.visuals![key] = visual
        }
        if (geometry && compare) round.geometry![key] = geometry
        round.cards.push(card)
        round.cards.sort((a, b) => a.variantKey.localeCompare(b.variantKey))
        step('方案 ' + key + ' 已绘制 · ' + round.cards.length + '/3')
        persist(p, 'variant.ready', { jobId: p.job!.id, round: round.id, key })
        return
      }
    }
    async function finish(tasks: Promise<void>[]) {
      for (const result of await Promise.allSettled(tasks))
        if (result.status === 'rejected') throw result.reason
    }
    step('绘制三版页面与操作控件')
    await finish(plans.map((plan) => draw(plan)))
    if (compare) {
      const earlier = history.flatMap((r) => r.cards)
      round.reviews = []
      for (let pass = 0; ; pass++) {
        step('正在看图比对本轮三版' + (earlier.length ? '与历史 ' + earlier.length + ' 版' : ''))
        const review = await reviewScreens(round.cards, earlier, call)
        round.reviews.push(review)
        const { redraw, checks } = review
        if (!redraw.length) {
          step('看图比对完成 · 共 ' + checks.length + ' 对')
          break
        }
        const targets = plans.filter((plan) => redraw.includes(plan.variantKey))
        discarded.push(...targets)
        discardedScreens.push({
          ...round,
          cards: round.cards.filter((c) => redraw.includes(c.variantKey)),
          geometry: { ...round.geometry },
        })
        round.cards = round.cards.filter((c) => !redraw.includes(c.variantKey))
        for (const key of redraw) {
          delete round.directions![key]
          delete round.visuals![key]
          delete round.geometry![key]
        }
        check(pass < 3, '看图复查仍有相似方案 ' + redraw.join('、') + '，本轮未通过，请换一换')
        step('看图发现相似，重新设计 ' + redraw.join('、'))
        await finish(
          targets.map((plan) =>
            draw(
              plan,
              checks.filter(
                (c) => (c.similarStyle || c.similarLayout) && c.pair.split('/').includes(plan.variantKey),
              ),
            ),
          ),
        )
      }
    }
    validate('three-variants', { stepId: round.id, excludedRecipesApplied: excluded, variants: round.cards })
    round.complete = true
    return 'waiting'
  })
}
