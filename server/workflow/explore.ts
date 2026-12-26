import type { Browser } from 'playwright'
import { chromePath, launchRenderer } from '../harness/renderer'
import { destinations, isReturn } from '../../shared/destinations'
import { directionCollision, labelKey, repeatedLayout } from './directions'
import { reviewScreens } from './review'
import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Project, type Round, type VisualReview, findCard, branch } from '../../shared/project'
import type { Direction, Variant, Visual } from '../../shared/contracts'
import { dir, persist } from '../graph/store'
import { check, validate } from '../config/loader'
import { activeVisual, visualOf } from '../../shared/visual'
import {
  painted,
  paintTask,
  usesPalette,
  distinct,
  directionTask,
  describeVisual,
  redesignTask,
} from './visual'
import { clearBackgroundReview, context, job, registerBackgroundReview, runner } from './engine'

export type ReferenceImage = { ext: 'png' | 'jpg' | 'webp'; data: Buffer }

function materializeRefs(refs?: ReferenceImage[]) {
  if (!refs?.length) return { files: [] as string[], cleanup: () => {} }
  const folder = mkdtempSync(join(tmpdir(), 'protoflow-chatref-'))
  const files = refs.map((item, idx) => {
    const dest = join(folder, 'chat-' + idx + '.' + item.ext)
    writeFileSync(dest, item.data)
    return dest
  })
  return {
    files,
    cleanup: () => rmSync(folder, { recursive: true, force: true }),
  }
}

function mergedImages(p: Project, extraFiles: string[]) {
  if (!extraFiles.length) return undefined
  return [...p.refs.map((r) => dir(p.id) + '/references/' + r.file), ...extraFiles].slice(-3)
}

function createBrowserPool() {
  let promise: Promise<Browser | undefined> | undefined
  return {
    get() {
      if (!chromePath) return Promise.resolve(undefined)
      promise ??= launchRenderer().catch(() => undefined)
      return promise
    },
    async close() {
      const b = await promise
      await b?.close().catch(() => {})
    },
  }
}

