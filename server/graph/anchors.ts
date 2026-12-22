import { readability } from './readability'
import { grouping } from './grouping'
import { refineContrast } from '../../shared/contrast'
import type { FrameLayout } from '../../shared/project'
import { chromium } from 'playwright'
import { chromePath } from '../harness/registry'
import type { PageNode, Variant } from '../../shared/contracts'
import { H, W } from '../../shared/layout'
import { frameDoc } from '../../shared/render'
import { clean } from './sanitize'

// A scrollable list can hide actions behind a fixed footer in a static export.
// Only compact overflowing regions. Keep the 375 x 706 frame and the footer intact.
function measureFrame() {
  const body = document.body
  const elements = Array.from(body.querySelectorAll<HTMLElement>('*'))
  const buttons = Array.from(body.querySelectorAll<HTMLElement>('button[data-action]'))
  const bounds = {
    clipped() {
      return buttons.filter((b) => {
        const r = b.getBoundingClientRect()
        return (
          r.bottom > innerHeight + 1 ||
          r.right > innerWidth + 1 ||
          r.top < -1 ||
          r.left < -1 ||
          [0.1, 0.5, 0.9].some(
            (t) => !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height * t)),
          )
        )
      }).length
    },
  }
  let changed = false
  // Fractional borders at high DPI can push a single character onto a
  // second line. Try recovering a few pixels of padding on short controls.
  for (const button of buttons) {
    if ((button.textContent?.trim().length || 0) > 8 || button.querySelector('br')) continue
    const range = document.createRange()
    const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
    while (text.nextNode()) {
      if (!text.currentNode.textContent?.trim()) continue
      range.selectNodeContents(text.currentNode)
      if (range.getClientRects().length > 1) break
    }
    if (range.getClientRects().length < 2) continue
    const old = button.style.cssText,
      width = button.offsetWidth
    button.style.whiteSpace = 'nowrap'
    if (button.scrollWidth > button.clientWidth || button.offsetWidth > width)
      button.style.paddingInline = '3px'
    if (
      range.getClientRects().length === 1 &&
      button.scrollWidth <= button.clientWidth &&
      button.offsetWidth <= width &&
      button.scrollHeight <= button.clientHeight + 1
    )
      changed = true
    else button.style.cssText = old
  }
  for (const el of elements.reverse()) {
    if (
      !el.clientHeight ||
      el.scrollHeight <= el.clientHeight + 2 ||
      !el.querySelector('button') ||
      el.style.zoom
    )
      continue
    const css = getComputedStyle(el)
    if (el.clientHeight < 140 || (css.overflowY === 'visible' && !bounds.clipped())) continue
    const old = el.style.cssText,
      hidden = bounds.clipped(),
      rect = el.getBoundingClientRect()
    const isRoot = el === body.firstElementChild
    // Bound the reduction to keep mobile copy legible. Abandon unsuccessful fits.
    for (const pct of [98, 96, 94, 92, 90, 88, 86, 84, 82, 80]) {
      const z = pct / 100
      el.style.zoom = String(z)
      if (isRoot || el.style.width.endsWith('px')) el.style.width = rect.width / z + 'px'
      if (isRoot || el.style.height.endsWith('px')) el.style.height = rect.height / z + 'px'
      if (
        el.scrollHeight <= el.clientHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1 &&
        bounds.clipped() <= hidden
      ) {
        changed = true
        break
      }
      el.style.cssText = old
    }
  }
  // Stacked panels can cover the bottom of an absolutely positioned tab
  // without overflowing their parent. Fit its hit area to the exposed strip.
  for (const button of buttons) {
    if (getComputedStyle(button).position !== 'absolute' || !button.style.top) continue
    const b = button.getBoundingClientRect()
    const x = b.left + b.width / 2
    let panel = document.elementFromPoint(x, b.top + 0.9 * b.height)
    if (
      !panel ||
      button.contains(panel) ||
      !button.contains(document.elementFromPoint(x, b.top + b.height / 2))
    )
      continue
    while (panel && panel.parentElement !== button.parentElement) panel = panel.parentElement
    if (!panel || getComputedStyle(panel).position !== 'absolute') continue
    const available = Math.floor(panel.getBoundingClientRect().top - b.top)
    if (available < 36 || available >= b.height) continue
    const old = button.style.cssText,
      before = bounds.clipped()
    button.style.height = Math.floor((button.offsetHeight * available) / b.height) + 'px'
    if (button.scrollHeight <= button.clientHeight + 1 && bounds.clipped() < before) changed = true
    else button.style.cssText = old
  }
  return {
    html: changed ? body.innerHTML : '',
    // Compare the actual rendered composition. Text contents, IDs and colors
    // deliberately don't enter this measurement.
    geometry: elements
      .flatMap((e) => {
        const b = e.getBoundingClientRect()
        if (
          b.width < 4 ||
          b.height < 4 ||
          b.top >= innerHeight ||
          b.bottom <= 0 ||
          b.left >= innerWidth ||
          b.right <= 0
        )
          return []
        const style = getComputedStyle(e)
        if (style.visibility === 'hidden' || style.opacity === '0') return []
        const button = e.matches('button')
        const text = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
        if (!button && !text && (b.width < 64 || b.height < 36)) return []
        return [
          [
            button ? 2 : text ? 1 : 0,
            Math.round(b.left),
            Math.round(b.top),
            Math.round(b.width),
            Math.round(b.height),
          ],
        ]
      })
      .slice(0, 200),
    positions: buttons.map((e) => {
      const b = e.getBoundingClientRect()
      return [e.getAttribute('data-action'), b.top + b.height / 2] as const
    }),
  }
}

export async function anchors(
  nodes: (PageNode | Variant)[],
  onIssues?: (issues: ReturnType<typeof readability>) => void,
) {
  const measured: FrameLayout[] = []
  if (!chromePath || !nodes.length) return measured
  const browser = await chromium
    .launch({ executablePath: chromePath, args: ['--force-device-scale-factor=2'] })
    .catch(() => undefined)
  if (!browser) return measured
  try {
    const page = await browser.newPage({
      viewport: { width: W, height: H },
      deviceScaleFactor: 2,
      offline: true,
      javaScriptEnabled: false,
    })
    await page.route('**/*', (r) => r.abort())
    for (const n of nodes) {
      await page.setContent(frameDoc(clean(n.htmlFragment)), { timeout: 5000 })
      const flattened = onIssues && (await page.evaluate(grouping, true)).changed
      const { html, positions, geometry } = await page.evaluate(measureFrame)
      let rendered = html
      if (onIssues) {
        if ((await page.evaluate(refineContrast, null)) || flattened)
          rendered = await page.evaluate(() => document.body.innerHTML)
        const groups = await page.evaluate(grouping, false)
        const issues = await page.evaluate(readability)
        if (groups.nested || groups.crowded) {
          issues.problems.unshift('内容区存在嵌套面板或过多带框分组，请使用留白、对齐和单侧分隔线')
        }
        onIssues(issues)
      }
      measured.push(geometry)
      if (rendered) n.htmlFragment = clean(rendered)
      for (const a of n.actions) {
        const y = positions.find(([id]) => id === a.actionId)?.[1]
        if ('anchorYRatio' in a && y && y <= H && y >= 0) a.anchorYRatio = y / H
      }
    }
  } catch (e) {
    console.warn(String(e))
    // Retain the supplied anchor ratios if local rendering is unavailable.
  } finally {
    await browser.close()
  }
  return measured
}
