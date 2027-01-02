import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { withAgy } from './desktop-agy.mjs'

// One synthetic brief, no canned screens, interactions, review or API responses.
const brief =
  '请设计「出行手账」手机应用。旅程 07 为青岚湖半日徒步，天气晴 26°C。09:20 从南门经杉林桥到观景台，3.6 公里约 75 分钟。首屏只提供「路线详情」和「我的收藏」两个独立入口，用「未收藏」或「已收藏」显示当前状态。在路线详情用内联静态 SVG 配合文字呈现真实可读的路迹和站点，显示当日时间、天气、里程、时长和「收藏路线」按钮。最初未收藏，收藏后返回首屏，状态同步，再进我的收藏能看到此路线，在这里可点「取消收藏」，返回后两页同步。子页均可返回首屏，不增加更多页面。保持清晰主次与精致排版，避免框套框。只用上述演示数据，不定位，不发请求。'
const timeout = 40 * 60000
// A single board can require multiple scripted journeys, fresh image
// reviews and a repair. Application errors still stop the run immediately.
const boardTimeout = 80 * 60000

await withAgy('regression', async ({ page, act, click, note, shot, check }) => {
  const until = async (selector, budget = timeout) => {
    const err = '.empty-stage .problem,.stream-bar.problem,dialog[open] .problem'
    await page
      .locator(selector + ',' + err)
      .first()
      .waitFor({ timeout: budget })
    const failed = page.locator(err).first()
    if (await failed.isVisible()) throw Error((await failed.innerText()).slice(0, 300))
    await check()
  }
  const snapshot = async () => {
    await click('save-now')
    return page.evaluate(() =>
      window.studioWorkspace
        .load()
        .data.entries.map((e) => JSON.parse(e))
        .find((x) => x.project.live),
    )
  }
  const variants = async (label, id) => {
    const step = '[aria-current="step"][data-act="visit:' + id + '"]'
    await until(step)
    await until('article.variant [data-act="pick:0"]:enabled')
    await shot(label)
    const entry = await snapshot()
    const batch = id === 'style' ? entry.first : entry.state.series[id]
    assert.equal(entry.state.at, id)
    assert.equal(batch.variants.length, 3)
    const reports = batch.variants.map((v) => v.screen)
    assert.ok(
      reports.every((s) => s?.revise === false && s.evidence?.trim().length >= 6),
      '没有完整的实图验收结果',
    )
    const last = batch.reviews[0].at(-1)
    assert.equal(last?.checks.length, 3)
    assert.equal(last.redraw.length, 0)
    assert.ok(last.checks.every((c) => !c.similarLayout && !c.similarStyle))
    assert.ok(!last.local?.hits.length)
    await click('review')
    const audit = page.locator('dialog[open] .audit-log')
    await audit.waitFor()
    const comparison = audit.locator('.audit').first()
    assert.equal(await comparison.locator('.record').count(), last.checks.length)
    assert.ok((await comparison.locator('.audit-head').innerText()).includes('3 对通过'))
    if (id !== 'style')
      assert.ok((await page.locator('dialog[open]').innerText()).includes('核对排版与操作位置'))
    await shot(label + '-review')
    await page.keyboard.press('Escape')
    await audit.waitFor({ state: 'hidden' })
    const inputs = await page
      .locator('article.variant iframe')
      .evaluateAll((frames) => frames.map((f) => f.getAttribute('srcdoc')))
    assert.equal(inputs.length, 3)
    const hashes = inputs.map((s) => createHash('sha256').update(s).digest('hex'))
    assert.equal(new Set(hashes).size, 3)
    note('verified', { label, hashes, checks: last.checks.length, passes: batch.reviews[0].length })
    return batch.variants
  }
  await page.fill('#idea', brief)
  await shot('02-brief')
  await click('start')
  await click('live')
  await variants('03-styles', 'style')
  // A narrow palette once intercepted clicks intended for a single redraw.
  // Exercise the real controls without replacing the style used by this flow.
  const viewport = page.viewportSize()
  assert.ok(viewport)
  for (const width of [320, 390, 756]) {
    await page.setViewportSize({ width, height: 844 })
    await act('switch:1').waitFor()
    const inView = await page.locator('.steps [aria-current="step"]').evaluate((item) => {
      const path = item.closest('.steps')?.getBoundingClientRect()
      const rect = item.getBoundingClientRect()
      return path && rect.left >= path.left && rect.right <= path.right
    })
    assert.ok(inView, '当前设计步骤在小窗口中被截断')
    for (const id of ['palette:0', 'redraw:0', 'enlarge:0']) {
      const button = act(id)
      await button.click({ trial: true, timeout: 10000 })
      const target = await button.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return {
          name: center?.closest('button')?.getAttribute('data-act'),
          width: rect.width,
          height: rect.height,
        }
      })
      assert.equal(target.name, id)
      assert.ok(target.width >= 44 && target.height >= 44)
      note('narrow-control', { viewport: width, ...target })
    }
    if (width === 390) await shot('03-styles-narrow')
  }
  await page.setViewportSize(viewport)
  await click('pick:0')
  const first = await variants('04-first', 'first')
  const index = first.findIndex((v) =>
    ['路线详情', '我的收藏'].every((name) => v.actions.some((a) => a.suggestedTargetTitle === name)),
  )
  assert.ok(index >= 0, '没有满足两个指定入口的首屏')
  await click('pick:' + index)
  const branch = page.locator('dialog[open] .branch-link').filter({ hasText: '路线详情' }).first()
  const ref = await branch.getAttribute('data-act')
  assert.ok(ref?.startsWith('visit:'))
  await branch.click()
  await variants('05-route', ref.slice('visit:'.length))
  await click('pick:0')
  await page.locator('dialog[open] [data-act="delegate"]').click()
  await click('auto')
  await until('dialog[open] [data-act="compose"]')
  assert.ok(await page.isChecked('#inspect-copy'))
  assert.ok(await page.isChecked('#link-actions'))
  await shot('06-choices')
  await click('compose')
  await until('[data-act="approve-board"],#root.board .paper', boardTimeout)
  if (await act('approve-board').isVisible()) {
    await shot('07-proposals')
    await click('approve-board')
    await until('#root.board .paper', boardTimeout)
  }
  await click('fitall')
  await shot('08-flow')
  const { state } = await snapshot()
  const { interaction, reviewed } = state.consistency
  assert.ok(reviewed && interaction.inspected && interaction.verified.length)
  const { nodes } = state.graph
  assert.equal(nodes.length, 3)
  const route = nodes.find((n) => n.title === '路线详情')
  const link = nodes[0].actions.find((a) => a.targetNodeId === route.id)
  assert.match(route.htmlFragment, /<svg\b/i)
  assert.ok(link)
  const favorites = nodes.find((n) => n.title === '我的收藏')
  const list = nodes[0].actions.find((a) => a.targetNodeId === favorites.id)
  assert.ok(list)
  // Independently replay a round trip in the UI. Neither the model's own
  // tests nor a transient success toast prove that the home view updated.
  const player = page.frameLocator('.prototype-player iframe[data-ready]')
  const visit = async (n) => {
    await page.locator('.prototype-player header b').filter({ hasText: n.title }).waitFor()
    await page.locator('.prototype-player iframe[data-ready="' + (nodes.indexOf(n) + 1) + '"]').waitFor()
    assert.equal(await page.locator('.prototype-player[data-problem]').count(), 0)
  }
  const press = async (button) => {
    await button.click()
    assert.equal(await page.locator('.prototype-player[data-problem]').count(), 0)
  }
  const stateOfHome = async (expected, label) => {
    await visit(nodes[0])
    const copy = (await player.locator('body').innerText()).replace(/\s/g, '')
    assert.ok(copy.includes(expected), '首页没有显示' + expected)
    assert.ok(!copy.includes(expected === '已收藏' ? '未收藏' : '已收藏'), '同一页面的收藏状态冲突')
    note('home-state', { expected })
    await shot(label)
  }
  const back = async (n) => {
    const action = n.actions.find((a) => a.kind === 'back')
    await press(
      action ? player.locator('[data-action="' + action.actionId + '"]') : page.locator('.player-back'),
    )
  }
  await click('play')
  await stateOfHome('未收藏', '09-home')
  await press(player.locator('[data-action="' + link.actionId + '"]'))
  await visit(route)
  await shot('10-preview')
  await press(player.getByRole('button', { name: /收藏路线|加入收藏|^收藏$/ }))
  await shot('11-added')
  await back(route)
  await stateOfHome('已收藏', '12-returned')
  await press(player.locator('[data-action="' + list.actionId + '"]'))
  await visit(favorites)
  assert.match(await player.locator('body').innerText(), /青岚湖/)
  await shot('13-favorites')
  await press(player.getByRole('button', { name: /取消收藏|移出收藏|移除收藏/ }))
  await shot('14-removed')
  await back(favorites)
  await stateOfHome('未收藏', '15-synced')
  await page.click('.player-close')
  note('panorama', { pages: nodes.length, verified: interaction.verified, repairs: interaction.repairs })

  // Exercise both input routes while the editor is still open. Saving the
  // project or closing the window would mask a missed autosave notification.
  await page.locator('.paper .node').first().click()
  const edit = page.locator('dialog[open].page-editor')
  await edit.locator('#layers .layer[title^="文本"]').first().click()
  const title = edit.locator('#props textarea').first()
  const original = await title.inputValue()
  const replacement = original === '徒步手账' ? '徒步笔记' : '徒步手账'
  const surface = edit.locator('.editor-hit')
  const checkpoint = async (step, changed) => {
    assert.equal(await title.inputValue(), changed ? replacement : original)
    assert.equal(await act('edit-undo').isEnabled(), changed)
    assert.equal(await act('edit-redo').isEnabled(), !changed)
    await page.waitForFunction(
      ({ changed, replacement }) => {
        const saved = window.studioWorkspace.load().data.entries.map((s) => JSON.parse(s))
        const draft = saved.find((s) => s.project.live)?.state.editorDraft
        if (!draft || draft.undo.length !== Number(changed) || draft.redo.length !== Number(!changed))
          return false
        const layer = draft.layers.find((v) => v.idx === draft.idx)
        return changed ? layer?.text[0] === replacement : !layer
      },
      { changed, replacement },
      { polling: 250, timeout: 12000 },
    )
    note('draft-on-disk', { step, changed, undo: Number(changed), redo: Number(!changed) })
  }
  await title.fill(replacement)
  await checkpoint('edit', true)
  await click('edit-undo')
  await checkpoint('undo', false)
  await click('edit-redo')
  await checkpoint('redo', true)
  await shot('16-redone')
  await surface.press('ControlOrMeta+z')
  await checkpoint('shortcut-undo', false)
  await surface.press('ControlOrMeta+Shift+z')
  await checkpoint('shortcut-redo', true)
  await shot('17-redone-shortcut')
  await page.keyboard.press('Escape')
  await edit.waitFor({ state: 'hidden' })
})
