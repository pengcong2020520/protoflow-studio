import type { HarnessAdapter } from './types'
import { basename } from 'node:path'
export const mock: HarnessAdapter = {
  id: 'mock',
  async doctor() {
    return { available: true, authenticated: true, detail: '离线示例 · 固定数据' }
  },
  async run(req) {
    if (req.schema === 'interaction-review')
      return { imageCode: basename(req.images[0], '.png'), problems: [] }
    if (req.schema === 'panorama-review') return { imageCode: basename(req.images[0], '.png'), changes: [] }
    if (req.schema === 'studio-preferences') {
      const input = JSON.parse(req.prompt.split('素材 JSON\n').at(-1)!)
      return {
        summary: '离线示例',
        choices: input.options.map((o: { page: string }) => ({ page: o.page, index: 0, reason: '离线示例' })),
      }
    }
    if (req.schema === 'probe') return { status: 'ready' }
    return fixture(req)
  },
}
import { exampleHtml, examples, sampleLooks } from '../../shared/example'
import type { Visual } from '../../shared/contracts'

// Synthetic data for offline tests only. No sample is included in an online request.
function offlinePlan(i: number, count: number) {
  const item = examples[i]
  const n = count + i
  if (!count)
    return {
      visual: structuredClone(sampleLooks[i]),
      recipe: item.recipe,
      direction: { layout: item.title, style: sampleLooks[i].name, brief: item.designRationale },
    }
  const token = String.fromCharCode(65 + (n % 26)).repeat(1 + Math.floor(n / 26))
  const name = '离线样例 ' + token
  const primary = '#' + ((0x274393 + n * 0x314757) & 0x7f7f7f).toString(16).padStart(6, '0')
  const visual = {
    ...sampleLooks[i],
    name,
    primary,
    onPrimary: '#FFFFFF',
    motif: name + '的习惯记录',
    treatment: name + '的排版演示',
  }
  const recipe = { ...item.recipe, layoutSkeleton: 'offline-' + count + '-grid-' + (i + 1) + '-columns' }
  const direction = { layout: '示例排版 ' + token, style: name, brief: visual.treatment }
  return { visual, recipe, direction }
}

function offlinePage(i: number, v: Visual, count: number) {
  if (!count) return exampleHtml(i, v)
  const n = count + i
  const cols = 1 + (n % 3)
  const height = 36 + Math.floor(n / 3) * 14
  const entries = Array.from(
    { length: 6 },
    (_, j) =>
      '<div style="background:' +
      v.surface +
      ';padding:9px;height:' +
      height +
      'px;border:1px solid ' +
      v.ink +
      '45">' +
      (j + 1) +
      '　' +
      ['阅读', '散步', '跑步', '速写', '瑜伽', '冥想'][j] +
      '</div>',
  ).join('')
  const group =
    '<section style="display:grid;grid-template-columns:repeat(' +
    cols +
    ',1fr);gap:8px">' +
    entries +
    '</section>'
  const button =
    '<button data-action="go" style="border:0;padding:16px;background:' +
    v.primary +
    ';color:' +
    v.onPrimary +
    '">' +
    examples[i].actions[0].label +
    '</button>'
  const heading = '<h2>' + v.name + '</h2><p>今日习惯</p>'
  return (
    '<div style="width:375px;height:706px;background:' +
    v.canvas +
    ';color:' +
    v.ink +
    ';display:flex;flex-direction:column;justify-content:space-between;padding:20px">' +
    (Math.floor(n / 3) % 2 ? heading + group + button : group + heading + button) +
    '</div>'
  )
}
function fixture(req: import('./types').Request) {
  const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
  if (req.schema === 'visual-review')
    return {
      imageCode: basename(req.images[0], '.png'),
      checks: data.pairs.map((pair: string) => ({
        pair,
        similarLayout: false,
        similarStyle: false,
        evidence: '离线模拟对照',
      })),
    }
  if (req.schema === 'visual-replacement') {
    const i = examples.findIndex((c) => c.variantKey === data.key)
    const count = data.excludedVisuals.length + 3 * data.discarded.length
    const { visual, recipe, direction } = offlinePlan(i, count)
    return {
      visual,
      direction,
      variant: { ...examples[i], recipe, htmlFragment: offlinePage(i, visual, count) },
    }
  }
  if (req.schema === 'intake-context')
    return {
      summary: '已记录补充内容。离线示例使用固定页面，切换到在线引擎可按要求生成。',
      suggestedRules: [],
      targetNodeId: '',
    }
  if (req.schema === 'recipes' || req.schema === 'visual-recipes')
    return {
      recipes: examples.map(({ variantKey, title, designRationale }, i) => {
        const { visual, recipe, direction } = offlinePlan(i, data.excludedVisuals?.length || 0)
        return {
          ...(req.schema === 'visual-recipes' ? { visual, direction } : {}),
          variantKey,
          title,
          designRationale,
          recipe: {
            ...recipe,
            layoutSkeleton: (data.compare ? '' : 'shared-') + recipe.layoutSkeleton,
            infoDimension: recipe.infoDimension + data.excludedRecipes.length,
          },
        }
      }),
    }
  if (req.schema === 'variant') {
    const i = examples.findIndex((c) => c.variantKey === data.plan.variantKey)
    const n = Number(/^offline-(\d+)-grid-/.exec(data.plan.recipe.layoutSkeleton)?.[1] ?? 0)
    return { ...examples[i], ...data.plan, htmlFragment: offlinePage(i, data.visual, n) }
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
