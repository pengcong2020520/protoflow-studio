import { chromium } from 'playwright'
import { chromePath } from '../server/harness/registry'
import assert from 'node:assert/strict'
const base = process.env.BASE || 'http://127.0.0.1:4318'
const browser = await chromium.launch({ executablePath: chromePath })
const page = await browser.newPage({ viewport: { width: 1512, height: 960 } })
page.setDefaultTimeout(330000)
page.on('pageerror', (err) => console.error(err.message))
page.on('response', async (r) => {
  if (r.status() >= 400) console.error(r.status(), r.url(), (await r.text()).slice(0, 200))
})
const click = async (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const shot = (name: string) => page.screenshot({ path: '.local/' + name + '.png' })
const stage = process.argv[2] || 'm1'
try {
  await page.goto(base)
  const engine = page.locator('button.engine')
  await engine.filter({ hasText: process.env.EXPECT_ENGINE || 'agy CLI' }).waitFor({ timeout: 20000 })
  if (stage === 'm1') {
    await engine.click()
    await click('测试当前引擎')
    await page
      .getByRole('status')
      .filter({ hasText: /ready|Error/ })
      .waitFor()
    const msg = await page.getByRole('status').innerText()
    console.log(msg)
    assert.match(msg, /ready/)
    await shot('m1')
  }
} finally {
  await browser.close()
}
