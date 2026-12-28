import { destinations } from '../shared/destinations'
import type { Variant, Visual } from '../shared/contracts'

// Only use a name in the project introduction. A later quoted control,
// object or destination is not the name of the product.
export function projectTitle(brief: string, previous?: string) {
  const desc = brief.trim()
  const prefix = Array.from(desc).slice(0, 14).join('')
  if (previous !== undefined && (previous !== prefix || !/「[^」]*$/.test(previous))) return previous
  const name = desc
    .match(
      /(?:^|设计|创建|制作|搭建|开发|做)\s*(?:一[个款套张]\s*)?(?:(?:手机端?|移动端|桌面端|网页端?|Web|App)\s*)?「([^「」\n]{1,28})」/iu,
    )?.[1]
    .trim()
  return name || prefix || '新项目'
}
export interface Step {
  id: string
  name: string
  parent: string | null
  via: string
  actionId?: string
  viaKind?: Variant['actions'][number]['kind']
  selectedRevision?: string
  retryBatch?: true
  reason?: string
  entry: string
  round: number
  mobileChoice: number
  selected: number | null
  auto: false | string
  children: string[]
}
type Note = { stepId?: string; stepName?: string; text?: string; img?: string; status?: string }
type Draft = { draft?: string; img?: string; fileName?: string }
type Session = Draft & {
  steps: Record<string, Step>
  at?: string
  notes?: Note[]
  archivedNotes?: Note[]
  drafts?: Record<string, Draft>
  series?: Record<string, unknown>
  themed?: Map<string, unknown>
}
type Link = [
  id: string,
  title: string,
  label: string,
  child?: Link,
  actionId?: string,
  kind?: Step['viaKind'],
]
// Fixture routes are for replay of the example sessions only. Live projects
// get their destinations from the selected variant's actions.
export const stories: Record<string, Link[]> = {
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
// Navigation stashes an unfinished draft on its own page. It must never
// silently become input for a sibling, a new revision or an automatic task.
export function visitStep(s: Session, id: string) {
  if (s.at === id) return
  s.drafts ??= {}
  if (s.at && s.steps[s.at]) {
    const { draft, img, fileName } = s
    if (draft || img) s.drafts[s.at] = { draft, img, fileName }
    else delete s.drafts[s.at]
  }
  Object.assign(s, { draft: '', img: '', fileName: '' }, s.drafts[id])
  delete s.drafts[id]
  s.at = id
}

export function archiveOrphans(s: Session) {
  const live = (id?: string) => !!id && Object.hasOwn(s.steps, id)
  // Older versions reused first-0, first-1, ... after replacing a route.
  // A matching position alone cannot establish ownership on restore.
  const belongs = (m: Note) =>
    !!m.stepId &&
    live(m.stepId) &&
    (m.stepName ? s.steps[m.stepId].name === m.stepName : !/^first(?:-\d+)+$/.test(m.stepId))
  const old = s.notes?.filter((m) => !belongs(m)) || []
  for (const [id, d] of Object.entries(s.drafts || {}))
    if (!live(id) && s.drafts) {
      if (d.draft || d.img) old.push({ stepId: id, stepName: '未发送草稿', text: d.draft, img: d.img })
      delete s.drafts[id]
    }
  if (old.length) {
    s.notes = s.notes?.filter(belongs) || []
    ;(s.archivedNotes ??= []).push(...old)
  }
}

function removeSubtree(s: Session, id: string) {
  const node = s.steps[id]
  for (const child of node.children) removeSubtree(s, child)
  if (s.at === id) visitStep(s, 'style')
  delete s.steps[id]
  if (s.series) delete s.series[id]
}
export function resetPages(s: Session) {
  removeSubtree(s, 'first')
  archiveOrphans(s)
  s.steps = { ...initialSteps(), style: s.steps.style }
  s.series = {}
  s.themed?.clear()
}

// Positions and action IDs alone cannot identify a destination. Preserve
// only a one-to-one match including the route, its target and its trigger.
export function branchPlan(s: Session, node: Step, links: Link[]) {
  const unused = new Set(node.children.map((id) => s.steps[id]))
  const items = links.map((link) => {
    const [, title, label, , actionId, kind] = link
    const prior =
      actionId &&
      [...unused].find(
        (p) =>
          p.actionId === actionId &&
          p.name === title &&
          p.via.trim() === label.trim() &&
          (!p.viaKind || p.viaKind === kind),
      )
    if (prior) unused.delete(prior)
    return { link, prior: prior || undefined }
  })
  const kept = items.filter((i) => i.prior).map((i) => i.link[1])
  const added = items.filter((i) => !i.prior).map((i) => i.link[1])
  const removed = [...unused]
  const changed = removed.length > 0 || items.some(({ prior }, j) => prior?.id !== node.children[j])
  return { items, kept, added, removed, changed }
}
export function setBranches(s: Session, node: Step, links: Link[]) {
  const plan = branchPlan(s, node, links)
  for (const branch of plan.removed) removeSubtree(s, branch.id)
  archiveOrphans(s)
  function add([id, title, label, child, actionId, kind]: Link, parent: Step): string {
    if (Object.hasOwn(s.steps, id)) throw Error('页面编号冲突，请重新选择')
    const b = (s.steps[id] = step(id, title, parent.id, label, id))
    if (actionId) b.actionId = actionId
    if (kind) b.viaKind = kind
    if (child) b.children = [add(child, b)]
    return id
  }
  node.children = plan.items.map(({ prior, link }) => {
    if (!prior) return add(link, node)
    prior.viaKind = link[5]
    return prior.id
  })
  s.themed?.clear()
  return plan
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
export function liveBranches(_node: Step, card: Pick<Variant, 'actions'>, prior: string[]) {
  return destinations(card, prior).map(({ title, label, actionId, kind }): Link => [
    'step-' + crypto.randomUUID(),
    title,
    label,
    undefined,
    actionId,
    kind,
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
