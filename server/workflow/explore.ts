import { PublicFailure } from '../errors'
import { bindingIssue } from '../../shared/bindings'
import type { Browser } from 'playwright'
import { chromePath, launchRenderer, missingRenderer } from '../harness/renderer'
import { destinations, isReturn } from '../../shared/destinations'
import { directionCollision, labelKey, repeatedLayout, occupiedAreas, occupiedGuide } from './directions'
import { avoidanceSheet, avoidGuide, reviewScreens } from './review'
import { reviewCraft } from './craft'
import { conflicts, previousConflicts, withLocalReview } from './local-review'
import {
  avoidanceFeedback,
  conflictSource,
  redrawFailure,
  reviewInputs,
  verifiedNeighbours,
} from './redraw-review'
import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  acceptedRound,
  type Project,
  type Round,
  type VisualReview,
  findCard,
  branch,
  projectRules,
} from '../../shared/project'
import type { Direction, Variant, Visual } from '../../shared/contracts'
import { clean } from '../graph/sanitize'
import { persist, visualPeers } from '../graph/store'
import { check, validate } from '../config/loader'
import { activeVisual, visualOf } from '../../shared/visual'
import {
  painted,
  paintTask,
  usesPalette,
  distinct,
  sameLook,
  directionTask,
  describeVisual,
  redesignTask,
} from './visual'
import { context, job } from './engine'

export type ReferenceImage = { ext: 'png' | 'jpg' | 'webp'; data: Buffer }

function artworkIssue(raw: string, rendered: string) {
  if ((raw.match(/<svg\b/gi)?.length ?? 0) > (rendered.match(/<svg\b/gi)?.length ?? 0))
    return '静态图形未能完整保留，请用带 viewBox 的 svg 重绘，使用绝对坐标和十六进制颜色，去掉不支持的标签、滤镜与外部引用。'
  return ''
}

function alteredActions(original: Variant, next: Variant) {
  return (
    original.actions.length !== next.actions.length ||
    original.actions.some(
      (a) =>
        !next.actions.some(
          (b) =>
            b.actionId === a.actionId &&
            b.kind === a.kind &&
            b.suggestedTargetTitle === a.suggestedTargetTitle,
        ),
    )
  )
}

