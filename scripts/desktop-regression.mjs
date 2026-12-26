// Run with node --import tsx after building. New desktop profile, loopback AI
// fixture and real Electron IPC. Never require a personal CLI or API account.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, dirname, resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright'
import { schemas } from '../shared/contracts.ts'
import { mock } from '../server/harness/mock.adapter.ts'

const executablePath = process.argv[2] && resolve(process.argv[2])
const root = mkdtempSync(join(tmpdir(), 'protoflow-check-'))
async function endpoint(intercept) {
  const requests = []
  const server = createServer(async (request, response) => {
    try {
      let raw = ''
      for await (const chunk of request) raw += chunk
      const { messages } = JSON.parse(raw)
      const system = messages.find((m) => m.role === 'system').content
      const user = messages.find((m) => m.role === 'user').content
      const prompt = typeof user === 'string' ? user : user.find((m) => m.type === 'text').text
      const schema = Object.keys(schemas).find((key) => system.includes(JSON.stringify(schemas[key])))
      const images = Array.isArray(user) ? user.filter((m) => m.type === 'image_url') : []
      const data = JSON.parse(prompt.split('素材 JSON\n')[1].split('\n上次输出不合规')[0])
      const record = { schema, data, images }
      requests.push(record)
      const reply = (await intercept?.(record)) ?? (await mock.run({ schema, prompt, images: [] }))
      if (reply.httpError) {
        response.writeHead(reply.httpError, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'rate limit', code: 'rate_limit_exceeded' } }))
        return
      }
      const chunk = (delta, finish_reason = null) =>
        'data: ' +
        JSON.stringify({
          id: 'test',
          object: 'chat.completion.chunk',
          model: 'local',
          created: 1,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n'
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(
        chunk({ role: 'assistant', content: JSON.stringify(reply) }) + chunk({}, 'stop') + 'data: [DONE]\n\n',
      )
    } catch (error) {
      console.error('Loopback fixture failed', error)
      response.writeHead(500).end()
    }
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
    requests,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}

async function desktop(name, scenario) {
  const profile = join(root, name)
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : ['.']),
      '--use-mock-keychain',
      '--password-store=basic',
      '--user-data-dir=' + profile,
    ],
    env: { ...process.env, PATH: dirname(process.execPath), TMPDIR: root, TMP: root, TEMP: root },
  })
  try {
    const page = await app.firstWindow({ timeout: 20000 })
    if (name === 'switch')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 720))
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // firstWindow resolves at construction, before the first navigation.
    await page.locator('.connect:visible').first().waitFor()
    await page.waitForLoadState('load')
    const act = (action) => page.locator('[data-act="' + action + '"]:visible').first()
    const click = (action) => act(action).click()
    async function connect(service) {
      const scanned = page.waitForResponse('**/api/studio/scan')
      await page.locator('.connect:visible').first().click()
      await scanned
      await click('custom')
      if (await page.locator('#prefetch-opt').count())
        assert.equal(await page.locator('#prefetch-opt').isChecked(), false)
      await page.fill('[name=baseUrl]', service.url)
      await page.fill('[name=apiKey]', 'test-only')
      await page.fill('[name=model]', 'test')
      await page.click('#provider button[type=submit]')
      await page.waitForSelector('dialog[open]', { state: 'hidden' })
    }
    async function create(title, brand = true) {
      await page.fill('#idea', '设计「' + title + '」')
      if (brand) {
        await click('style')
        await click('stylemode:1')
      }
      await click('start')
      await click('live')
      await page.locator('#note').waitFor()
      return new URL(page.url()).hash.slice(1)
    }
    const entries = () =>
      page.evaluate(() =>
        window.studioWorkspace
          .load()
          .data.entries.map((item) => JSON.parse(item))
          .filter((e) => e.project.live),
      )
    try {
      await scenario({ page, profile, act, click, connect, create, entries })
      assert.deepEqual(errors, [])
    } catch (error) {
      console.error(
        'Desktop state',
        await page
          .locator('body')
          .innerText()
          .then((text) => text.slice(-380)),
        errors,
      )
      throw error
    }
  } finally {
    await app.close()
  }
}

