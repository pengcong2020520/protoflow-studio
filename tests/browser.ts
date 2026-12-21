import { chromium } from 'playwright'
import { chromePath } from '../server/harness/registry'
import { mkdirSync, readFileSync } from 'node:fs'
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
    await click('换一换')
    await page.locator('.tools select option').nth(2).waitFor({ state: 'attached' })
    await complete(3)
    await page.getByRole('button', { name: /比对 21 对/ }).click()
    const review = page.getByRole('dialog', { name: '首屏比对记录' })
    await review.getByText('C 与 H6', { exact: true }).waitFor({ timeout: 5000 })
    await click('关闭')
    await click('对比 9 版')
    const gallery = page.locator('.gallery-card')
    assert.equal(await gallery.count(), 9)
    assert.equal(new Set(await gallery.locator('strong').allTextContents()).size, 9)
    const layouts = await gallery.locator('small').allTextContents()
    assert.equal(new Set(layouts).size, 9)
    await gallery.nth(1).click()
    await page.getByRole('dialog').getByText(layouts[1], { exact: true }).first().waitFor({ timeout: 5000 })
    await click('关闭')
    assert.equal(
      await page.locator('.tools select').evaluate((el) => (el as HTMLSelectElement).selectedIndex),
      0,
    )
    await page.getByRole('checkbox').nth(0).click()
    await page.getByRole('checkbox').nth(1).click()
    await page.getByRole('button', { name: /融合已选/ }).click()
    const pinned = await page.locator('.card h3').nth(1).innerText()
    await page.locator('.visual-picker button').nth(1).click()
    await page.getByRole('dialog').locator('textarea').fill('保留 A 的布局和 B 的操作')
    await click('融合生成 3 版')
    await page.locator('.tools select option').nth(3).waitFor({ state: 'attached' })
    await complete(4)
    assert.equal(await page.locator('.tools .visual-info span.truncate').innerText(), pinned)
    await click('选定并展开下层')
    await page
      .locator('.level')
      .getByText('L2')
      .or(page.locator('.level').filter({ hasText: 'L2' }))
      .first()
      .waitFor()
    await complete(5)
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
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.project-visual span.truncate').innerText(), pinned)
    await shot('m2')
    console.log('连续换两次、九版对比、指定融合视觉、展开和刷新通过')
  }

  if (stage === 'm3' || stage === 'all' || stage === 'resume') {
    if (stage === 'resume') {
      await page.locator('.project').click()
      await page
        .getByRole('button', { name: /习惯全景验收/ })
        .first()
        .click()
    } else {
      if (stage === 'm3') {
        await click('新建我的项目')
        await page.getByLabel('项目名称').fill('习惯全景验收')
        await page
          .getByLabel('设计需求')
          .fill(
            '习惯打卡工具。两条链路，分别是早晨阅读和夜间散步，每条只需列表和打卡结果两个页面，每页一个操作，HTML 极简。',
          )
        await click('先添加参考图')
        await page.getByText('从三个首屏方向开始').waitFor()
      }
      await click('立即生成全景图')
    }
    await page.locator('.board,.progress.error').first().waitFor()
    if (!(await page.locator('.board').count())) throw Error(await page.locator('p.error').innerText())
    assert.ok((await page.locator('.lane').count()) >= 2)
    await page
      .frameLocator('.page-node iframe')
      .first()
      .locator('body div')
      .first()
      .waitFor({ timeout: 6000 })
    await page.waitForTimeout(500)
    await shot('m3-board')
    await click('锁定链路')
    await page.getByText('已锁定', { exact: true }).first().waitFor()
    await click('已锁定')
    await page.locator('.boardbar select').getByText('版本 v3').waitFor({ state: 'attached' })
    await click('导出 PNG / HTML')
    for (const [name, ext] of [
      ['高清 PNG · 2×', 'png'],
      ['离线 HTML', 'html'],
    ]) {
      const download = page.waitForEvent('download', { timeout: 90000 })
      await click(name)
      const file = await download
      const path = '.local/m3.' + ext
      await file.saveAs(path)
      const content = readFileSync(path)
      if (ext === 'png') {
        console.log('PNG', content.readUInt32BE(16), content.readUInt32BE(20))
        assert.ok(content.readUInt32BE(20) > 3000)
      } else {
        const preview = await browser.newPage()
        await preview.goto('file://' + process.cwd() + '/' + path)
        await preview.frameLocator('iframe').first().locator('body div').first().waitFor({ timeout: 6000 })
        const labels = preview.locator('#overview > a')
        assert.equal(await labels.count(), await page.locator('.route-label').count())
        const target = await labels.first().getAttribute('href')
        await labels.first().click()
        assert.ok(preview.url().endsWith(target!))
        await preview.locator('nav a').last().click()
        assert.match(preview.url(), /#lane-\d+$/)
        await preview.locator('nav input').uncheck()
        assert.equal(await preview.locator('#overview').evaluate((el) => getComputedStyle(el).zoom), '1')
        await preview.close()
      }
    }
    await click('关闭')
    console.log('全景、锁定和两种导出通过')
  }
  if (stage === 'm4' || stage === 'all') {
    if (stage === 'm4') {
      await page.locator('.project').click()
      await page
        .getByRole('button', { name: /习惯全景验收/ })
        .first()
        .click()
    }
    const target = page.locator('.page-node').first()
    await target.click()
    const getGraph = async () =>
      page.evaluate(
        async () => (await (await fetch('/api/projects/' + localStorage.getItem('current'))).json()).graph,
      )
    const before = await getGraph()
    await page
      .locator('.drawer textarea')
      .fill('请把原有跳转改为点击即原地完成，极简中文界面，只需一个 inline-state 按钮，不增加其他跳转。')
    await click('针对此页再出 3 版')
    await page.locator('.reshape-card,.progress.error').first().waitFor()
    if (await page.locator('.progress.error').count())
      throw Error(await page.locator('p.error').first().innerText())
    await click('选择 B 并分析联动')
    await page.locator('.drawer [role=dialog],.progress.error').first().waitFor()
    if (await page.locator('.progress.error').count())
      throw Error(await page.locator('p.error').first().innerText())
    await shot('m4')
    assert.deepEqual(await getGraph(), before)
    await click('确认替换并同步联动')
    await page.waitForFunction(
      (v) => (document.querySelector('.boardbar select') as HTMLSelectElement)?.value === String(v),
      before.version + 1,
      { timeout: 10000 },
    )
    const after = await getGraph()
    assert.notDeepEqual(before.nodes, after.nodes)
    await page.getByTitle('撤回上一版本').click()
    await click('恢复快照')
    await page.waitForFunction(
      (v) => (document.querySelector('.boardbar select') as HTMLSelectElement)?.value === String(v),
      before.version + 2,
      { timeout: 10000 },
    )
    assert.deepEqual(await getGraph(), { ...before, version: before.version + 2 })
    console.log('审批前无写入、确认同步、撤回比对通过', before.nodes.length, after.nodes.length)
  }
} finally {
  await browser.close()
}
