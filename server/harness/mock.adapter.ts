import type { HarnessAdapter } from './types'
export const mock: HarnessAdapter = {
  id: 'mock',
  async doctor() {
    return { available: true, authenticated: true, detail: '离线示例 · 固定数据' }
  },
  async run(req) {
    if (req.schema === 'probe') return { status: 'ready' }
    return fixture(req)
  },
}
import { sampleLook, offlineLayout } from './mock-directions'
import { exampleHtml, examples } from '../../shared/example'
function fixture(req: import('./types').Request) {
  const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
  if (req.schema === 'intake-context')
    return {
      summary: '已记录补充内容。离线示例使用固定页面，切换到在线引擎可按要求生成。',
      suggestedRules: [],
      targetNodeId: '',
    }
  if (req.schema === 'recipes' || req.schema === 'visual-recipes')
    return {
      recipes: examples.map(({ variantKey, title, recipe, designRationale }, i) => ({
        ...(req.schema === 'visual-recipes'
          ? { visual: sampleLook(i, data.directionGroups?.[0]?.[variantKey]) }
          : {}),
        variantKey,
        title,
        recipe: {
          ...recipe,
          layoutSkeleton: data.directionGroups?.[0]?.[variantKey]?.key ?? recipe.layoutSkeleton,
          infoDimension: recipe.infoDimension + data.excludedRecipes.length,
        },
        designRationale,
      })),
    }
  if (req.schema === 'variant') {
    const i = examples.findIndex((c) => c.variantKey === data.plan.variantKey)
    return { ...examples[i], ...data.plan, htmlFragment: offlineLayout(i, data.visual, data.direction?.key) }
  }
  if (req.schema === 'panorama-graph') {
    const graph = sampleGraph(data.path[0])
    if (data.visual)
      for (const n of graph.nodes.slice(1))
        n.htmlFragment = exampleHtml(
          examples.findIndex((c) => c.title === n.title),
          data.visual,
        )
    return graph
  }
  if (req.schema === 'ripple-proposal')
    return {
      proposalId: 'sample',
      targetNodeId: data.old.id,
      chosenVariantKey: data.chosenVariantKey,
      summary: '替换为' + data.next.title + '，同步检查入口与下游状态页。',
      impacts: [],
    }
  throw Error('未知测试任务')
}
import type { Graph, PageNode, Variant } from '../../shared/contracts'
export function sampleGraph(first = examples[0]): Graph {
  function page(
    v: Variant,
    id: string,
    laneId: string,
    code: string,
    target = '',
    parent = '',
    sub = false,
  ): PageNode {
    const { title, recipe, htmlFragment, actions } = v
    return {
      id,
      title,
      laneId,
      code,
      recipe,
      htmlFragment,
      level: parent ? 'L2' : 'L1',
      placement: sub ? 'sub-row' : 'main-row',
      parentNodeId: parent || null,
      actions: actions.map(({ actionId, label }) => ({
        actionId,
        label,
        kind: target ? 'navigate' : 'inline-state',
        targetNodeId: target,
        stateDesc: target ? '' : '更新习惯打卡状态',
        anchorYRatio: 0.86,
      })),
    }
  }
  const home = page(first, 'home', 'day', '1.1', 'detail')
  home.actions.push({
    actionId: 'timer',
    label: '专注计时',
    kind: 'drawer',
    targetNodeId: 'timer',
    anchorYRatio: 0.68,
    stateDesc: '',
  })
  home.htmlFragment =
    home.htmlFragment.replace(
      '<div ',
      '<div style="position:relative;"><button data-action="timer" style="position:absolute;right:8px;top:455px;border:0;background:#e6eeff;color:#274989;padding:8px;border-radius:12px;z-index:2">专注计时</button><div ',
    ) + '</div>'
  return {
    version: 0,
    lanes: [
      { id: 'day', order: 1, code: '链路 01', title: '今日打卡', locked: false },
      { id: 'week', order: 2, code: '链路 02', title: '周报回顾', locked: false },
    ],
    nodes: [
      home,
      page(examples[2], 'detail', 'day', '1.2', '', 'home'),
      page(examples[1], 'timer', 'day', '1.3', '', 'home', true),
      page(examples[2], 'stats', 'week', '2.1', 'review'),
      page(examples[0], 'review', 'week', '2.2', '', 'stats'),
    ],
    edges: [],
  }
}
