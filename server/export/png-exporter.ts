import { chromium } from 'playwright'
import { chromePath } from '../harness/registry'
import { check } from '../config/loader'
export async function png({ width, height, html }: { width: number; height: number; html: string }) {
  check(chromePath, '找不到 Chrome，请运行 npx playwright install chromium')
  check(width * height <= 50e6 && Math.max(width, height) < 16000, '画布过大，请按泳道导出')
  const browser = await chromium.launch({ executablePath: chromePath, args: ['--disable-http-cache'] })
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 2,
      javaScriptEnabled: false,
      offline: true,
    })
    await page.route('**/*', (route) => route.abort())
    // Use a document origin so Chrome can isolate sandboxed srcdoc frames.
    const origin = 'https://protoflow.invalid/'
    await page.route(origin, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
    )
    await page.goto(origin, { waitUntil: 'load' })
    await page.locator('.paper').first().waitFor({ timeout: 8000 })
    return await page.screenshot({ fullPage: true, type: 'png', timeout: 90000 })
  } finally {
    await browser.close()
  }
}
