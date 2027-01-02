// Run with node --import tsx after building. New desktop profile, loopback AI
// fixture and real Electron IPC. Never require a personal CLI or API account.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, dirname, resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { launchRenderer } from '../server/harness/renderer.ts'
import { _electron } from 'playwright'
import { schemas } from '../shared/contracts.ts'
import { mock } from '../server/harness/mock.adapter.ts'

const executablePath = process.argv[2] && resolve(process.argv[2])
const root = mkdtempSync(join(tmpdir(), 'protoflow-check-'))
function fixtureSheet(images, prefix) {
  // Only inspect this test's synthetic screenshot, under its private temp
  // directory. The stub verifies the bytes and uses the filename as oracle.
  const namePattern = prefix === 'protoflow-avoid-' ? /^\d+\.png$/ : /^\d{6}\.png$/
  const files = readdirSync(root)
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) =>
      readdirSync(join(root, name))
        .filter((file) => namePattern.test(file))
        .map((file) => join(root, name, file)),
    )
  assert.equal(images.length, 1)
  const dataUrl = images[0].image_url.url
  const sheet = files.find((path) => dataUrl === 'data:image/png;base64,' + readFileSync(path, 'base64'))
  assert.ok(sheet, '未收到本轮实图')
  return sheet
}

async function endpoint(intercept) {
  const requests = []
  const failures = []
  const server = createServer(async (request, response) => {
    try {
      let raw = ''
      for await (const chunk of request) raw += chunk
      const { messages } = JSON.parse(raw)
      const system = messages.find((m) => m.role === 'system').content
      const user = messages.find((m) => m.role === 'user').content
      const prompt = typeof user === 'string' ? user : user.find((m) => m.type === 'text').text
      const keys = /** @type {(keyof typeof schemas)[]} */ (Object.keys(schemas))
      const schema = keys.find((key) => system.includes(JSON.stringify(schemas[key])))
      assert.ok(schema, 'Missing expected schema')
      const images = Array.isArray(user) ? user.filter((m) => m.type === 'image_url') : []
      const data = JSON.parse(prompt.split('素材 JSON\n')[1].split('\n上次输出不合规')[0])
      // Check the bytes before the workflow removes its temporary files.
      // An avoidance sheet is generated locally. Never count a user upload
      // as one just because it has the same MIME type or image count.
      const avoidance = prompt.split('素材 JSON\n')[0].includes('附带 AVOID 图')
      if (avoidance) {
        assert.ok(['visual-recipes', 'visual-replacement', 'variant'].includes(schema))
        fixtureSheet(images, 'protoflow-avoid-')
      }
      const record = {
        schema,
        data,
        images,
        avoidance,
        retry: prompt.split('\n上次输出不合规')[1],
      }
      const inspection = schema === 'screen-review' || schema === 'visual-review'
      if (inspection) assert.deepEqual(Object.keys(data), [schema === 'screen-review' ? 'keys' : 'pairs'])
      requests.push(record)
      const override = await intercept?.(record)
      const reply =
        override ??
        (await mock.run({
          schema,
          prompt,
          images: inspection
            ? [fixtureSheet(images, schema === 'screen-review' ? 'protoflow-craft-' : 'protoflow-review-')]
            : [],
          agentId: 'fixture',
          instructions: system,
          step: () => {},
          settings: { defaultAdapter: 'mock', fallback: '', agentOverrides: {} },
        }))
      if (reply.httpError) {
        response.writeHead(reply.httpError, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'rate limit', code: 'rate_limit_exceeded' } }))
        return
      }
      const chunk = (delta, finish_reason = /** @type {string|null} */ (null)) =>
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
        chunk({ role: 'assistant', content: reply.raw ?? JSON.stringify(reply) }) +
          chunk({}, 'stop') +
          'data: [DONE]\n\n',
      )
    } catch (error) {
      failures.push(String(error))
      console.error('Loopback fixture failed', error)
      response.writeHead(500).end()
    }
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', () => ready(true)))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return {
    url: 'http://127.0.0.1:' + address.port + '/v1',
    requests,
    close() {
      server.closeAllConnections()
      server.close()
      assert.deepEqual(failures, [], 'Unexpected loopback model failures')
    },
  }
}

