import { chromium } from 'playwright'
import { chromePath } from '../harness/registry'
import type { PageNode } from '../../shared/contracts'
import { H, W } from '../../shared/layout'
import { frameDoc } from '../../shared/render'
import { clean } from './sanitize'
// Measure rendered buttons when Chromium is available. The model ratio remains a fallback.
export async function anchors(nodes: PageNode[]) {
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
      const positions = await page.locator('button[data-action]').evaluateAll((els) =>
        els.map((e) => {
          const b = e.getBoundingClientRect()
          return [e.getAttribute('data-action'), b.top + b.height / 2] as const
        }),
      )
      for (const a of n.actions) {
        const y = positions.find(([id]) => id === a.actionId)?.[1]
        if (y && y <= H && y >= 0) a.anchorYRatio = y / H
      }
    }
  } catch {
  } finally {
    await browser.close()
  }
}
