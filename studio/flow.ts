import { destinations } from '../shared/destinations'
import type { Variant, Visual } from '../shared/contracts'
export interface Step {
  id: string
  name: string
  parent: string | null
  via: string
  actionId?: string
  entry: string
  round: number
  mobileChoice: number
  selected: number | null
  auto: false | string
  children: string[]
}
type Session = { steps: Record<string, Step> }
type Link = [id: string, title: string, label: string, child?: Link, actionId?: string]
// Fixture routes are for replay of the example sessions only. Live projects
// get their destinations from the selected variant's actions.
export const stories: Record<string, Link[]> = {
  clay: [
    ['glaze', '釉色试样', '釉色', ['kiln', '烧制预览', '烧制']],
    ['save', '保存作品', '保存'],
  ],
  chat: [
    ['missed', '漏看收件箱', '漏看', ['profile', '客户档案', '档案']],
    ['plan', '本月排程', '排程'],
  ],
  habit: [
    ['record', '习惯详情', '详情', ['timer', '专注计时', '专注']],
    ['week', '每周报告', '周报'],
  ],
}
export function step(id: string, name: string, parent: string | null = null, via = '', entry = ''): Step {
  return {
    id,
    name,
    parent,
    via,
    entry,
    round: 0,
    mobileChoice: 0,
    selected: null,
    auto: false,
    children: [],
  }
}
export function initialSteps(): Record<string, Step> {
  return { style: step('style', '选择风格'), first: step('first', '首屏设计', 'style') }
}
export function pages(s: Session) {
  const found: Step[] = []
  function visit(k: string) {
    found.push(s.steps[k])
    for (const c of s.steps[k].children) visit(c)
  }
  visit('first')
  return found
}
export function setBranches(s: Session, node: Step, links: Link[]) {
  const descendants = (k: string) => {
    s.steps[k].children.forEach(descendants)
    delete s.steps[k]
  }
  node.children.forEach(descendants)
  function add([id, title, label, child, actionId]: Link, parent: Step): string {
    const b = (s.steps[id] = step(id, title, parent.id, label, id))
    if (actionId) b.actionId = actionId
    if (child) b.children = [add(child, b)]
    return id
  }
  node.children = links.map((link) => add(link, node))
}
export function nearest(s: Session, from: Step) {
  let cur = from
  while (cur.parent && cur.parent !== 'style') {
    const parent = s.steps[cur.parent]
    const sibling = parent.children.map((k) => s.steps[k]).find((x) => x.selected === null)
    if (sibling) return sibling
    cur = parent
  }
  return pages(s).find((t) => t.selected === null)
}
export function liveBranches(node: Step, card: Pick<Variant, 'actions'>, prior: string[]) {
  return destinations(card, prior).map(({ title, label, actionId }, index): Link => [
    node.id + '-' + index,
    title,
    label,
    undefined,
    actionId,
  ])
}
// A deterministic, explicitly labelled offline rehearsal. Never used to report a model choice.
export function matchStyle(picked: Visual[], options: Visual[]) {
  const score = (a: Visual, b: Visual) => {
    const color = (x: string, y: string) =>
      [1, 3, 5].reduce(
        (v, i) => v + Math.abs(parseInt(x.slice(i, i + 2), 16) - parseInt(y.slice(i, i + 2), 16)),
        0,
      ) / 765
    return (
      color(a.canvas, b.canvas) +
      color(a.ink, b.ink) +
      color(a.primary, b.primary) +
      (a.corners !== b.corners ? 0.35 : 0) +
      (a.display !== b.display ? 0.46 : 0)
    )
  }
  return options
    .map((v, index) => ({ index, d: picked.reduce((sum, c, j) => sum + score(c, v) * (j === 0 ? 2 : 1), 0) }))
    .sort((a, b) => a.d - b.d)[0].index
}