async function desktop(name, scenario) {
  const profile = join(root, name)
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : ['.']),
      '--protoflow-background-test',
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
    // Keep fixture windows identifiable in recordings and on a developer's
    // desktop. This label is confined to the runner, outside the product DOM.
    await page.evaluate(() => {
      document.title = 'ProtoFlow Studio · 本机回归测试（独立工作区）'
    })
    await page.addStyleTag({
      content: `html::after{content:"本机回归测试 · 模拟数据";position:fixed;bottom:4px;left:50%;
        transform:translateX(-50%);background:#582974;color:white;font:600 12px/22px system-ui;
        border-radius:5px;padding:0 10px;z-index:2147483647;pointer-events:none}`,
    })
    const act = (action) => page.locator('[data-act="' + action + '"]:visible').first()
    const click = (action) => act(action).click()
    async function connect(service) {
      const scanned = page.waitForResponse('**/api/studio/scan')
      await page.locator('.connect:visible').first().click()
      await scanned
      await page
        .locator('.design-skill')
        .filter({ hasText: 'cleverless-prototype-design + ui-ux-pro-max' })
        .waitFor()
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
      started.resolve(undefined)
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
      hold.resolve(undefined)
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
    hold.resolve(undefined)
    api.close()
  }
}

const testImage = {
  name: 'synthetic.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8Dwn+tE038AEX8EUhdUoKAAAAAASUVORK5CYII=',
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
      const file = join(profile, 'workspace', 'projects', project.split('/').at(-1) || '', 'project.json')
      const persisted = () => JSON.parse(readFileSync(file, 'utf8')).job
      for (let i = 0; i < 100 && !a.requests.some((r) => r.data.userRequest); i++)
        await page.waitForTimeout(50)
      assert.equal(a.requests.at(-1).images.length, 1)
      assert.equal(persisted().id, job.id)
      assert.equal(persisted().status, 'running')
      await connect(b)
      assert.notEqual((await status()).connectionId, sessionA)
      assert.equal(persisted().status, 'cancelled')
      holdA.resolve(undefined)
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
      hold.resolve(undefined)
      await page.waitForTimeout(1200)
      assert.equal(b.requests.length, before)
      assert.equal(await act('stop-stream').count(), 0)
      assert.equal((await status()).settings.defaultAdapter, null)
    })
    console.log(
      'Desktop: A → B with a paused image request, stale session, disconnect and late cancel passed',
    )
  } finally {
    hold.resolve(undefined)
    holdA.resolve(undefined)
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
      hold.resolve(undefined)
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
    hold.resolve(undefined)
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
    const sheet = fixtureSheet(images, 'protoflow-review-')
    if (mode === 'error') return { httpError: 429 }
    if (count === 1) await hold.promise
    if (mode === 'pause') {
      paused.resolve(undefined)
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
      const source = await create('看图验收', false)
      await act('enlarge-stream:A').waitFor()
      await page.locator('.stream-count').filter({ hasText: '3/3' }).waitFor()
      assert.equal(await act('pick:0').count(), 0)
      hold.resolve(undefined)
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
      assert.match(await act('review').textContent(), /3 对通过.*已重画 B/)
      await click('review')
      assert.doesNotMatch(await page.locator('dialog.report .modal-head').innerText(), /H 代表/)
      assert.match(await page.locator('.audit-head.unresolved').innerText(), /已重画 B/)
      await page.keyboard.press('Escape')
      const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-act'))
      await act('enlarge:1').focus()
      await page.keyboard.press('Enter')
      await page.locator('dialog .why').getByText('实图走查').waitFor()
      const spec = page.locator('dialog .detailtabs [data-act="palette:1"]')
      await spec.focus()
      await page.keyboard.press('Enter')
      assert.equal(await focused(), 'palette:1')
      assert.equal(await spec.getAttribute('aria-pressed'), 'true')
      await page.keyboard.press('ArrowLeft')
      assert.equal(await focused(), 'palette:0')
      await act('advance').focus()
      await page.keyboard.press('Enter')
      assert.equal(await focused(), 'advance')
      await page.keyboard.press('Enter')
      assert.equal(await focused(), 'prev')
      await page.keyboard.press('Escape')
      assert.equal(await focused(), 'enlarge:1')
      assert.ok(await page.locator('#note').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
      await click('home')
      mode = 'success'
      // The fake provider returns its first three designs again, marking
      // every pair distinct. The local check must veto the two reused screens.
      const offset = api.requests.length
      const other = await create('跨项目复用', false)
      await act('pick:0').waitFor()
      const next = api.requests.slice(offset)
      assert.deepEqual(
        next
          .filter((r) => r.schema === 'visual-replacement')
          .map((r) => r.data.key)
          .sort(),
        ['A', 'C'],
      )
      assert.ok(!JSON.stringify(next).includes('看图验收'))
      await click('review')
      await page.locator('dialog.report .audit').filter({ hasText: '本机 · 构图' }).first().waitFor()
      assert.match(await page.locator('dialog.report').innerText(), /其他项目的 3 版/)
      await page.keyboard.press('Escape')
      await click('home')
      // Trashed projects no longer participate in new comparisons.
      for (const id of [other, source]) {
        await page.locator('#cards [data-act="open:' + id + '"]').hover()
        await click('manage:' + id)
        await click('trash:' + id)
      }
      await create('三轮对照', false)
      await act('pick:0').waitFor()
      await click('save-now')
      const baseline = (await entries()).find((e) => e.project.desc.includes('三轮对照')).first
      assert.equal(baseline.reviews[0][0].local.workspaceScreens, 0)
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
    restart.resolve(undefined)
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
    hold.resolve(undefined)
    restart.resolve(undefined)
    api.close()
  }
}

async function checkReconciliation() {
  const service = await endpoint(({ schema, data }) => {
    if (schema === 'interactions') {
      const [first, ...children] = data.pages
      const target = Object.keys(first.texts).find((k) => first.texts[k] === '旅程 07')
      assert.ok(target)
      for (const page of children) {
        assert.equal(first.buttons.find((b) => b.to === page.id)?.label, page.title)
        assert.equal(page.buttons[0].to, first.id)
      }
      return {
        initial: [{ key: 'last', value: '旅程 07' }],
        bindings: [{ target, property: 'text', value: '{last}' }],
        events: children.map((p) => ({
          button: p.buttons[1].id,
          feedback: '已查看',
          steps: [{ op: 'set', key: 'last', value: '已读' + p.title }],
        })),
        tests: children.map((p) => ({
          name: '查看' + p.title + '并返回',
          clicks: [first.buttons.find((b) => b.to === p.id).id, p.buttons[1].id, p.buttons[0].id],
          target,
          contains: '已读' + p.title,
        })),
      }
    }
    if (schema !== 'variant') return
    const key = data.key || data.plan.variantKey
    const child = /进入的「([^」]+)」/.exec(data.prompt)?.[1]
    const destinations = data.key ? ['天气详情', '地图标记'] : ['路线详情', '我的收藏']
    const actions = child
      ? [
          { actionId: 'up', label: '回到列表', kind: 'back', stateDesc: '', suggestedTargetTitle: '' },
          {
            actionId: 'local',
            label: '查看说明',
            kind: 'inline-state',
            stateDesc: '已查看说明',
            suggestedTargetTitle: '',
          },
        ]
      : destinations.map((label, j) => ({
          actionId: j ? 'more' : 'detail',
          label,
          kind: 'navigate',
          stateDesc: '',
          suggestedTargetTitle: label,
        }))
    const title = child || (data.key ? '新旅程' : '旧旅程')
    // The fixture exercises branch ownership, never design quality. Give
    // independent controls distinct coordinates, including the next round.
    const layout = data.key
      ? 'justify-content:center;align-items:end'
      : {
          A: 'justify-content:flex-start;align-items:start',
          B: 'justify-content:space-between;align-items:center',
          C: 'justify-content:flex-end;align-items:end',
        }[key]
    const offset = data.userRequest ? 145 : 0
    const htmlFragment =
      '<div style="width:375px;height:706px;padding:' +
      (22 + offset) +
      'px 22px ' +
      (22 + offset) +
      'px;background:var(--canvas);color:var(--ink);display:flex;flex-direction:column;gap:16px;' +
      layout +
      '">' +
      '<h2>' +
      title +
      '</h2><p>' +
      (child === '天气详情' ? '目的地晴朗 26 度' : child === '地图标记' ? '已标记 3 处' : '旅程 07') +
      '</p>' +
      actions
        .map(
          (a) =>
            '<button style="height:46px;width:' +
            (data.key ? 210 : key === 'A' ? 316 : key === 'B' ? 236 : 148) +
            'px;padding:10px;border:0;background:var(--primary);color:var(--onPrimary)" data-action="' +
            a.actionId +
            '">' +
            a.label +
            '</button>',
        )
        .join('') +
      '</div>'
    return {
      ...(data.plan || {
        variantKey: key,
        title,
        recipe: { layoutSkeleton: '旅程时段', infoDimension: '天气变化', interactionModel: '打开天气' },
        designRationale: '按时段排列',
      }),
      htmlFragment,
      actions,
    }
  })
  try {
    await desktop('reconcile', async ({ page, act, click, connect, create, entries }) => {
      const inModal = (action) =>
        page
          .locator('dialog[open] [data-act="' + action + '"]')
          .first()
          .click()
      const snapshot = async () => {
        await click('save-now')
        return (await entries())[0].state
      }
      await connect(service)
      await create('出行手账')
      await click('pick:0')
      await page.locator('[aria-current="step"][data-act="visit:first"]').waitFor()
      await click('pick:0')
      await page.locator('dialog[open] .branch-link').filter({ hasText: '路线详情' }).click()
      await page.locator('[aria-current="step"] .step-label').filter({ hasText: '路线详情' }).waitFor()
      await act('pick:0').waitFor()
      await sendImage(page, click, 'OLD-ONLY 路线使用粗标题')
      await act('pick:3').waitFor()
      await click('pick:3')
      await inModal('visit:first')
      const prev = await snapshot()
      const oldId = prev.steps.first.children[0]
      assert.equal(prev.steps[oldId].selected, 3)
      assert.equal(prev.notes[0].stepId, oldId)
      assert.ok(prev.notes[0].img)
      await click('redraw:0')
      await act('confirm-redraw:0').waitFor()
      await inModal('hide')
      assert.equal((await snapshot()).steps.first.selectedRevision, prev.steps.first.selectedRevision)
      await click('redraw:0')
      await inModal('confirm-redraw:0')
      await page.locator('[data-act="pick:0"]:enabled').first().waitFor()
      await click('pick:0')
      await page.locator('dialog[open] .branch-link').filter({ hasText: '天气详情' }).waitFor()
      await inModal('hide')
      const next = await snapshot()
      assert.notEqual(next.steps.first.selectedRevision, prev.steps.first.selectedRevision)
      assert.equal(next.steps[oldId], undefined)
      assert.equal(next.series[oldId], undefined)
      assert.equal(next.notes.length, 0)
      assert.equal(next.archivedNotes[0].img, prev.notes[0].img)
      const [weather, map] = next.steps.first.children
      assert.deepEqual([next.steps[weather].name, next.steps[map].name], ['天气详情', '地图标记'])
      await click('rules')
      await page.locator('.checks input').first().uncheck()
      await click('applyrules')
      const since = service.requests.length
      await click('createboard')
      await click('auto')
      await act('compose').waitFor({ timeout: 60000 })
      const recent = service.requests.slice(since)
      assert.deepEqual(recent.find((r) => r.schema === 'studio-preferences')?.data.rules, [
        '唯一入口',
        '零孤立按钮',
      ])
      assert.ok(
        recent.every(
          (r) =>
            (['screen-review', 'visual-review'].includes(r.schema)
              ? r.images.length === 1
              : !r.images.length) && !JSON.stringify(r.data).includes('OLD-ONLY'),
        ),
      )
      await page.uncheck('#inspect-copy')
      assert.ok(await page.isChecked('#link-actions'))
      await click('compose')
      await act('play').waitFor()
      assert.deepEqual(service.requests.slice(since).find((r) => r.schema === 'interactions')?.data.rules, [
        '唯一入口',
        '零孤立按钮',
      ])
      const { graph, consistency } = await snapshot()
      assert.equal(consistency.interaction.verified.length, 2)
      assert.equal(consistency.interaction.repairs, 0)
      for (const a of graph.nodes[0].actions)
        assert.equal(graph.nodes.find((n) => n.id === a.targetNodeId)?.title, a.label)
      await click('play')
      const player = page.frameLocator('.prototype-player iframe')
      for (const [id, title, text] of [
        ['detail', '天气详情', '目的地晴朗 26 度'],
        ['more', '地图标记', '已标记 3 处'],
      ]) {
        await player.locator('[data-action="' + id + '"]').click()
        await player.getByText(text).waitFor()
        assert.equal(await page.locator('.prototype-player header b').textContent(), title)
        await player.locator('[data-action="local"]').click()
        await player.locator('[data-action="up"]').click()
        await player.getByText('已读' + title).waitFor()
        await player.locator('[data-action="detail"]').waitFor()
      }
      await page.click('.player-close')
      await click('study')
      await click('archive')
      const count = service.requests.length
      await click('import-note:0')
      assert.match(await page.inputValue('#note'), /OLD-ONLY/)
      await page.locator('.file-pill').waitFor()
      assert.equal(service.requests.length, count)
    })
    console.log(
      'Desktop: revision change, archived request isolation, automatic selection, both destinations and explicit back passed',
    )
  } finally {
    service.close()
  }
}

async function received(pending, label) {
  let timer
  try {
    await Promise.race([
      pending.promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Fixture did not receive ' + label)), 30000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
async function checkRequests() {
  const poison = 'SYNTHETIC-RAW-CONTENT-NOT-FOR-LOGS'
  const cancel = Promise.withResolvers()
  const cancelReceived = Promise.withResolvers()
  const quit = Promise.withResolvers()
  const quitReceived = Promise.withResolvers()
  let failing = true
  const api = await endpoint(async ({ data }) => {
    if (failing && data.userRequest?.startsWith('BROKEN')) return { raw: '{' + poison + '}' }
    if (data.userRequest?.startsWith('STOP-ME')) {
      cancelReceived.resolve(undefined)
      await cancel.promise
    }
    if (data.userRequest?.startsWith('PAUSE-ME')) {
      quitReceived.resolve(undefined)
      await quit.promise
    }
  })
  try {
    let id
    await desktop('requests', async ({ page, click, act, connect, entries, profile }) => {
      const note = async (text) => {
        await page.fill('#note', text)
        await click('send')
      }
      await connect(api)
      await page.locator('#cards article').first().hover()
      await click('manage:habit')
      await click('trash:habit')
      assert.equal(await page.locator('#cards article').count(), 0)
      const create = async () => {
        await page.fill('#idea', '设计「同名新项目」')
        await click('start')
        await click('live')
        await act('pick:0').waitFor()
        return new URL(page.url()).hash.slice(1)
      }
      await click('style')
      await click('stylemode:1')
      await page.setInputFiles('#attach', { ...testImage, name: 'broken.jpg', mimeType: 'image/jpeg' })
      await page.locator('.flash').filter({ hasText: '图片内容' }).waitFor()
      assert.equal(await page.locator('.file-pill').count(), 0)
      await page.setInputFiles('#attach', testImage)
      await page.locator('.file-pill').waitFor()
      await click('discard')
      assert.equal(await page.locator('.file-pill').count(), 0)
      await page.setInputFiles('#attach', testImage)
      await page.locator('.file-pill').waitFor()
      const first = await create()
      assert.ok(api.requests.some((r) => r.images.length === 1 && r.schema === 'visual-recipes'))
      await click('home')
      const cut = api.requests.length
      id = await create()
      assert.notEqual(id, first)
      assert.ok(
        api.requests
          .slice(cut)
          .every((r) =>
            ['screen-review', 'visual-review'].includes(r.schema) ? r.images.length === 1 : !r.images.length,
          ),
      )
      const saved = async () => {
        await click('save-now')
        const items = await entries()
        assert.equal(items.length, 2)
        return items.find((e) => e.project.id === id)
      }
      const record = await saved()
      const folder = join(profile, 'workspace', 'projects', record.key)
      const bad = api.requests.length
      await sendImage(page, click, 'BROKEN-ONE 蓝色')
      await page.locator('.note-status.err').waitFor()
      await note('BROKEN-TWO 红色')
      await page.locator('.note-status.err').nth(1).waitFor()
      assert.equal(api.requests.length - bad, 4)
      const failed = await saved()
      assert.equal(failed.state.notes[1].status, 'error')
      assert.ok(!JSON.stringify(failed).includes(poison))
      assert.ok(!JSON.stringify(api.requests).includes(poison))
      assert.ok(!(await page.locator('body').innerText()).includes(poison))
      for (const file of readdirSync(folder).filter((name) => /^(project|studio)\.json/.test(name))) {
        assert.ok(!readFileSync(join(folder, file), 'utf8').includes(poison))
      }
      assert.equal(JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8')).job.errorCode, 'MODEL_JSON')
      failing = false
      const retry = api.requests.length
      await click('retry-note:' + failed.state.notes[0].id)
      await page.locator('.note-status.applied').first().waitFor()
      const uploaded = api.requests[bad].images
      assert.equal(uploaded.length, 1)
      const retried = api.requests
        .slice(retry)
        .filter((r) => !['screen-review', 'visual-review'].includes(r.schema))
      assert.ok(retried.length >= 4)
      for (const r of retried) {
        assert.equal(r.data.userRequest, 'BROKEN-ONE 蓝色')
        assert.equal(r.avoidance, false)
        assert.deepEqual(r.images, uploaded)
      }
      await note('STOP-ME')
      await received(cancelReceived, 'stop request')
      await click('stop-stream')
      cancel.resolve(undefined)
      await page.locator('.note-status').filter({ hasText: '已停止生成' }).waitFor()
      const afterStop = api.requests.length
      await click('next')
      await act('pick:6').waitFor()
      const resumed = api.requests.slice(afterStop)
      assert.ok(
        resumed.some((r) => r.avoidance),
        '重复构图应触发本项目内的实图避让',
      )
      for (const r of resumed) {
        assert.ok(!r.images.some((item) => item.image_url.url === uploaded[0].image_url.url))
        if (['screen-review', 'visual-review'].includes(r.schema)) continue
        assert.equal(r.data.userRequest, 'BROKEN-ONE 蓝色')
        assert.equal(r.images.length, r.avoidance ? 1 : 0)
      }
      const turns = api.requests.length
      // Exercise history trimming through the UI with legible, distinct
      // design notes. Only the disposable loopback service receives these.
      const lines = ['SKILL.md', 'ui-ux-pro-max.md']
        .flatMap((file) =>
          readFileSync(join('skills', 'cleverless-prototype-design', file), 'utf8').split(/\r?\n/),
        )
        .filter((line) => line.startsWith('- '))
        .map((line) => line.slice(2).replace(/[*`]/g, ''))
      const feedback = [1, 2, 3].map((part) => {
        let note = '【长文本边界测试 · 设计规范摘录 ' + part + '】'
        while (lines.length && note.length + lines[0].length < 1180) note += '\n' + lines.shift()
        return note
      })
      assert.ok(feedback.every((text) => text.length <= 1200))
      assert.ok(feedback.join('').length > 3000)
      for (const [j, text] of [...feedback, '用白色'].entries()) {
        await note(text)
        await page
          .locator('.note-status.applied')
          .nth(j + 1)
          .waitFor()
      }
      const notes = api.requests
        .slice(turns)
        .filter((r) => !['screen-review', 'visual-review'].includes(r.schema))
      const lengths = notes.map((r) => r.data.userRequest.length)
      assert.ok(lengths.length >= 16 && Math.max(...lengths) <= 3000)
      assert.equal(notes.at(-1).data.userRequest, '用白色\n补充要求：' + feedback[2] + '；' + feedback[1])
      assert.equal((await saved()).state.notes.at(-1).trimmed, true)
      await note('PAUSE-ME')
      await received(quitReceived, 'pause request')
      const progress = (await saved()).state
      assert.equal(progress.pending.noteId, progress.notes.at(-1).id)
      assert.equal(progress.notes.at(-1).status, 'generating')
    })
    quit.resolve(undefined)
    const last = api.requests.length
    await desktop('requests', async ({ page, entries, click }) => {
      await page.locator('.note-status').filter({ hasText: '上次生成中断' }).waitFor()
      const saved = (await entries()).find((e) => e.project.id === id).state
      const row = page.locator('.note-item').filter({ hasText: 'PAUSE-ME' })
      await row.locator('[data-act^="retry-note:"]').waitFor()
      assert.equal(api.requests.length, last)
      await click('save-now')
      const restored = (await entries()).find((e) => e.project.id === id).state
      assert.equal(restored.pending, undefined)
      assert.equal(restored.notes.at(-1).status, 'interrupted')
      assert.equal(saved.notes.at(-1).id, restored.notes.at(-1).id)
      assert.equal(api.requests.length, last)
    })
    console.log(
      'Desktop: empty list, home image, duplicate brief, malformed reply isolation, exact retry, cancellation, long history and interrupted note recovery passed',
    )
  } finally {
    cancel.resolve(undefined)
    quit.resolve(undefined)
    api.close()
  }
}

async function checkOfflineRounds() {
  // The last "next" opens saved rounds only when the file runs without the desktop service.
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true })
    await page.goto(pathToFileURL(resolve('.local/desktop/ProtoFlow-Studio.html')).href)
    const button = (act) => page.locator('[data-act="' + act + '"]:visible').first()
    await button('side').click()
    await button('open:habit').click()
    await button('switch:2').click()
    await button('next').click()
    const dialog = page.locator('dialog[open]')
    assert.match(await dialog.locator('.modal-head').innerText(), /回看/)
    await button('round:0').click()
    await button('pick:0').waitFor()
    assert.equal(await dialog.count(), 0)
    assert.equal(await page.locator('.flash.visible').count(), 0)
  } finally {
    await browser.close()
  }
}

async function checkSample() {
  for (const index of [0, 1, 2]) {
    const name = 'sample-' + index
    const requested = []
    const watch = (page) =>
      page.on('request', (request) => {
        if (request.method() === 'POST' || request.url().endsWith('/api/studio/scan'))
          requested.push(new URL(request.url()).pathname)
      })
    await desktop(name, async ({ page, click, act }) => {
      watch(page)
      await click('account')
      const info = JSON.parse(await page.locator('#data').textContent()).buildInfo
      assert.equal(await page.textContent('#build-version'), 'ProtoFlow Studio ' + info.display)
      await page.keyboard.press('Escape')
      await click('open:habit')
      await act('pick:0').waitFor()
      const names = () => page.locator('article.variant h3').allTextContents()
      const styles = await names()
      assert.equal(styles.length, 3)
      await click('pick:' + index)
      await page.locator('[aria-current="step"][data-act="visit:first"]').waitFor()
      const first = await names()
      assert.equal(new Set([...styles, ...first]).size, 6)
      assert.equal(await page.locator('.redraw-btn').count(), 0)
      await click('delegate')
      assert.equal(await act('auto').count(), 0)
      await click('offline')
      await act('compose').waitFor()
      assert.match(await page.innerText('#modal'), /未调用模型/)
      await click('compose')
      await act('play').waitFor({ timeout: 12000 })
      assert.equal(await page.locator('.node').count(), 4)
      await click('save-now')
      const data = await page.evaluate(() => JSON.parse(window.studioWorkspace.load().data.entries[0]))
      assert.equal(data.state.graph.edges.length, 3)
      for (const key of ['first', 'record', 'timer', 'week']) {
        assert.equal(data.state.series[key].variants.length, 3)
        assert.equal(data.state.steps[key].selected, index)
      }
      await click('play')
      const player = page.frameLocator('.prototype-player iframe')
      const press = (id) => player.locator('[data-action="' + id + '"]').click()
      await press('record')
      await press('timer')
      await player.getByText('25:00').waitFor()
      const back = await player.locator('[data-action="back"]').evaluate((button) => {
        const rect = button.getBoundingClientRect()
        return { left: rect.left, width: rect.width, height: rect.height }
      })
      assert.ok(back.left < 50 && back.width >= 44 && back.height >= 44)
      await press('back')
      await player.locator('[data-action="timer"]').waitFor()
      await press('back')
      await press('week')
      await player.getByText('17 次').waitFor()
      await press('details')
      await page.locator('.prototype-player footer').filter({ hasText: '最近七天' }).waitFor()
    })
    if (index === 1)
      await desktop(name, async ({ page }) => {
        watch(page)
        await page.frameLocator('.prototype-player iframe').getByText('17 次').waitFor()
        assert.match(await page.innerText('.prototype-player footer'), /最近七天/)
        assert.equal(await page.locator('.node').count(), 4)
      })
    assert.deepEqual(requested, [])
  }
  console.log(
    'Desktop: all three offline themes, four pages, both branches, back and restored preview passed',
  )
}

async function checkSettings() {
  const api = await endpoint(undefined)
  let older, newer, edited
  try {
    await desktop('settings', async ({ page, click, act, connect, create, entries }) => {
      await connect(api)
      older = await create('甲项目')
      await act('pick:0').waitFor()
      assert.ok(
        api.requests.some((r) => r.schema === 'visual-recipes' && r.data.rules.includes('禁止 Emoji')),
      )
      await click('home')
      newer = await create('乙项目')
      await act('pick:0').waitFor()
      await click('home')
      const firstCard = () => page.locator('#cards .project-link').first().getAttribute('data-act')
      assert.equal(await firstCard(), 'open:' + newer)
      await click('open:' + older)
      await act('pick:0').waitFor()
      await click('home')
      await page.waitForSelector('#cards .project-link')
      assert.equal(await firstCard(), 'open:' + newer)
      await click('open:' + older)
      await click('rules')
      const rules = page.locator('.checks input')
      assert.equal(await rules.count(), 3)
      assert.ok((await rules.nth(1).isDisabled()) && (await rules.nth(2).isDisabled()))
      await rules.first().uncheck()
      await click('applyrules')
      const before = api.requests.length
      await click('next')
      await act('pick:3').waitFor()
      const planning = api.requests.slice(before).find((r) => r.schema === 'recipes')
      assert.ok(planning)
      assert.deepEqual(planning.data.rules, ['唯一入口', '零孤立按钮'])
      await click('save-now')
      const original = (await entries()).find((e) => e.project.id === older).first.variants[3].id
      const offset = api.requests.length
      const request = page.waitForResponse('**/explore/redraw')
      await click('redraw:3')
      assert.ok((await request).ok())
      await page.locator('[data-act="pick:3"]:enabled').first().waitFor()
      const redraw = api.requests.slice(offset).filter((r) => r.data.rules)
      assert.ok(redraw.length > 0)
      assert.ok(redraw.every((r) => !r.data.rules.includes('禁止 Emoji')))
      await click('save-now')
      const all = await entries()
      const entry = all.find((e) => e.project.id === older)
      assert.notEqual(entry.first.variants[3].id, original)
      edited = entry.project.updatedAt
      assert.deepEqual(entry.state.rules, [false, true, true])
      assert.ok(edited > all.find((e) => e.project.id === newer).project.updatedAt)
      assert.deepEqual(all.find((e) => e.project.id === newer).state.rules, [true, true, true])
      await click('home')
      await page.waitForSelector('#cards .project-link')
      assert.equal(await firstCard(), 'open:' + older)
    })
    await desktop('settings', async ({ page, click, entries }) => {
      assert.equal(
        await page.locator('#cards .project-link').first().getAttribute('data-act'),
        'open:' + older,
      )
      await click('open:' + older)
      await click('rules')
      assert.equal(await page.locator('.checks input').first().isChecked(), false)
      assert.equal((await entries()).find((e) => e.project.id === older).project.updatedAt, edited)
    })
    console.log('Desktop: saved rules applied to planning and redraw, recent edits sort and restore passed')
  } finally {
    api.close()
  }
}

try {
  if (!executablePath) await checkOfflineRounds()
  await checkSample()
  await checkSettings()
  await checkRequests()
  await checkReconciliation()
  await checkReviewGate()
  await checkOwnership()
  await checkProviderSwitch()
  await checkPrefetch()
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