function materializeRefs(refs?: ReferenceImage[]) {
  if (!refs?.length) return { files: [] as string[], cleanup: () => {} }
  const folder = mkdtempSync(join(tmpdir(), 'protoflow-chatref-'))
  try {
    const files = refs.map((item, idx) => {
      const dest = join(folder, 'chat-' + idx + '.' + item.ext)
      writeFileSync(dest, item.data)
      return dest
    })
    return {
      files,
      cleanup: () => rmSync(folder, { recursive: true, force: true }),
    }
  } catch (err) {
    rmSync(folder, { recursive: true, force: true })
    throw err
  }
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

// Inspect raw actions before destinations() collapses equal titles. A list
// must use one detail entry for its selected row, not many competing routes.
export function entryIssue(
  card: Pick<Variant, 'htmlFragment' | 'actions'>,
  required: string[],
  first: boolean,
) {
  const issue = bindingIssue(card)
  if (issue) return issue
  const routes = card.actions.filter((a) => a.kind !== 'inline-state' && !isReturn(a))
  const seen = new Set<string>()
  for (const a of routes) {
    const name = a.suggestedTargetTitle.trim() || a.label.trim()
    if (seen.has(name))
      return (
        '「' + name + '」只能有一个跳转入口。列表项用 inline-state 切换选中项，另设一个公共按钮进入详情。'
      )
    seen.add(name)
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
    peerIds?: string[]
    stepId?: string
    revision?: boolean
    parent?: string
    prompt?: string
    rules?: boolean[]
    userRequest?: string
    referenceImages?: ReferenceImage[]
    requireBranches?: boolean
    requiredPages?: string[]
    visualFrom?: string
    fresh?: boolean
    prefetch?: boolean
  } = {},
) {
  const { parent = p.selected, prompt = '', visualFrom, fresh, prefetch = false } = opts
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
    !parent ||
      (findCard(p, parent) && p.rounds.some((r) => acceptedRound(r) && parent.startsWith(r.id + ':'))),
    '上级方案不存在或未完成',
  )
  check(!fresh || (!parent && !visualFrom), '仅首屏可以重新探索视觉')
  if (visualFrom)
    check(
      typeof visualFrom === 'string' &&
        !parent &&
        p.rounds.some(
          (r) => acceptedRound(r) && !r.nodeId && !r.parent && visualFrom.startsWith(r.id + ':'),
        ) &&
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
  check(
    opts.stepId === undefined || (typeof opts.stepId === 'string' && /^[\w-]{1,120}$/.test(opts.stepId)),
    '页面编号无效',
  )
  const agent = 'architect-diverger'
  check(chromePath, missingRenderer)
  const kind = prefetch ? '预备下一轮' : compare ? '视觉探索' : '布局探索'
  const path = branch(p, parent)
  const roundId = randomUUID()
  // A project may have multiple children under one parent. Compare only
  // alternatives of the same step and chosen source. An explicit edit can
  // legitimately preserve the previous layout, but still needs distinct peers.
  const layoutGroup = compare ? undefined : JSON.stringify([opts.stepId ?? roundId, parent, visualFrom ?? ''])
  return job(
    p,
    kind,
    async (call, step, signal) => {
      p.rules = projectRules(opts.rules, p.rules)
      const pool = createBrowserPool()
      const refFiles = materializeRefs(referenceImages)
      const chatImages = prefetch ? [] : refFiles.files
      const sheets = avoidanceSheet()
      const showAlternatives = !prefetch && !chatImages.length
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
          .filter((r) => acceptedRound(r))
          .flatMap((r) => r.cards.map((c) => c.recipe))
        const excluded = excludedRecipes.map(signature)
        const history = p.rounds.filter(
          (r) =>
            acceptedRound(r) &&
            (compare
              ? r.visualMode === 'compare'
              : !opts.revision && r.visualMode === 'shared' && r.layoutGroup === layoutGroup),
        )
        const previous = history.flatMap((r) => Object.values(r.visuals ?? {}))
        const data = {
          ...context(p),
          ...(prefetch && { updates: [] }),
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
        const occupied = history.length ? occupiedAreas(history) : undefined
        const planning = {
          ...data,
          compare,
          excludedVisuals: compare ? previous : undefined,
          excludedDirections: compare ? priorDirections : undefined,
          occupied,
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
          geometry: {},
          layoutGroup,
          visualMode: compare ? 'compare' : 'shared',
          visuals: {},
          complete: false,
        }
        p.rounds.push(round)
        const earlier = history.flatMap((r) => r.cards)
        const priorSheet =
          showAlternatives && compare && earlier.length ? await sheets.draw(earlier, await pool.get()) : []
        step(compare ? '为同一需求设计三种独立视觉方向' : '在统一视觉下探索三种布局与操作方式')
        type Plan = ReturnType<typeof validate<'recipes'>>['recipes'][number]
        type Proposal = Plan & { visual: Visual; direction?: Direction }
        const discarded: Proposal[] = []
        // A rejected draft is not a user-visible choice. If only one axis
        // failed, the other axis can survive in the same slot. The accepted
        // history and all neighbouring candidates are still compared in full.
        const partial = new Set<Proposal>()
        function conflict(plans: Proposal[]) {
          // Other replacements may still be in flight. Do not compare their old slots to themselves.
          const retired = discarded.filter((d) => !plans.includes(d) && !partial.has(d))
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
            (priorSheet.length
              ? avoidGuide + '整套字形、主辅配色、表面质感和控件造型也要远离图上已有组合。'
              : '') +
            (occupied?.length ? occupiedGuide : '') +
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
              task +
                '三套均沿用 visual，共同保留上级页的用语、数据与必要操作。先为每套明确第一眼看到的对象、相对面积、阅读顺序、主要控件位置和实际操作路径。遮住标题和颜色后仍应能从主体轮廓认出是哪一版，不要三套共用一个分区模板再挪动按钮或装饰。返回是导航，不要抢占主操作的视觉层级。',
              planning,
              chatImages,
            )
            plans = result.recipes.map((r) => ({ ...r, visual: inherited }))
          } else {
            const result = await call(
              agent,
              'visual-recipes',
              task + directionTask(compare) + describeVisual,
              planning,
              priorSheet.length ? priorSheet : chatImages,
            )
            const brand = result.recipes.find((r) => r.variantKey === 'A')?.visual ?? result.recipes[0].visual
            plans = result.recipes.map((r) => ({ ...r, visual: compare ? r.visual : brand }))
          }
          const reason = conflict(plans)
          if (reason) {
            if (!feedback) return plan(reason)
            throw new PublicFailure('CHECK', reason + '，请换一换')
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
        let correctionSheet: string[] = []
        async function draw(
          initial: Proposal,
          feedback?: VisualReview['checks'],
          repair?: { original: Variant; fix: string },
        ) {
          const key = initial.variantKey
          const changingLayout = feedback?.some((c) => c.similarLayout)
          const changingStyle = feedback?.some((c) => c.similarStyle)
          const change = changingLayout === changingStyle ? 'both' : changingLayout ? 'layout' : 'style'
          const original = feedback
            ? discardedScreens.at(-1)!.cards.find((c) => c.variantKey === key)!
            : undefined
          if (compare && feedback && change !== 'both') partial.add(initial)
          let issue = ''
          for (let attempt = 0; attempt < 2; attempt++) {
            if (signal.aborted) throw Object.assign(Error('已取消生成'), { name: 'AbortError' })
            let proposal = initial
            let variant: Variant
            if (feedback && !compare) {
              const v = await call(
                agent,
                'variant',
                (correctionSheet.length ? avoidGuide : '') +
                  '按反馈只重画 ' +
                  key +
                  '。保留 original 的业务数据、控件语义、动作与去向、visual 及图形语言。重组主要区域、阅读顺序、操作位置与尺寸，骨架明显区别于其余候选和原稿。提供符合新画面的 title、recipe 与 designRationale。不得只换文案或颜色。' +
                  occupiedGuide +
                  paintTask +
                  drawReqTask +
                  refTask +
                  issue,
                {
                  ...data,
                  key,
                  visual: initial.visual,
                  original,
                  current: plans,
                  feedback,
                  avoidRecipes: [...plans, ...discarded].map((p) => p.recipe),
                  occupied: occupiedAreas([...history, ...discardedScreens, round]),
                },
                correctionSheet.length ? correctionSheet : chatImages,
              )
              const { htmlFragment, actions, ...plan } = v
              proposal = { ...plan, visual: initial.visual }
              variant = v
            } else if (feedback) {
              const avoid = previousConflicts(round.reviews?.slice(0, -1) ?? [], key)
              const result = await call(
                agent,
                'visual-replacement',
                redesignTask(key, issue, change) +
                  (correctionSheet.length ? avoidGuide + '请按附图核对版面、配色和材质都没有重复。' : '') +
                  (change === 'style' ? '' : occupiedGuide) +
                  (avoid ? 'avoid 是该版此前被否决的画面特征。解决当前相似点时也要避开这些特征。' : '') +
                  drawReqTask +
                  refTask,
                {
                  ...planning,
                  occupied:
                    change === 'style' ? undefined : occupiedAreas([...history, ...discardedScreens, round]),
                  original: change === 'both' ? undefined : { ...original, visual: initial.visual },
                  current: plans,
                  discarded,
                  feedback,
                  avoid,
                  key,
                },
                correctionSheet.length ? correctionSheet : chatImages,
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
                  (occupied?.length ? occupiedGuide : '') +
                  drawReqTask +
                  refTask +
                  (repair
                    ? '这是单页精修。以 repair.original 为底稿，只修复 repair.fix 指出的可见问题。保留原构图思路、视觉系统、数据和全部操作的 actionId、kind、suggestedTargetTitle。'
                    : '') +
                  (compare
                    ? '按自己提出的 direction 落实版面、视觉和操作细节。otherLayouts 仅供避让，主内容区占比、主操作位置与这些构图拉开差距。忠实表现具体业务对象，不要省略核心操作或额外引入无关功能。所有按钮留出完整的点击区域。'
                    : '严格复用已选设计的字阶、控件形状、间距、材质和图形语言。若有 styleSource，提取其中的可复用图形和控件，保留同一对象的造型、颜色、细节与初始状态。按本版 plan 落实主内容的面积、阅读顺序与实际操作路径。otherLayouts 是同一步的其他构图，仅用来避让。不能照抄参考页的大区块结构或无关内容。') +
                  issue,
                {
                  ...data,
                  excludedRecipes: undefined,
                  visual,
                  plan,
                  occupied,
                  repair,
                  styleSource:
                    !compare && visualFrom && !parent
                      ? clean(findCard(p, visualFrom)!.htmlFragment)
                      : undefined,
                  direction: compare ? direction : undefined,
                  otherLayouts: compare
                    ? [
                        ...plans.filter((p) => p.variantKey !== key).map((p) => p.direction!.brief),
                        ...priorDirections.slice(-9).map((d) => d.layout),
                      ]
                    : plans.filter((p) => p.variantKey !== key).map((p) => p.recipe),
                },
                chatImages,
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
            const retiredScreens =
              change === 'style'
                ? discardedScreens.map((r) => ({ ...r, cards: r.cards.filter((c) => c.variantKey !== key) }))
                : discardedScreens
            const repeated =
              compare && repeatedLayout([...history, ...retiredScreens, round], card.htmlFragment, geometry)
            issue = reason
              ? reason + '，请重新构思。'
              : repeated
                ? '排版和已有画面过于相似，请重构主要区域、阅读顺序和按钮位置。'
                : !usesPalette(card.htmlFragment, visual)
                  ? '请落实指定的背景 var(--canvas) 与主按钮 var(--primary)。'
                  : ''
            issue =
              artworkIssue(variant.htmlFragment, card.htmlFragment) ||
              (original && !compare && alteredActions(original, card)
                ? '保持 original 的 actionId、操作类型和去向清单不变。'
                : '') ||
              (repair && repair.original.htmlFragment === card.htmlFragment
                ? '画面与改前相同，请实际落实逐页验收指出的修改。'
                : '') ||
              (repair && alteredActions(repair.original, card)
                ? '保留原操作清单和目标，不得增删或改名。'
                : '') ||
              entryIssue(card, required, !!opts.requireBranches) ||
              issue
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
              if (compare)
                round.directions![key] = {
                  ...direction!,
                  key: proposal.recipe.layoutSkeleton,
                  display: visual.display,
                }
              round.visuals![key] = visual
            }
            if (geometry) round.geometry![key] = geometry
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
        async function inspect(keys: Variant['variantKey'][]) {
          for (let pass = 0; ; pass++) {
            signal.throwIfAborted()
            const candidates = round.cards.filter((c) => keys.includes(c.variantKey))
            const screens = await reviewCraft(candidates, call, await pool.get())
            signal.throwIfAborted()
            round.screens = [...(round.screens || []), ...screens]
            const fixes = screens.filter((s) => s.revise)
            if (!fixes.length) return
            keys = fixes.map((s) => s.key)
            check(pass === 0, '逐页验收仍发现问题，方案 ' + keys.join('、') + ' 未通过。' + fixes[0].evidence)
            round.cards = round.cards.filter((c) => !keys.includes(c.variantKey))
            for (const key of keys) if (round.geometry) delete round.geometry[key]
            step('正在按实图检查结果精修 ' + keys.join('、'))
            persist(p)
            const repair = (s: (typeof fixes)[number]) =>
              draw(
                plans.find((item) => item.variantKey === s.key)!,
                undefined,
                {
                  original: candidates.find((c) => c.variantKey === s.key)!,
                  fix: s.fix,
                },
              )
            if (prefetch) {
              for (const s of fixes) await repair(s)
            } else await finish(fixes.map(repair))
          }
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
        await inspect(plans.map((plan) => plan.variantKey))
        {
          round.reviewState = 'pending'
          round.comparedScreens = earlier.length
          round.reviews = []
          let prevChecks: VisualReview['checks'] | undefined
          let changedKeys: Set<Variant['variantKey']> | undefined
          for (let pass = 0; ; pass++) {
            step('正在看图比对本轮三版' + (earlier.length ? '与历史 ' + earlier.length + ' 版' : ''))
            const browser = await pool.get()
            const observed = await reviewScreens(round.cards, earlier, call, {
              previous: prevChecks,
              changed: changedKeys,
              browser,
              layoutOnly: !compare,
            })
            signal.throwIfAborted()
            const review = withLocalReview(
              observed,
              round,
              history,
              compare ? visualPeers(p, opts.peerIds) : [],
            )
            round.reviews.push(review)
            const { redraw, checks } = review
            if (!redraw.length) {
              round.reviewInputs = reviewInputs(round, history)
              round.reviewState = 'done'
              const peers = review.local?.workspaceScreens ?? 0
              step(
                '看图比对完成 · 共 ' +
                  checks.length +
                  ' 对' +
                  (peers ? '，另与本机 ' + peers + ' 版对照' : ''),
              )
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
              if (round.directions) delete round.directions[key]
              delete round.visuals![key]
              delete round.geometry![key]
            }
            check(pass < 3, '看图复查仍有相似方案 ' + redraw.join('、') + '，本轮未通过，请换一换')
            const issues = conflicts(review)
            // User references win. Do not attach pictures to prefetch jobs
            // or use another project's content for a local-only rejection.
            correctionSheet =
              showAlternatives && issues.some((c) => !c.pair.endsWith('/LOCAL'))
                ? await sheets.draw([...earlier, ...round.cards], browser)
                : []
            step(
              '看图发现相似，重新设计 ' +
                redraw.join('、') +
                (review.local?.hits.length ? ' · ' + review.local.hits[0].evidence : ''),
            )
            await finish(
              targets.map((plan) =>
                draw(
                  plan,
                  issues.filter((c) => c.pair.split('/').includes(plan.variantKey)),
                ),
              ),
            )
            await inspect(redraw)
            prevChecks = checks
            changedKeys = new Set(redraw)
          }
        }
        validate('three-variants', {
          stepId: round.id,
          excludedRecipesApplied: excluded,
          variants: round.cards,
        })
        signal.throwIfAborted()
        round.complete = true
        check(acceptedRound(round), '看图复核未通过，请重试')
        return 'waiting'
      } catch (error) {
        const attempted = p.rounds.find((r) => r.id === roundId)
        if (attempted) {
          attempted.complete = false
          attempted.reviewState = 'failed'
        }
        throw error
      } finally {
        sheets.dispose()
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
    peerIds?: string[]
    roundId: string
    variantKey: Variant['variantKey']
    prompt?: string
    rules?: boolean[]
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
  const round = p.rounds.find((r) => r.id === roundId && acceptedRound(r))
  check(round, '目标轮次不存在或未完成')
  check(chromePath, missingRenderer)
  const oldCard = round.cards.find((c) => c.variantKey === key)
  check(oldCard, '目标方案不存在')
  const others = round.cards.filter((c) => c.variantKey !== key)
  check(!detached || round.visualMode === 'sample', '仅内置示例允许独立派生')
  check(!visualFrom || visualOf(p, visualFrom), '视觉来源未通过复核')
  const compareMode = round.visualMode === 'compare' && !detached
  const lockedVisual = !compareMode
    ? (visualFrom ? visualOf(p, visualFrom) : round.visuals?.[key]) || activeVisual(p)
    : undefined
  const path = branch(p, round.parent)
  const agent = 'architect-diverger'
  return job(
    p,
    '单卡重画',
    async (call, step, signal) => {
      p.rules = projectRules(opts.rules, p.rules)
      const pool = createBrowserPool()
      const refFiles = materializeRefs(referenceImages)
      const sheets = avoidanceSheet()
      const drawReqTask = userRequest
        ? '。必须严格落实用户最新明确要求：' + userRequest + '，不可遗漏其中的核心组件、状态文案或交互操作。'
        : ''
      try {
        const excludedRecipes = p.rounds
          .filter((r) => acceptedRound(r))
          .flatMap((r) => r.cards.map((c) => c.recipe))
        const excluded = excludedRecipes.map(signature)
        const history = p.rounds.filter(
          (r) =>
            acceptedRound(r) &&
            r.id !== round.id &&
            (compareMode
              ? r.visualMode === 'compare'
              : round.layoutGroup !== undefined && r.layoutGroup === round.layoutGroup && !userRequest),
        )
        const siblings = others.map((c) => c.recipe)
        const earlier = history.flatMap((r) => r.cards)
        const compareOriginal = compareMode || !userRequest
        // The designer sees only this project's alternatives. A user attachment
        // is a positive reference and must never be mixed with an avoidance sheet.
        const avoid = !detached && compareOriginal && !refFiles.files.length
        const chatImages = avoid
          ? await sheets.draw([...earlier, ...others, oldCard], await pool.get())
          : refFiles.files
        const refTask = avoid
          ? avoidGuide + (compareMode ? '也要避开相同的视觉风格。' : '保留品牌风格，只改变构图。')
          : refFiles.files.length
            ? '请参考附带的参考图片理解用户期望的构图与视觉元素。'
            : ''
        const prior = verifiedNeighbours(round, history, key)
        const data = {
          ...context(p),
          path,
          prompt,
          userRequest: userRequest || undefined,
          excludedRecipes,
          visual: lockedVisual,
          requiredPages: required.length ? required : undefined,
        }
        // The original is a negative example in free exploration. Keep it
        // last, as on the avoidance sheet, even when replacing an early round.
        const compareRounds = compareMode ? [...history, { ...round, cards: [...others, oldCard] }] : []
        const occupied = occupiedAreas(compareRounds)
        const priorDirections = compareRounds.flatMap((r) =>
          Object.values(r.directions ?? {}).map(({ layout, style, brief }) => ({ layout, style, brief })),
        )
        const priorVisuals = compareRounds.flatMap((r) => Object.values(r.visuals ?? {}))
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
        let feedback: VisualReview['checks'] | undefined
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
              redesignTask(key, issue, 'request') +
                (prompt ? '。用户补充要求：' + prompt : '') +
                drawReqTask +
                refTask +
                (avoid ? '附图最后一张是本次要替换的原稿。' : '') +
                (avoid && feedback ? 'feedback 中的 avoidLabel 指向附图中上次重画仍然撞稿的画面。' : '') +
                (occupied.length ? occupiedGuide : ''),
              {
                ...data,
                compare: true,
                excludedVisuals: priorVisuals,
                excludedDirections: priorDirections,
                occupied,
                path: path.map(({ htmlFragment, ...summary }) => summary),
                current: others.map(({ htmlFragment, ...summary }) => summary),
                discarded,
                feedback,
                key,
              },
              chatImages,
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
              chatImages,
            )
            nextVisual = lockedVisual!
            card = { ...v, variantKey: key }
          }
          const originalHtml = card.htmlFragment
          card = {
            ...card,
            htmlFragment: painted(card.htmlFragment, nextVisual),
          }
          const defects = { blocking: false, problems: [] as string[] }
          const browser = await pool.get()
          const [geometry] = await anchors([card], (report) => Object.assign(defects, report), {
            browser,
            autoPolish: true,
          })
          signal.throwIfAborted()
          const dupRecipe =
            excluded.includes(signature(card.recipe)) &&
            (compareMode || signature(card.recipe) !== signature(oldCard.recipe))
          const repeated = compareMode && repeatedLayout(compareRounds, card.htmlFragment, geometry)
          const visualConflict =
            compareMode &&
            (directionCollision([nextDirection!], priorDirections) ||
              priorVisuals.some((v) => sameLook(v, nextVisual)))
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
          issue =
            artworkIssue(originalHtml, card.htmlFragment) ||
            entryIssue(card, required, !!opts.requireBranches) ||
            issue
          if (!issue && defects.problems.length) {
            const note = '实测发现' + defects.problems.join('，')
            if (defects.blocking && !attempt)
              issue = note + '。保持主任务，调整分组、间距和对比度，勿整体缩小页面。'
            else if (defects.blocking) issue = note
            else step('方案 ' + key + ' · ' + note + '，建议放大复核')
          }
          if (issue) {
            check(attempt === 0, '方案 ' + key + ' 重画仍不符合要求。' + issue)
            if (compareMode)
              discarded.push({
                title: card.title,
                recipe: card.recipe,
                visual: nextVisual,
                direction: nextDirection,
                issue,
              })
            step('正在进一步优化方案 ' + key + ' 的排版与配色…')
            continue
          }
          const [screen] = await reviewCraft([card], call, browser)
          signal.throwIfAborted()
          if (screen.revise) {
            check(!attempt, '重画未通过逐页验收，已保留原方案。' + screen.evidence)
            issue = '实图验收发现问题，请修正。' + screen.fix
            step('正在按实图检查结果精修 ' + key)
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
          // Keep the original intact. Unverifiable pairs are always rechecked,
          // including on legacy projects without document identities.
          let verified: VisualReview | undefined
          let verifiedInputs: Round['reviewInputs']
          if (compareMode || round.visualMode === 'shared') {
            step('正在复核重画后的方案 ' + key)
            const candidate = {
              ...round,
              cards: round.cards.map((c) => (c.variantKey === key ? card : c)),
              geometry: { ...round.geometry, [key]: geometry },
              visuals: { ...round.visuals, [key]: nextVisual },
            }
            const observed = await reviewScreens(candidate.cards, earlier, call, {
              browser,
              layoutOnly: !compareMode,
              previous: prior.checks,
              changed: new Set([key]),
              replaced: compareOriginal ? oldCard : undefined,
            })
            if (prior.checks.length) observed.reused = prior.reused
            signal.throwIfAborted()
            verified = withLocalReview(
              observed,
              candidate,
              history,
              compareMode ? visualPeers(p, opts.peerIds) : [],
              !compareOriginal
                ? undefined
                : {
                    key,
                    original: round,
                  },
            )
            const hits = conflicts(verified)
            if (hits.length) {
              issue =
                (compareMode
                  ? '实图仍有相似，请重新构思布局和视觉。'
                  : '实图仍有相似，沿用当前视觉，请重新构思布局。') + hits.map((c) => c.evidence).join('。')
              const frozen = hits.find((c) => !c.pair.split('/').includes(key))
              if (attempt || frozen) {
                const hit = frozen ?? hits[0]
                if (p.job) p.job.redrawConflict = conflictSource(hit, history)
                throw new PublicFailure('CHECK', redrawFailure(hit, key, verified.replacement?.pair))
              }
              // The same job is retrying just one slot. Keep confirmations
              // for pairs that exclude it, even on a legacy first review.
              for (const check of verified.checks) {
                if (check.pair.split('/').includes(key) || prior.reused[check.pair]) continue
                prior.checks.push(check)
                prior.reused[check.pair] = check.pair
              }
              feedback = avoid
                ? avoidanceFeedback(hits, key, earlier.length, others, verified.replacement?.pair)
                : hits
              discarded.push({
                title: card.title,
                recipe: card.recipe,
                visual: nextVisual,
                direction: nextDirection,
              })
              step('看图发现相似，重新设计 ' + key)
              continue
            }
            verifiedInputs = reviewInputs(candidate, history)
          }
          signal.throwIfAborted()
          const idx = round.cards.findIndex((c) => c.variantKey === key)
          round.cards[idx] = card
          // A legacy round has no evidence for its unchanged peers.
          if (round.screens) round.screens = [...round.screens.filter((s) => s.key !== key), screen]
          round.visuals = { ...round.visuals, [key]: nextVisual }
          if (dirInfo) round.directions = { ...round.directions, [key]: dirInfo }
          if (geometry) round.geometry = { ...round.geometry, [key]: geometry }
          if (verified) {
            round.reviews = [verified]
            round.reviewInputs = verifiedInputs
            round.comparedScreens = earlier.length
            round.reviewState = 'done'
          }
          persist(p)
          step('方案 ' + key + (verified ? ' 已重画并通过复核' : ' 已重画'))
          return 'waiting'
        }
        throw new PublicFailure('CHECK', '单卡重画未完成')
      } finally {
        sheets.dispose()
        refFiles.cleanup()
        await pool.close()
      }
    },
    { priority: 'foreground', roundId: round.id, targetKey: key },
  )
}
