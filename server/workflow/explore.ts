import { anchors } from '../graph/anchors'
import { randomUUID } from 'node:crypto'
import { type Project, type Round, findCard, branch } from '../../shared/project'
import type { Variant } from '../../shared/contracts'
import { persist } from '../graph/store'
import { check, validate } from '../config/loader'
import { clean } from '../graph/sanitize'
import { context, job } from './engine'
export const signature = (r: Variant['recipe']) =>
  [r.layoutSkeleton, r.infoDimension, r.interactionModel]
    .map((s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    .join('+')
export function explore(
  p: Project,
  opts: { parent?: string; fusion?: string[]; prompt?: string; nodeId?: string; repair?: boolean } = {},
) {
  const { parent = p.selected, fusion = [], prompt = '', nodeId = '', repair } = opts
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
  const agent = repair ? 'quality-linter' : node ? 'ripple-coordinator' : 'architect-diverger'
  const kind = node ? '单页重塑' : fusion.length ? '融合方案' : '探索方案'
  const path = branch(p, parent)
  return job(p, kind, async (call, step) => {
    const excludedRecipes = p.rounds.flatMap((r) => r.cards.map((c) => c.recipe))
    if (node) excludedRecipes.push(node.recipe)
    const excluded = excludedRecipes.map(signature)
    const data = { ...context(p, nodeId), path, node, prompt, sources, excludedRecipes }
    const outline = (values: Variant[]) => values.map(({ htmlFragment, ...summary }) => summary)
    const planning = {
      ...data,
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
      complete: false,
    }
    p.rounds.push(round)
    step('规划三种不同的布局与操作方式')
    async function plan(retry = false): Promise<ReturnType<typeof validate<'recipes'>>['recipes']> {
      const { recipes } = await call(
        agent,
        'recipes',
        '只规划三套新方案。' +
          (node ? '替换指定页面。' : path.length ? '为路径最后一页的核心操作规划下一层。' : '设计首屏。') +
          (sources.length ? '按指令融合来源页面。' : '') +
          '每套骨架必须不同，排除历史配方。' +
          (retry ? '上轮重复，请重新构思。' : ''),
        planning,
        nodeId,
        false,
      )
      const sig = recipes.map((r) => signature(r.recipe))
      if (
        [0, 1, 2].some((i) => new Set(sig.map((s) => s.split('+')[i])).size < 3) ||
        sig.some((s) => excluded.includes(s)) ||
        new Set(recipes.map((r) => r.variantKey)).size < 3
      ) {
        if (!retry) return plan(true)
        throw Error('模型重复了已有方案，请换一换')
      }
      return recipes
    }
    const plans = await plan()
    const results = await Promise.allSettled(
      plans.map(async (plan) => {
        const v = await call(
          agent,
          'variant',
          '只渲染指定 plan 的完整页面。HTML 使用内联样式，按钮使用 data-action，禁止遗漏动作。',
          { ...data, excludedRecipes: undefined, plan },
          nodeId,
        )
        const card = { ...v, ...plan, htmlFragment: clean(v.htmlFragment) }
        check(card.htmlFragment.trim(), '渲染内容为空')
        await anchors([card])
        check(!round.cards.some((c) => c.htmlFragment === card.htmlFragment), '卡片布局完全重复，请重试')
        round.cards.push(card)
        round.cards.sort((a, b) => a.variantKey.localeCompare(b.variantKey))
        step('方案 ' + card.variantKey + ' 已就绪 · ' + round.cards.length + '/3')
        persist(p, 'variant.ready', { jobId: p.job!.id, round: round.id, key: card.variantKey })
      }),
    )
    for (const r of results) if (r.status === 'rejected') throw r.reason
    validate('three-variants', { stepId: round.id, excludedRecipesApplied: excluded, variants: round.cards })
    round.complete = true
    return 'waiting'
  })
}
