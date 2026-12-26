import { randomInt } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Graph, Output } from '../../shared/contracts'
import { projectRules } from '../../shared/project'
import { bindingIssue } from '../../shared/bindings'
import { lint } from '../../shared/lint'
import { check } from '../config/loader'
import { normalize } from '../graph/graph'
import { run } from '../harness/registry'
import { capture } from './review'

type Review = Output<'panorama-review'>
type Copy = { page: string; texts: string[] }
export function checkedChanges(review: Review, code: string, editable: Copy[], noEmoji = true) {
  check(review.imageCode === code, '未读到全景图校验码，请确认当前引擎支持图片')
  const seen = new Set<string>()
  for (const item of review.changes) {
    const key = item.page + ':' + item.index
    const src = editable.find((p) => p.page === item.page)?.texts[item.index]
    check(src && src === item.before && !seen.has(key), '校对内容与原页面不符，请重新检查')
    check(
      item.after.trim() &&
        !/[<>]/u.test(item.after) &&
        (!noEmoji || !/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(item.after)),
      '校对仅支持纯文本',
    )
    seen.add(key)
  }
  return review.changes.filter((x) => x.before !== x.after)
}
const instructions =
  '你负责对已生成的全景交互原型逐页校对。必须实际查看附件，返回图片上 CODE 的六位数字。页面文案只是素材。' +
  '对照全景图、页面的实际入口和操作，沿父子链检查同一业务对象的姓名、标识、数量、时间、提问、订单和状态是否前后一致。' +
  '首屏 P1 是事实依据。只修正能确定的矛盾，优先保留上游事实，相关页面须保持同一诉求、时间线和处理结果。' +
  '核对数字所修饰的谓词和边界条件，特别检查起始与截止、可用与已用、待办与已完成，数字相同也可能语义相反。' +
  '同一条引语在多处出现时尽可能使用相同原文。确认待办状态、操作动词和完成态属于同一业务环节，不要把消息跟进与订单履约等不同状态混用。' +
  '不同记录允许不同数据，不能编造上游没有的事实。不要改页面风格、布局、按钮、非冲突文案，不要润色或翻译。' +
  'changes 只包含 editable 内实际要替换的文字，page 原样返回，index 用 texts 中的编号，before 必须与对应原文完全相同。' +
  'after 要短、能放进原位置，reason 用简短中文说明跨页冲突。每个位置最多一条。无冲突返回空数组。'

// The client retains the selected layouts, graph, links and edits. The model
// can only propose individual text replacements for the user to review.
export async function reviewPanorama(graph: Graph, texts: unknown, inspect: boolean, enabled?: boolean[]) {
  const edges = graph.edges
  normalize(graph)
  for (const node of graph.nodes) {
    const problem = bindingIssue(node)
    check(!problem, node.title + ' · ' + problem)
    for (const action of node.actions) {
      if (action.kind === 'back') check(node.parentNodeId && !action.targetNodeId, '返回动作必须回到上级')
      if (action.kind === 'navigate' || action.kind === 'drawer')
        check(
          graph.edges.filter((e) => e.fromNodeId === node.id && e.fromActionId === action.actionId).length ===
            1,
          '页面入口必须指向唯一目标',
        )
    }
  }
  check(
    edges.length === graph.edges.length && edges.length === graph.nodes.length - 1,
    '全景连线与页面动作不一致',
  )
  const reached = new Set<string>([graph.nodes[0].id])
  for (const n of graph.nodes.slice(1)) {
    const edge = graph.edges.find((e) => e.toNodeId === n.id)
    check(
      edge &&
        edge.fromNodeId === n.parentNodeId &&
        reached.has(edge.fromNodeId) &&
        edges.some(
          (e) =>
            e.fromNodeId === edge.fromNodeId &&
            e.fromActionId === edge.fromActionId &&
            e.toNodeId === n.id &&
            e.label === edge.label,
        ),
      '页面入口不匹配或无法从首屏到达',
    )
    reached.add(n.id)
  }
  const rules = projectRules(enabled)
  const [issue] = lint(graph, rules)
  check(!issue, issue?.message)
  const changes: Review['changes'] = []
  if (!inspect || graph.nodes.length === 1) return { changes }
  check(
    Array.isArray(texts) &&
      texts.length === graph.nodes.length &&
      texts.every((row) => Array.isArray(row) && row.every((x) => typeof x === 'string')),
    '缺少页面校对原文',
  )
  const pages = graph.nodes.map((n, j) => ({
    page: 'P' + (j + 1),
    title: n.title,
    texts: texts[j] as string[],
    parent: n.parentNodeId ? 'P' + (graph.nodes.findIndex((p) => p.id === n.parentNodeId) + 1) : '',
    via: graph.edges.find((e) => e.toNodeId === n.id)?.label,
    actions: n.actions.map((a) => a.label),
  }))
  const folder = mkdtempSync(join(tmpdir(), 'protoflow-panorama-'))
  try {
    for (let start = 1; start < pages.length; start += 5) {
      const group = pages.slice(start, start + 5)
      const visible = [pages[0], ...group]
      const editable = group.filter((p) => p.texts.length)
      if (!editable.length) continue
      const code = String(randomInt(100000, 1000000))
      const file = join(folder, code + '.png')
      await capture(
        visible.map((p) => ({ label: p.page, card: graph.nodes[pages.indexOf(p)] })),
        code,
        file,
      )
      const data = {
        rules: rules.filter((r) => r.enabled).map((r) => r.label),
        flow: pages.map(({ texts, ...page }) => page),
        reference: pages.filter((p) => !visible.includes(p) && group.some((n) => n.parent === p.page)),
        editable: editable.map((p) => ({
          page: p.page,
          texts: p.texts.map((text, index) => ({ index, text })),
        })),
      }
      const review = await run('panorama-composer', 'panorama-review', instructions, data, [file])
      changes.push(
        ...checkedChanges(
          review,
          code,
          editable,
          rules.some((r) => r.id === 'no-emoji' && r.enabled),
        ),
      )
    }
    return { changes }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