async function checkOwnership() {
  const hold = Promise.withResolvers()
  const started = Promise.withResolvers()
  const api = await endpoint(async ({ schema, data }) => {
    if (schema === 'visual-recipes' && data.brief.includes('项目甲')) {
      started.resolve()
      await hold.promise
    }
  })
  let first, second
  try {
    await desktop('switch', async ({ page, act, click, connect, create, entries }) => {
      await connect(api)
      second = await create('项目乙')
      await act('pick:0').waitFor()
      await page.fill('#note', '乙的原始草稿')
      await click('save-now')
      await click('home')
      first = await create('项目甲')
      await Promise.race([started.promise, page.waitForTimeout(15000).then(() => assert.fail('未开始规划'))])
      await click('projects')
      await click('open:' + second)
      await page.waitForFunction((id) => location.hash === '#' + id, second)
      hold.resolve()
      await page.waitForFunction(
        (id) =>
          window.studioWorkspace
            .load()
            .data.entries.map((s) => JSON.parse(s))
            .find((e) => e.project.id === id)?.first.variants.length > 0,
        first,
      )
      assert.equal(await page.inputValue('#note'), '乙的原始草稿')
      await page.fill('#note', '乙的更新草稿')
      await click('save-now')
      assert.equal((await entries()).length, 2)
    })
    let source
    await desktop('switch', async ({ entries, profile }) => {
      const all = await entries()
      assert.equal(all.length, 2)
      const a = all.find((e) => e.project.id === first)
      const b = all.find((e) => e.project.id === second)
      assert.ok(a && b && a.key !== b.key)
      assert.equal(a.state.draft, '')
      assert.equal(b.state.draft, '乙的更新草稿')
      assert.equal(a.first.variants.length, 3)
      assert.equal(b.first.variants.length, 3)
      assert.notEqual(a.first.variants[0].ref, b.first.variants[0].ref)
      source = join(profile, 'workspace', 'projects', a.key, 'project.json')
    })
    writeFileSync(source, '{"')
    await desktop('switch', async ({ page, entries, click }) => {
      await page.getByText('部分存档已隔离').waitFor()
      await click('hide')
      assert.deepEqual(
        (await entries()).map((e) => e.project.id),
        [second],
      )
      await page.fill('#note', '健康项目仍可保存')
      await click('save-now')
      assert.equal((await entries())[0].state.draft, '健康项目仍可保存')
    })
    assert.equal(readFileSync(source, 'utf8'), '{"')
    console.log(
      'Desktop: delayed project completion, independent drafts, restart and damage isolation passed',
    )
  } finally {
    hold.resolve()
    api.close()
  }
}

const testImage = {
  name: 'synthetic.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
}
async function sendImage(page, click, text) {
  await page.setInputFiles('#attach', testImage)
  await page.locator('.file-pill').waitFor()
  await page.fill('#note', text)
  await click('send')
}
async function checkProviderSwitch() {
  const hold = Promise.withResolvers()
  const holdA = Promise.withResolvers()
  const a = await endpoint(async ({ data }) => {
    if (data.userRequest?.includes('A-ONLY')) await holdA.promise
  })
  const b = await endpoint(async ({ schema }) => {
    if (schema !== 'probe') await hold.promise
  })
  try {
    await desktop('provider', async ({ page, profile, connect, create, act, click, entries }) => {
      await connect(a)
      await create('切换服务')
      await act('pick:0').waitFor()
      const status = () => page.evaluate(async () => (await fetch('/api/studio/status')).json())
      const sessionA = (await status()).connectionId
      const nextJob = page.waitForResponse('**/explore/generate')
      await sendImage(page, click, 'A-ONLY')
      const submitted = await nextJob
      const job = await submitted.json()
      const project = new URL(submitted.url()).pathname.replace('/explore/generate', '')
      const file = join(profile, 'workspace', 'projects', project.split('/').at(-1), 'project.json')
      const persisted = () => JSON.parse(readFileSync(file, 'utf8')).job
      for (let i = 0; i < 100 && !a.requests.some((r) => r.data.userRequest); i++)
        await page.waitForTimeout(50)
      assert.equal(a.requests.at(-1).images.length, 1)
      assert.equal(persisted().id, job.id)
      assert.equal(persisted().status, 'running')
      await connect(b)
      assert.notEqual((await status()).connectionId, sessionA)
      assert.equal(persisted().status, 'cancelled')
      holdA.resolve()
      await page.locator('.note-status').filter({ hasText: '已停止生成' }).first().waitFor()
      const post = (url, old) =>
        page.evaluate(
          async ([url, old]) =>
            (
              await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-ProtoFlow-Connection': old },
                body: '{}',
              })
            ).status,
          [url, old],
        )
      assert.equal(await post(submitted.url(), sessionA), 409)
      await page.waitForTimeout(950)
      assert.deepEqual(
        b.requests.map((r) => [r.schema, r.images.length]),
        [['probe', 0]],
      )
      assert.ok(!JSON.stringify(b.requests).includes('A-ONLY'))
      assert.equal(await act('stop-stream').count(), 0)
      await click('save-now')
      assert.equal((await entries())[0].state.pending, undefined)
      const newJob = page.waitForResponse('**/explore/generate')
      await click('next')
      const jobB = await (await newJob).json()
      await page.locator('.connect:visible').first().click()
      await click('disconnect')
      await act('connect:codex-cli').waitFor()
      assert.equal(persisted().id, jobB.id)
      assert.equal(persisted().status, 'cancelled')
      assert.equal(await post(project + '/jobs/' + jobB.id + '/cancel', sessionA), 200)
      const before = b.requests.length
      hold.resolve()
      await page.waitForTimeout(1200)
      assert.equal(b.requests.length, before)
      assert.equal(await act('stop-stream').count(), 0)
      assert.equal((await status()).settings.defaultAdapter, null)
    })
    console.log(
      'Desktop: A → B with a paused image request, stale session, disconnect and late cancel passed',
    )
  } finally {
    hold.resolve()
    holdA.resolve()
    a.close()
    b.close()
  }
}

