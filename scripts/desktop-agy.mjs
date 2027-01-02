// The public test entry points must use the same explicit connection as a user.
// Do not read a real workspace, configure an API, or fall back to the bundled example.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { _electron as electron } from 'playwright'

export async function withAgy(name, scenario) {
  const executablePath = process.argv[2] && resolve(process.argv[2])
  const root = resolve('.local', 'agy-evidence')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const output = mkdtempSync(join(root, name + '-'))
  const profile = mkdtempSync(join(tmpdir(), 'protoflow-agy-'))
  const recording = process.env.PROTOFLOW_RECORD === '1'
  const run = { started: new Date().toISOString(), passed: false, events: /** @type {unknown[]} */ ([]) }
  const note = (event, details = {}) => {
    const line = { at: new Date().toISOString(), event, ...details }
    console.log(JSON.stringify(line))
    run.events.push(line)
  }
  console.log('本机 agy 实测材料', output)
  let app, video
  let completed = false
  try {
    app = await electron.launch({
      executablePath,
      args: [
        ...(executablePath ? [] : ['.']),
        '--protoflow-background-test',
        '--use-mock-keychain',
        '--password-store=basic',
        '--user-data-dir=' + profile,
      ],
      timeout: 60000,
      // Long CLI waits can leave a large video encoding backlog on busy
      // machines. Capture the full timeline at low FPS and keep native stills.
      ...(recording ? { recordVideo: { dir: output, fps: 2, size: { width: 1152, height: 768 } } } : {}),
    })
    const page = await app.firstWindow({ timeout: 40000 })
    video = page.video()
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.locator('.connect:visible').first().waitFor()
    await page.setViewportSize({ width: 1440, height: 960 })
    if (!executablePath)
      assert.equal(
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
        false,
      )
    const shot = async (label) => {
      await page.waitForTimeout(recording ? 800 : 450)
      await page.screenshot({ path: join(output, label + '.png'), animations: 'disabled', scale: 'css' })
      note(label)
    }
    const act = (action) => page.locator('[data-act="' + action + '"]:visible').first()
    const click = async (action) => {
      await act(action).click()
      note('click', { action })
    }
    const status = async () =>
      page.evaluate(async () => {
        const r = await (await fetch('/api/studio/status')).json()
        return {
          engine: r.settings.defaultAdapter,
          session: !!r.connectionId,
          renderer: r.browser,
          design: r.design,
          build: JSON.parse(document.getElementById('data')?.textContent || '{}').buildInfo,
        }
      })
    const initial = await status()
    assert.equal(initial.engine, null)
    assert.equal(initial.session, false)
    assert.ok(initial.renderer, '请先安装截图组件')
    note('cold-start', initial)
    const scan = page.waitForResponse('**/api/studio/scan')
    await page.locator('.connect:visible').first().click()
    assert.ok((await scan).ok())
    const agy = act('connect:agy-cli')
    await agy.waitFor()
    assert.ok(await agy.isEnabled(), '未找到可用的本机 agy CLI')
    const probe = page.waitForResponse('**/api/studio/connect', { timeout: 165000 })
    await click('connect:agy-cli')
    const reply = await probe
    assert.equal(reply.request().postDataJSON().id, 'agy-cli')
    assert.ok(reply.ok(), 'agy 验证失败，终止实测')
    await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 165000 })
    const check = async () => {
      const s = await status()
      assert.equal(s.engine, 'agy-cli')
      assert.equal(s.session, true)
      assert.equal(s.design?.name, 'cleverless-prototype-design')
      assert.equal(s.design?.supplement?.name, 'ui-ux-pro-max')
      return s
    }
    note('connected', await check())
    await shot('01-connected')
    try {
      await scenario({ page, note, click, act, shot, check })
    } catch (e) {
      await shot('failed').catch(() => {})
      throw e
    }
    await check()
    assert.deepEqual(errors, [])
    completed = true
    note('assertions-passed')
  } finally {
    try {
      await app?.close()
      if (completed) {
        if (recording) {
          assert.ok(video, '未启动窗口录制')
          const bytes = statSync(await video.path()).size
          assert.ok(bytes > 0, '录屏文件为空')
          note('recorded', { bytes })
        }
        run.passed = true
        note('passed')
      }
    } finally {
      writeFileSync(join(output, 'run.json'), JSON.stringify(run, null, 2) + '\n', { mode: 0o600 })
      rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
    }
  }
}
