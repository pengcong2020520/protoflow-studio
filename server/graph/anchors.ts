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
          !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
      }).length
    },
  }
  let changed = false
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
  return {
    html: changed ? body.innerHTML : '',
    positions: buttons.map((e) => {
      const b = e.getBoundingClientRect()
      return [e.getAttribute('data-action'), b.top + b.height / 2] as const
    }),
  }
}

export async function anchors(nodes: (PageNode | Variant)[]) {
  if (!chromePath || !nodes.length) return
  const browser = await chromium.launch({ executablePath: chromePath }).catch(() => undefined)
  if (!browser) return
  try {
    const page = await browser.newPage({
      viewport: { width: W, height: H },
      offline: true,
      javaScriptEnabled: false,
    })
    await page.route('**/*', (r) => r.abort())
    for (const n of nodes) {
      await page.setContent(frameDoc(clean(n.htmlFragment)), { timeout: 5000 })
      const { html, positions } = await page.evaluate(measureFrame)
      if (html) n.htmlFragment = clean(html)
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
}