async function checkPrefetch() {
  const hold = Promise.withResolvers()
  let limited = false
  const api = await endpoint(async () => {
    if (limited) {
      await hold.promise
      return { httpError: 429 }
    }
  })
  try {
    await desktop('idle', async ({ page, create, connect, act, click, entries }) => {
      await connect(api)
      await create('预备测试')
      await act('pick:0').waitFor()
      await sendImage(page, click, 'MANUAL-ONLY')
      await page.locator('.note-status.applied').waitFor()
      assert.ok(api.requests.some((r) => r.images.length && r.data.userRequest === 'MANUAL-ONLY'))
      const manual = api.requests.length
      await page.waitForTimeout(5800)
      assert.equal(api.requests.length, manual, '预备必须默认关闭')
      await page.locator('.connect:visible').first().click()
      const option = page.locator('#prefetch-opt')
      await option.waitFor()
      assert.equal(await option.isChecked(), false)
      await option.check()
      limited = true
      await page.keyboard.press('Escape')
      await page.locator('.prefetch-state').getByText('预备中', { exact: false }).waitFor()
      for (let i = 0; i < 80 && api.requests.length <= manual; i++) await page.waitForTimeout(50)
      assert.equal(api.requests.length, manual + 1)
      assert.equal(api.requests.at(-1).images.length, 0)
      assert.ok(!JSON.stringify(api.requests.at(-1)).includes('MANUAL-ONLY'))
      await click('next')
      await act('stop-stream').waitFor()
      hold.resolve()
      await page.locator('.stream-bar[role=alert]').filter({ hasText: '429' }).waitFor()
      assert.equal(await act('stop-stream').count(), 0)
      await click('save-now')
      assert.equal((await entries())[0].state.pending, undefined)
      limited = false
      await click('more')
      await act('pick:6').waitFor()
    })
    console.log('Desktop: opt-in idle request without chat or images, promotion, 429 and retry passed')
  } finally {
    hold.resolve()
    api.close()
  }
}

