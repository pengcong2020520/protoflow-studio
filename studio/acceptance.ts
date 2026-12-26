import { bindingIssue } from '../shared/bindings'
import { grouping } from '../shared/grouping'
import type { Graph, Visual } from '../shared/contracts'
import { frameDoc } from '../shared/render'
import { W, H } from '../shared/layout'

// Read the styles actually used by a 375 × 706 sandbox, after inheritance,
// palette remapping, return controls and optional user edits.
export function measureTheme(doc: Document, visual: Visual) {
  const root = doc.body.firstElementChild
  const view = doc.defaultView
  if (!root || !view) throw Error('页面没有可见内容')
  const style = view.getComputedStyle(root)
  const probe = doc.createElement('span')
  const rgb = (color: string) => ((probe.style.color = color), probe.style.color)
  const primary = rgb(visual.primary)
  const buttons = Array.from(root.querySelectorAll('button'))
    .filter((b) => {
      const r = b.getBoundingClientRect()
      return r.width >= 96 && r.height >= 38 && !b.hidden && view.getComputedStyle(b).visibility === 'visible'
    })
    .map((b) => view.getComputedStyle(b))
  const actions = buttons.filter((s) => s.backgroundColor === primary)
  const groups = grouping(false, doc)
  return {
    font: style.fontFamily,
    background: style.backgroundColor,
    ink: style.color,
    canvas: rgb(visual.canvas),
    primary: actions.map((s) => [s.borderRadius, s.fontFamily, s.fontWeight, s.fontSize, s.color].join('|')),
    // Inverted/tinted rows and secondary actions need not look like a CTA.
    wrongColor:
      actions.some((s) => s.color !== rgb(visual.onPrimary)) ||
      buttons.some(
        (s) =>
          s.color === rgb(visual.onPrimary) &&
          s.backgroundColor.startsWith('rgb(') &&
          ![primary, rgb(visual.ink), rgb(visual.accent), rgb(visual.surface)].includes(s.backgroundColor),
      ),
    redundant: groups.nested > 0 || groups.crowded,
  }
}
type Metrics = ReturnType<typeof measureTheme>
export function themeIssues(pages: Metrics[]) {
  const first = pages[0]
  const primary = pages.find((p) => p.primary.length)?.primary[0]
  return pages.map((p) => [
    ...(p.font !== first.font ? ['基础字体'] : []),
    ...(p.background !== p.canvas || p.ink !== first.ink ? ['背景或正文色'] : []),
    ...(p.wrongColor || p.primary.some((style) => style !== primary) ? ['主按钮样式'] : []),
    ...(p.redundant ? ['嵌套面板或密集边框'] : []),
  ])
}
export async function inspectTheme(graph: Graph, visual: Visual) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;border:0;pointer-events:none;width:' + W + 'px;height:' + H + 'px'
  frame.tabIndex = -1
  const metrics: Metrics[] = []
  try {
    for (const node of graph.nodes) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('视觉检查超时，请重试')), 8000)
        frame.onload = () => {
          clearTimeout(timeout)
          resolve()
        }
        frame.srcdoc = frameDoc(node.htmlFragment)
        if (!frame.isConnected) document.body.append(frame)
      })
      if (!frame.contentDocument) throw Error('视觉检查未完成')
      const controls = Array.from(frame.contentDocument.querySelectorAll('button'), (b) =>
        b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.offsetWidth && b.offsetHeight
          ? b.getAttribute('data-action')
          : null,
      )
      const issue = bindingIssue(node, controls)
      if (issue) throw Error('「' + node.title + '」' + issue)
      metrics.push(measureTheme(frame.contentDocument, visual))
    }
    const problems = themeIssues(metrics).flatMap((issues, i) =>
      issues.length ? ['「' + graph.nodes[i].title + '」' + issues.join('、')] : [],
    )
    if (problems.length)
      throw Error(problems.slice(0, 3).join('，') + '需调整。请点选对应页面重画，或修改画板后重试。')
  } finally {
    frame.onload = null
    frame.remove()
  }
}
