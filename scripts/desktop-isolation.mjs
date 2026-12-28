// Pass the *installed* executable, not the installer. No model or account needed.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, delimiter, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'protoflow-desktop-'))
const windows = process.platform === 'win32'
const bin = join(root, 'CLI with spaces')
const profile = join(root, 'profile')
const record = join(root, 'probes')
const releaseProbe = join(root, 'continue')
const executablePath = process.argv[2] && resolve(process.argv[2])
const entry = windows ? join(bin, 'node_modules/@openai/codex/bin/codex.js') : join(bin, 'codex')
mkdirSync(dirname(entry), { recursive: true })
if (windows) writeFileSync(join(bin, 'codex.cmd'), '@exit /b 1')
writeFileSync(
  entry,
  `#!/usr/bin/env node
const input = require('node:fs').readFileSync(0,'utf8')
if (!process.argv.includes('--output-schema') || !input.includes('ready')) process.exit(1)
require('node:fs').appendFileSync(${JSON.stringify(record)}, 'probe\\n')
const deadline=Date.now()+14000
while (!require('node:fs').existsSync(${JSON.stringify(releaseProbe)}) && Date.now()<deadline)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)
console.log(JSON.stringify({ type:'item.completed', item:{type:'agent_message',text:'{"status":"ready"}'} }))
`,
  { mode: 0o700 },
)

async function check(reopen) {
  const env = Object.fromEntries(
    Object.entries(process.env).flatMap(([k, v]) => (v === undefined ? [] : [[k, v]])),
  )
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
  env.PATH = [bin, dirname(process.execPath), process.env.PATH].join(delimiter)
  const app = await electron.launch({
    executablePath,
    env,
    args: [
      ...(executablePath ? [] : ['.']),
      '--protoflow-background-test',
      '--use-mock-keychain',
      '--password-store=basic',
      '--user-data-dir=' + profile,
    ],
    timeout: 30000,
  })
  try {
    const page = await app.firstWindow({ timeout: 20000 })
    const button = (name) =>
      name === 'engine'
        ? page.locator('.connect:visible').first()
        : page.locator('[data-act="' + name + '"]:visible').first()
    page.setDefaultTimeout(15000)
    await button('engine').waitFor()
    await page.waitForLoadState('load')
    const requests = []
    page.on('request', (req) => requests.push(new URL(req.url()).pathname))
    assert.equal(await page.title(), 'ProtoFlow Studio')
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
    const data = await page.locator('#data').textContent()
    assert.ok(data)
    const { collection, buildInfo } = JSON.parse(data)
    assert.deepEqual(Object.keys(collection), ['habit', 'habit-locked', 'record', 'timer', 'week'])
    assert.equal(
      new Set(Object.values(collection).flatMap((group) => group.variants.map((card) => card.id))).size,
      15,
    )
    for (const group of Object.values(collection)) assert.equal(group.variants.length, 3)
    assert.ok(buildInfo.display.includes(buildInfo.version))
    if (executablePath) assert.equal(await app.evaluate(({ app }) => app.getVersion()), buildInfo.version)
    if (process.env.GITHUB_SHA) assert.equal(buildInfo.commit, process.env.GITHUB_SHA)
    assert.equal(buildInfo.release, Boolean(process.env.PF_RELEASE_TAG))
    const api = (path, method = 'GET') =>
      page.evaluate(
        async ([p, m]) => {
          const response = await fetch('/api/' + p, {
            method: m,
            headers: {
              'content-type': 'application/json',
              'X-ProtoFlow-Connection': (await (await fetch('/api/studio/status')).json()).connectionId || '',
            },
            body: m === 'POST' ? '{}' : undefined,
          })
          return response.status
        },
        [path, method],
      )
    assert.equal((await fetch(new URL('/api/studio/scan', page.url()))).status, 403)
    assert.equal(await api('system/doctor'), 404)
    assert.equal(await api('projects', 'POST'), 409)
    assert.equal(await api('studio/decide', 'POST'), 409)
    assert.equal(await button('engine').innerText(), '连接')
    if (reopen) {
      assert.equal(new URL(page.url()).hash, '#habit')
      assert.equal(await page.locator('#note').inputValue(), '未发送的设计草稿')
      const state = await page.evaluate(() => JSON.parse(window.studioWorkspace.load().data.entries[0]).state)
      assert.equal(state.steps.style.selected, 1)
      assert.equal(state.at, 'first')
    }
    assert.equal(requests.includes('/api/studio/scan'), false)
    assert.equal(existsSync(record) ? readFileSync(record, 'utf8') : '', reopen ? 'probe\n' : '')
    const scanned = page.waitForResponse('**/api/studio/scan')
    await button('engine').click()
    const { settings, preferred, engines, browser } = await (await scanned).json()
    assert.equal(browser, true, '专用截图组件未打包或未安装')
    assert.equal(settings.defaultAdapter, null)
    assert.equal(preferred, reopen ? 'codex-cli' : null)
    assert.equal(engines['codex-cli'].available, true)
    const count = Object.entries(engines).filter(([id, e]) => id.endsWith('-cli') && e.available).length
    if (!reopen && count > 1) await button('connect:codex-cli').click()
    if (!reopen) {
      await page.waitForFunction(() =>
        document.querySelector('.connect span')?.textContent?.includes('验证中'),
      )
      await page.keyboard.press('Escape')
      await button('engine').click()
      assert.equal(await button('connect:codex-cli').isDisabled(), true)
      assert.equal(await button('connect:codex-cli').innerText(), '验证中')
      writeFileSync(releaseProbe, 'ok')
    }
    await page.waitForFunction(() => document.querySelector('.connect span')?.textContent === 'Codex')
    assert.equal(await page.locator('#modal[open]').count(), 0)
    assert.equal(await api('projects'), 200)
    assert.equal(readFileSync(record, 'utf8'), reopen ? 'probe\nprobe\n' : 'probe\n')
    if (!reopen) {
      await button('open:habit').click()
      await button('pick:1').click()
      await page.locator('#note').fill('未发送的设计草稿')
      // Intentionally quit inside the debounce window.
    } else {
      await button('engine').click()
      await button('disconnect').click()
      await button('connect:codex-cli').waitFor()
      assert.equal(await api('projects'), 409)
      assert.equal(await button('engine').innerText(), '连接')
      // Reproduce a session request arriving after its BrowserWindow was destroyed.
      // Keep just the test process alive until the request has been rejected.
      const late = await app.evaluate(async ({ app, BrowserWindow, session }) => {
        const prevent = (event) => event.preventDefault()
        app.on('before-quit', prevent)
        const win = BrowserWindow.getAllWindows()[0]
        const url = win.webContents.getURL()
        win.destroy()
        try {
          await session.fromPartition('studio').fetch(url)
          return 'unexpected response'
        } catch (e) {
          return win.isDestroyed() && /ERR_(?:ABORTED|BLOCKED_BY_CLIENT|FAILED)/.test(e.message)
        } finally {
          app.off('before-quit', prevent)
        }
      })
      assert.equal(late, true)
    }
    console.log(
      reopen
        ? 'Reopen, explicit one-click reconnect and disconnect passed'
        : 'Cold start, loopback isolation and CLI verification passed',
    )
  } finally {
    await app.close()
  }
}
try {
  if (executablePath) assert.ok(existsSync(executablePath))
  await check(false)
  await check(true)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