async function checkReviewGate() {
  const hold = Promise.withResolvers()
  const restart = Promise.withResolvers()
  const paused = Promise.withResolvers()
  let mode = 'collision',
    count = 0
  const api = await endpoint(async ({ schema, data, images }) => {
    if (schema !== 'visual-review') return
    count++
    // Only inspect this test's synthetic screenshot, under its private temp
    // directory. The stub verifies the bytes and uses the filename as oracle.
    const files = readdirSync(root)
      .filter((name) => name.startsWith('protoflow-review-'))
      .flatMap((name) =>
        readdirSync(join(root, name))
          .filter((file) => /^\d{6}\.png$/.test(file))
          .map((file) => join(root, name, file)),
      )
    assert.equal(images.length, 1)
    const dataUrl = images[0].image_url.url
    const sheet = files.find((path) => dataUrl.endsWith(readFileSync(path, 'base64')))
    assert.ok(sheet, '未收到本轮实图')
    if (mode === 'error') return { httpError: 429 }
    if (count === 1) await hold.promise
    if (mode === 'pause') {
      paused.resolve()
      await restart.promise
    }
    return {
      imageCode: mode === 'invalid' ? '000000' : basename(sheet, '.png'),
      checks: data.pairs.map((pair) => ({
        pair,
        similarStyle: count === 1 && pair === 'A/B',
        similarLayout: false,
        evidence: '隔离环境的判重回归对照',
      })),
    }
  })
  try {
    await desktop('review', async ({ create, connect, page, click, act, entries }) => {
      await connect(api)
      await create('看图验收', false)
      await act('enlarge-stream:A').waitFor()
      await page.locator('.stream-count').filter({ hasText: '3/3' }).waitFor()
      assert.equal(await act('pick:0').count(), 0)
      hold.resolve()
      await act('pick:0').waitFor()
      assert.equal(count, 2)
      assert.deepEqual(
        api.requests.filter((r) => r.schema === 'visual-replacement').map((r) => r.data.key),
        ['B'],
      )
      await click('save-now')
      const accepted = (await entries())[0].first
      assert.equal(accepted.variants.length, 3)
      assert.equal(accepted.reviews[0].at(-1).checks.length, 3)
      assert.deepEqual(accepted.reviews[0].at(-1).redraw, [])
      // A fresh project keeps the synthetic replacement independent of the
      // fixed fixture sequence used to verify three successive complete rounds.
      await click('home')
      mode = 'success'
      await create('三轮对照', false)
      await act('pick:0').waitFor()
      await click('save-now')
      const baseline = (await entries()).find((e) => e.project.desc.includes('三轮对照')).first
      mode = 'error'
      await click('next')
      await page.locator('.stream-bar[role=alert]').filter({ hasText: '429' }).waitFor()
      assert.equal(await act('pick:3').count(), 0)
      mode = 'invalid'
      await click('more')
      await page.locator('.stream-bar[role=alert]').filter({ hasText: '图编号' }).waitFor()
      await click('save-now')
      assert.deepEqual((await entries()).find((e) => e.project.desc.includes('三轮对照')).first, baseline)
      mode = 'success'
      await click('more')
      await act('pick:3').waitFor()
      await click('next')
      await act('pick:6').waitFor()
      await click('save-now')
      const first = (await entries()).find((e) => e.project.desc.includes('三轮对照')).first
      assert.deepEqual(
        first.reviews.map((r) => r.at(-1).checks.length),
        [3, 12, 21],
      )
      assert.equal(first.variants.length, 9)
      await click('home')
      mode = 'pause'
      await create('复核中断', false)
      await Promise.race([paused.promise, page.waitForTimeout(30000).then(() => assert.fail('未进入复核'))])
      await page.locator('.stream-count').filter({ hasText: '3/3' }).waitFor()
      await click('save-now')
    })
    restart.resolve()
    const calls = api.requests.length
    await desktop('review', async ({ page, act, entries, profile }) => {
      await act('more').waitFor()
      assert.equal(await act('stop-stream').count(), 0)
      assert.equal(await act('pick:0').count(), 0)
      const old = (await entries()).find((e) => e.project.desc.includes('复核中断'))
      const source = join(profile, 'workspace', 'projects', old.key, 'project.json')
      const stored = JSON.parse(readFileSync(source, 'utf8'))
      assert.equal(stored.rounds.at(-1).reviewState, 'failed')
      assert.equal(stored.rounds.at(-1).complete, false)
      assert.equal(stored.job.status, 'error')
      assert.equal(api.requests.length, calls)
      assert.equal(await page.locator('.connect:visible').first().innerText(), '连接')
    })
    console.log(
      'Desktop: preview gate, automatic redraw, 429, wrong image code, 3/12/21 pairs and review interruption passed',
    )
  } finally {
    hold.resolve()
    restart.resolve()
    api.close()
  }
}

try {
  await checkReviewGate()
  await checkOwnership()
  await checkProviderSwitch()
  await checkPrefetch()
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