function scheduleAsyncReview(
  p: Project,
  round: Round,
  earlier: Variant[],
  opts?: { previous?: VisualReview['checks']; changed?: Set<Variant['variantKey']> },
) {
  const controller = registerBackgroundReview(p.id, round.id)
  const snapshot = structuredClone(round.cards)
  const signatures = new Map(snapshot.map((c) => [c.variantKey, c.htmlFragment]))
  setImmediate(async () => {
    const pool = createBrowserPool()
    try {
      const browser = await pool.get()
      if (controller.signal.aborted) return
      const call = runner(p, () => {}, controller.signal)
      const review = await reviewScreens(snapshot, earlier, call, {
        previous: opts?.previous,
        changed: opts?.changed,
        browser,
      })
      if (controller.signal.aborted) return
      const stale = round.cards.some((c) => signatures.get(c.variantKey) !== c.htmlFragment)
      if (stale) return
      round.reviews = [review]
      round.reviewState = 'done'
      persist(p)
    } catch {
      if (!controller.signal.aborted) {
        round.reviewState = 'failed'
        persist(p)
      }
    } finally {
      clearBackgroundReview(p.id, round.id, controller)
      await pool.close()
    }
  })
}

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
    prompt?: string
    userRequest?: string
    referenceImages?: ReferenceImage[]
    requireBranches?: boolean
    requiredPages?: string[]
    visualFrom?: string
    fresh?: boolean
    asyncReview?: boolean
    prefetch?: boolean
  } = {},
) {
  const { parent = p.selected, prompt = '', visualFrom, fresh, asyncReview = false, prefetch = false } = opts
  const userRequest = (opts.userRequest || '').trim()
  const referenceImages = opts.referenceImages ?? []
  check(!prefetch || (!userRequest && !referenceImages.length), '后台预备不接受对话和附图')
  const required = opts.requiredPages ?? []
  check(
    Array.isArray(required) &&
      required.length <= 30 &&
      required.every((n) => typeof n === 'string' && n.trim() && n.length <= 100),
    '目标页面列表无效',
  )
  check(
    !parent || (findCard(p, parent) && p.rounds.some((r) => r.complete && parent.startsWith(r.id + ':'))),
    '上级方案不存在或未完成',
  )
  check(!fresh || (!parent && !visualFrom), '仅首屏可以重新探索视觉')
  if (visualFrom)
    check(
      typeof visualFrom === 'string' &&
        !parent &&
        p.rounds.some((r) => r.complete && !r.nodeId && !r.parent && visualFrom.startsWith(r.id + ':')) &&
        findCard(p, visualFrom) &&
        visualOf(p, visualFrom),
      '无效的视觉来源',
    )
  const inherited = parent
    ? visualOf(p, parent)
    : fresh
      ? undefined
      : visualFrom
        ? visualOf(p, visualFrom)
        : activeVisual(p)
  const compare = !!fresh || (!parent && !inherited && !p.brand)
  const agent = 'architect-diverger'
  const kind = prefetch ? '预备下一轮' : compare ? '视觉探索' : '布局探索'
  const path = branch(p, parent)
  const roundId = randomUUID()
  return job(
    p,
    kind,
    async (call, step, signal) => {
      const pool = createBrowserPool()
      const refFiles = materializeRefs(referenceImages)
      const chatImages = prefetch ? [] : mergedImages(p, refFiles.files)
      const refTask = refFiles.files.length ? '请参考附带的参考图片理解用户期望的构图与视觉元素。' : ''
      const planReqTask = userRequest
        ? '用户对本页提出了明确要求（最高优先级），三套方案都必须严格落实要求中的核心视觉元素、交互状态与控件，不得忽略或替换为无关结构；同时三套方案需在辅助信息排布、操作细节和视觉重心上各具差异，保持三个不同的 layoutSkeleton、infoDimension 和 interactionModel。用户要求：' +
          userRequest +
          '。'
        : ''
      const drawReqTask = userRequest
        ? '必须严格落实用户最新明确要求：' + userRequest + '，不可遗漏其中的核心组件、状态文案或交互操作。'
        : ''
      try {
        // Only accepted batches enter the exclusion history.
        const excludedRecipes = p.rounds
          .filter((r) => r.complete)
          .flatMap((r) => r.cards.map((c) => c.recipe))
        const excluded = excludedRecipes.map(signature)
        const history = p.rounds.filter((r) => r.visualMode === 'compare' && r.complete)
        const previous = history.flatMap((r) => Object.values(r.visuals ?? {}))
        const data = {
          ...context(p),
          ...(prefetch && { references: [], updates: [] }),
          path,
          prompt,
          userRequest: userRequest || undefined,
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
        }
        const round: Round = {
          id: roundId,
          parent,
          kind,
          nodeId: '',
          depth: path.length + 1,
          version: 0,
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
                oldRecipes.some(
                  (prev) => labelKey(prev.layoutSkeleton) === labelKey(r.recipe.layoutSkeleton),
                ),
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
            (path.length
              ? '按 prompt 指定的上级入口规划下一层，不要改选其他操作。'
              : '按 prompt 指定的页面设计。') +
            planReqTask +
            refTask +
            '每套骨架必须不同，排除历史配方。designRationale 用简明中文写出主角、第一步动作和布局依据，聚焦这一页的职责。' +
            (feedback ? '上次校验未通过，' + feedback + '。请按需求独立重新构思，避免同义改名。' : '')
          let plans: Proposal[]
          if (inherited) {
            const result = await call(
              agent,
              'recipes',
              task + '三套均沿用 visual，交互与布局各自独立。',
              planning,
              '',
              chatImages ?? false,
            )
            plans = result.recipes.map((r) => ({ ...r, visual: inherited }))
          } else {
            const result = await call(
              agent,
              'visual-recipes',
              task + directionTask(compare) + describeVisual,
              planning,
              '',
              chatImages ?? true,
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
        persist(p)
        const discardedScreens: Round[] = []
        async function draw(initial: Proposal, feedback?: VisualReview['checks']) {
          const key = initial.variantKey
          let issue = ''
          for (let attempt = 0; attempt < 2; attempt++) {
            if (signal.aborted) throw Object.assign(Error('已取消生成'), { name: 'AbortError' })
            let proposal = initial
            let variant: Variant
            if (feedback) {
              const result = await call(
                agent,
                'visual-replacement',
                redesignTask(key, issue) + drawReqTask + refTask,
                { ...planning, current: plans, discarded, feedback, key },
                '',
                chatImages ?? true,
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
                  drawReqTask +
                  refTask +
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
                '',
                chatImages ?? true,
              )
              variant = { ...v, ...plan }
            }
            const { visual, direction } = proposal
            const card = { ...variant, htmlFragment: painted(variant.htmlFragment, visual) }
            const defects = { blocking: false, problems: [] as string[] }
            const browser = await pool.get()
            const [geometry] = await anchors([card], (report) => Object.assign(defects, report), {
              browser,
              autoPolish: true,
            })
            signal.throwIfAborted()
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
              if (defects.blocking && !attempt)
                issue = note + '。保持原方案与主任务，调整分组、间距和对比度，勿整体缩小页面。'
              else if (defects.blocking) issue = note
              else step('方案 ' + key + ' · ' + note + '，建议放大复核')
            }
            if (issue) {
              check(attempt === 0, '方案 ' + key + ' 仍不符合要求。' + issue)
              step('正在优化方案 ' + key + ' 的版面与细节…')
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
            persist(p)
            return
          }
        }
        async function finish(tasks: Promise<void>[]) {
          for (const result of await Promise.allSettled(tasks))
            if (result.status === 'rejected') throw result.reason
        }
        step('绘制三版页面与操作控件')
        if (prefetch) {
          for (const item of plans) {
            if (signal.aborted) throw Object.assign(Error('已取消生成'), { name: 'AbortError' })
            await draw(item)
          }
        } else {
          await finish(plans.map((plan) => draw(plan)))
        }
        signal.throwIfAborted()
        if (compare) {
          const earlier = history.flatMap((r) => r.cards)
          if (asyncReview) {
            validate('three-variants', {
              stepId: round.id,
              excludedRecipesApplied: excluded,
              variants: round.cards,
            })
            round.reviewState = 'pending'
            round.complete = true
            persist(p)
            step('三版已就绪，后台看图复核中')
            scheduleAsyncReview(p, round, earlier)
            return 'waiting'
          }
          round.reviews = []
          let prevChecks: VisualReview['checks'] | undefined
          let changedKeys: Set<Variant['variantKey']> | undefined
          for (let pass = 0; ; pass++) {
            step('正在看图比对本轮三版' + (earlier.length ? '与历史 ' + earlier.length + ' 版' : ''))
            const browser = await pool.get()
            const review = await reviewScreens(round.cards, earlier, call, {
              previous: prevChecks,
              changed: changedKeys,
              browser,
            })
            signal.throwIfAborted()
            round.reviews.push(review)
            const { redraw, checks } = review
            if (!redraw.length) {
              round.reviewState = 'done'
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
            prevChecks = checks
            changedKeys = new Set(redraw)
          }
        }
        validate('three-variants', {
          stepId: round.id,
          excludedRecipesApplied: excluded,
          variants: round.cards,
        })
        round.complete = true
        return 'waiting'
      } finally {
        refFiles.cleanup()
        await pool.close()
      }
    },
    { priority: prefetch ? 'prefetch' : 'foreground', roundId },
  )
}

export function redrawCard(
  p: Project,
  opts: {
    roundId: string
    variantKey: Variant['variantKey']
    prompt?: string
    userRequest?: string
    referenceImages?: ReferenceImage[]
    requireBranches?: boolean
    requiredPages?: string[]
    visualFrom?: string
    detached?: boolean
  },
) {
  const { roundId, variantKey: key, prompt = '', visualFrom, detached = false } = opts
  const userRequest = (opts.userRequest || '').trim()
  const referenceImages = opts.referenceImages ?? []
  const required = opts.requiredPages ?? []
  check(
    Array.isArray(required) &&
      required.length <= 30 &&
      required.every((n) => typeof n === 'string' && n.trim() && n.length <= 100),
    '目标页面列表无效',
  )
  const round = p.rounds.find((r) => r.id === roundId && r.complete)
  check(round, '目标轮次不存在或未完成')
  const oldCard = round.cards.find((c) => c.variantKey === key)
  check(oldCard, '目标方案不存在')
  const others = round.cards.filter((c) => c.variantKey !== key)
  const compareMode = round.visualMode === 'compare' && !visualFrom
  const lockedVisual = !compareMode
    ? (visualFrom ? visualOf(p, visualFrom) : round.visuals?.[key]) || activeVisual(p)
    : undefined
  const path = branch(p, round.parent)
  const agent = 'architect-diverger'
  return job(
    p,
    '单卡重画',
    async (call, step, signal) => {
      const pool = createBrowserPool()
      const refFiles = materializeRefs(referenceImages)
      const chatImages = mergedImages(p, refFiles.files)
      const refTask = refFiles.files.length ? '请参考附带的参考图片理解用户期望的构图与视觉元素。' : ''
      const drawReqTask = userRequest
        ? '。必须严格落实用户最新明确要求：' + userRequest + '，不可遗漏其中的核心组件、状态文案或交互操作。'
        : ''
      try {
        const excludedRecipes = p.rounds
          .filter((r) => r.complete)
          .flatMap((r) => r.cards.map((c) => c.recipe))
        const excluded = excludedRecipes.map(signature)
        const history = p.rounds.filter((r) => r.visualMode === 'compare' && r.complete && r.id !== round.id)
        const siblings = others.map((c) => c.recipe)
        const data = {
          ...context(p),
          path,
          prompt,
          userRequest: userRequest || undefined,
          excludedRecipes,
          visual: lockedVisual,
          requiredPages: required.length ? required : undefined,
        }
        const siblingVisuals = others.map((c) => round.visuals?.[c.variantKey]).filter(Boolean) as Visual[]
        const siblingDirections = others
          .map((c) => round.directions?.[c.variantKey])
          .filter(Boolean)
          .map((d) => ({ layout: d!.layout, style: d!.style, brief: d!.brief }))
        const priorDirections = compareMode
          ? [
              ...history.flatMap((r) =>
                Object.values(r.directions ?? {}).map(({ layout, style, brief }) => ({
                  layout,
                  style,
                  brief,
                })),
              ),
              ...siblingDirections,
            ]
          : []
        const priorVisuals = compareMode
          ? [...history.flatMap((r) => Object.values(r.visuals ?? {})), ...siblingVisuals]
          : []
        const discarded: unknown[] = [
          {
            variantKey: key,
            title: oldCard.title,
            recipe: oldCard.recipe,
            designRationale: oldCard.designRationale,
            visual: round.visuals?.[key],
            direction: round.directions?.[key],
          },
        ]
        const feedback =
          round.reviews
            ?.at(-1)
            ?.checks.filter((c) => (c.similarStyle || c.similarLayout) && c.pair.split('/').includes(key)) ??
          []
        let issue = ''
        step('正在单独重新设计方案 ' + key)
        for (let attempt = 0; attempt < 2; attempt++) {
          if (signal.aborted) throw Object.assign(Error('已取消生成'), { name: 'AbortError' })
          let card: Variant
          let nextVisual: Visual
          let nextDirection: Direction | undefined
          if (compareMode) {
            const result = await call(
              agent,
              'visual-replacement',
              redesignTask(key, issue) + (prompt ? '。用户补充要求：' + prompt : '') + drawReqTask + refTask,
              {
                ...data,
                compare: true,
                excludedVisuals: priorVisuals,
                excludedDirections: priorDirections,
                path: path.map(({ htmlFragment, ...summary }) => summary),
                current: others.map(({ htmlFragment, ...summary }) => summary),
                discarded,
                feedback: feedback.length
                  ? feedback
                  : [
                      {
                        pair: key + '/OLD',
                        similarLayout: true,
                        similarStyle: true,
                        evidence: '用户主动请求更换该版',
                      },
                    ],
                key,
              },
              '',
              chatImages ?? true,
            )
            nextVisual = result.visual
            nextDirection = result.direction
            card = { ...result.variant, variantKey: key }
          } else {
            const v = await call(
              agent,
              'variant',
              '只重新设计并渲染一个完整新方案，variantKey 必须为 ' +
                key +
                '。必须沿用 visual 视觉规范，构图骨架与本轮其他两版及历史配方明显不同，填写全新的 title、recipe 与 designRationale。HTML 使用内联样式，按钮使用 data-action，禁止遗漏动作。' +
                paintTask +
                (prompt ? '。用户补充要求：' + prompt : '') +
                drawReqTask +
                refTask +
                issue,
              {
                ...data,
                visual: lockedVisual,
                avoidRecipes: [...siblings, oldCard.recipe],
                current: others.map(({ htmlFragment, ...summary }) => summary),
                key,
              },
              '',
              chatImages ?? true,
            )
            nextVisual = lockedVisual!
            card = { ...v, variantKey: key }
          }
          card = { ...card, htmlFragment: painted(card.htmlFragment, nextVisual) }
          const defects = { blocking: false, problems: [] as string[] }
          const browser = await pool.get()
          const [geometry] = await anchors([card], (report) => Object.assign(defects, report), {
            browser,
            autoPolish: true,
          })
          signal.throwIfAborted()
          const compareRounds: Round[] = [
            ...history,
            {
              ...round,
              cards: others,
              geometry: Object.fromEntries(
                others
                  .map((c) => [c.variantKey, round.geometry?.[c.variantKey]])
                  .filter(([, g]) => Boolean(g)),
              ),
            },
          ]
          const dupRecipe =
            excluded.includes(signature(card.recipe)) && signature(card.recipe) !== signature(oldCard.recipe)
          const repeated = compareMode && repeatedLayout(compareRounds, card.htmlFragment, geometry)
          const visualConflict =
            compareMode &&
            (directionCollision([nextDirection!], priorDirections) ||
              !distinct(
                [nextVisual, ...siblingVisuals.slice(0, 2)].slice(0, 3).length === 3
                  ? [nextVisual, ...siblingVisuals.slice(0, 2)]
                  : [
                      nextVisual,
                      {
                        ...nextVisual,
                        name: '占位甲',
                        motif: '占位甲',
                        treatment: '占位甲',
                        primary: '#111111',
                        canvas: '#FAFAFA',
                      },
                      {
                        ...nextVisual,
                        name: '占位乙',
                        motif: '占位乙',
                        treatment: '占位乙',
                        primary: '#EEEEEE',
                        canvas: '#111111',
                      },
                    ],
                history.flatMap((r) => Object.values(r.visuals ?? {})),
              ))
          issue =
            others.some((c) => c.htmlFragment === card.htmlFragment) ||
            card.htmlFragment === oldCard.htmlFragment
              ? '新画面与已有方案完全重复，请重新构思。'
              : dupRecipe
                ? '方案配方与已有方案重复，请改用新的骨架和信息组织。'
                : repeated
                  ? '排版和已有画面过于相似，请重构主要区域、阅读顺序和按钮位置。'
                  : visualConflict
                    ? '视觉方向或配色与现有方案过于接近，请更换主色与构图语言。'
                    : !usesPalette(card.htmlFragment, nextVisual)
                      ? '请落实指定的背景 var(--canvas) 与主按钮 var(--primary)。'
                      : ''
          if (opts.requireBranches || opts.requiredPages !== undefined)
            issue = entryIssue(card, required, !!opts.requireBranches) || issue
          if (!issue && defects.problems.length) {
            const note = '实测发现' + defects.problems.join('，')
            if (defects.blocking && !attempt)
              issue = note + '。保持主任务，调整分组、间距和对比度，勿整体缩小页面。'
            else if (defects.blocking) issue = note
            else step('方案 ' + key + ' · ' + note + '，建议放大复核')
          }
          if (issue) {
            check(attempt === 0, '方案 ' + key + ' 重画仍不符合要求。' + issue)
            step('正在进一步优化方案 ' + key + ' 的排版与配色…')
            continue
          }
          const dirInfo = nextDirection
            ? { ...nextDirection, key: card.recipe.layoutSkeleton, display: nextVisual.display }
            : undefined
          if (detached) {
            if (p.job) p.job.redrawnCard = { card, visual: nextVisual, direction: dirInfo }
            step('方案 ' + key + ' 已重画')
            return 'waiting'
          }
          const prevChecks = round.reviews?.at(-1)?.checks
          const idx = round.cards.findIndex((c) => c.variantKey === key)
          round.cards[idx] = card
          round.visuals = { ...round.visuals, [key]: nextVisual }
          if (dirInfo) round.directions = { ...round.directions, [key]: dirInfo }
          if (geometry && compareMode) round.geometry = { ...round.geometry, [key]: geometry }
          if (round.reviews?.length) {
            const last = round.reviews.at(-1)!
            last.redraw = last.redraw.filter((k) => k !== key)
            last.checks = last.checks.map((c) =>
              c.pair.split('/').includes(key)
                ? { ...c, similarLayout: false, similarStyle: false, evidence: '已重画待复核' }
                : c,
            )
          }
          if (compareMode) {
            round.reviewState = 'pending'
            persist(p)
            step('方案 ' + key + ' 已重画，后台增量复核中')
            scheduleAsyncReview(
              p,
              round,
              history.flatMap((r) => r.cards),
              prevChecks ? { previous: prevChecks, changed: new Set([key]) } : undefined,
            )
          } else {
            persist(p)
            step('方案 ' + key + ' 已重画')
          }
          return 'waiting'
        }
        throw Error('单卡重画未完成')
      } finally {
        refFiles.cleanup()
        await pool.close()
      }
    },
    { priority: 'foreground', roundId: round.id, targetKey: key },
  )
}
