import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromePath, launchRenderer, loadOfflineDocument } from '../server/harness/renderer'

test('离线渲染超时只重载本地文档，不能复用上次页面或忽略渲染器关闭', { skip: !chromePath }, async () => {
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ offline: true, javaScriptEnabled: false })
    await loadOfflineDocument(page, '<p>上一页</p>')
    let requests = 0
    // Stall just the first local stylesheet so Playwright produces a real
    // navigation timeout. No network, model or external asset is involved.
    await page.route('**/*', async (route) => {
      if (++requests === 1) return
      await route.fulfill({ contentType: 'text/css', body: 'h1{font-size:39px}' })
    })
    const html = '<link rel="stylesheet" href="https://renderer.invalid/frame.css"><h1>这一页</h1>'
    await loadOfflineDocument(page, html, 1800)
    assert.equal(requests, 2)
    assert.equal(await page.locator('body').innerText(), '这一页')
    assert.equal(await page.locator('h1').evaluate((el) => getComputedStyle(el).fontSize), '39px')
    await page.close()
    await assert.rejects(loadOfflineDocument(page, html), /closed/i)
  } finally {
    await browser.close()
  }
})
