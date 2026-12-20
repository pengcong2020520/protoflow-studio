import { chromium } from 'playwright'
import { chromePath } from '../server/harness/registry'
import { mkdirSync } from 'node:fs'
mkdirSync('.local', { recursive: true })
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

  if (stage === 'm2' || stage === 'all') {
    await click('新建我的项目')
    await page.getByLabel('项目名称').fill('习惯打卡验收')
    await page.getByLabel('设计需求').fill('习惯打卡应用，包含阅读和散步，简洁卡片。')
    await click('先添加参考图')
    const ref = await page.locator('.composer').screenshot()
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'ref.png', mimeType: 'image/png', buffer: ref })
    await page.locator('.chat .agent').first().waitFor()
    await click('生成 3 版')
    async function complete(count: number) {
      await page.locator('.progress.waiting').waitFor()
      await page.locator('.card iframe').nth(2).waitFor()
      if (count > 1) assert.equal(await page.locator('.tools select option').count(), count)
    }
    await complete(1)
    await click('换一换')
    await page.locator('.tools select option').nth(1).waitFor({ state: 'attached' })
    await complete(2)
    await page.getByRole('checkbox').nth(0).click()
    await page.getByRole('checkbox').nth(1).click()
    await page.getByRole('button', { name: /融合已选/ }).click()
    await page.getByRole('dialog').locator('textarea').fill('保留 A 的布局和 B 的操作')
    await click('融合生成 3 版')
    await page.locator('.tools select option').nth(2).waitFor({ state: 'attached' })
    await complete(3)
    await click('选定并展开下层')
    await page
      .locator('.level')
      .getByText('L2')
      .or(page.locator('.level').filter({ hasText: 'L2' }))
      .first()
      .waitFor()
    await complete(4)
    await page.reload()
    await page.locator('.level').filter({ hasText: 'L2' }).waitFor()
    await page.frameLocator('.card iframe').first().locator('body div').first().waitFor({ timeout: 5000 })
    assert.ok(
      await page
        .locator('.chat img')
        .first()
        .evaluate(async (e) => {
          await (e as HTMLImageElement).decode()
          return (e as HTMLImageElement).naturalWidth > 0
        }),
    )
    await shot('m2')
    console.log('探索四轮与刷新通过')
  }
} finally {
  await browser.close()
}
