import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { tools } from '../server/harness/discovery'
import { Cli } from '../server/harness/cli'
import { LocalCli } from '../server/harness/local-cli'
import { childEnv } from '../server/harness/environment'
import { resolveShell } from '../server/harness/renderer'
import { connectionId, inSession, replaceSession } from '../server/harness/session'
import { run } from '../server/harness/registry'
import { registerBackgroundReview, clearBackgroundReview, runner } from '../server/workflow/engine'
import { demo } from '../shared/example'

test('断开时同步中止旧的后台复核与等待中的异步步骤，禁止旧请求借用新连接', async () => {
  replaceSession(true)
  const id = connectionId()
  const pending = Promise.withResolvers<void>()
  const done = Promise.withResolvers<unknown>()
  const background = registerBackgroundReview('test-project', 'test-round')
  const call = runner(demo, () => {})
  assert.ok(
    inSession(id, () => {
      setImmediate(async () => {
        await pending.promise
        // A previous request may resume after an arbitrary await (e.g. rendering).
        done.resolve(run('architect-diverger', 'probe', 'old'))
      })
    }),
  )
  replaceSession(true)
  try {
    assert.equal(background.signal.aborted, true)
    assert.notEqual(connectionId(), id)
    assert.equal(
      inSession(id, () => assert.fail()),
      false,
    )
    pending.resolve()
    await assert.rejects(done.promise, { name: 'AbortError' })
    await assert.rejects(call('architect-diverger', 'probe', 'old', {}), { name: 'AbortError' })
  } finally {
    clearBackgroundReview('test-project', 'test-round', background)
    replaceSession(false)
  }
})

test('预备拒绝携带对话或图片，不允许自动重发', async () => {
  const { explore } = await import('../server/workflow/explore')
  assert.throws(() => explore(demo, { prefetch: true, userRequest: '仅此轮' }), /后台预备/)
  assert.throws(
    () => explore(demo, { prefetch: true, referenceImages: [{ ext: 'png', data: Buffer.from('image') }] }),
    /后台预备/,
  )
})

test('缺少专用组件时不使用系统浏览器，子进程环境只包含显式准许的变量', () => {
  assert.equal(resolveShell(join(tmpdir(), 'uninstalled-protoflow-test')), undefined)
  const source = {
    PATH: '/bin',
    OPENAI_API_KEY: 'codex-only',
    ANTHROPIC_API_KEY: 'claude-only',
    NODE_OPTIONS: 'test',
    PROTOFLOW_DATA: 'test',
    PRIVATE_MARKER: 'test',
    PWD: '/old',
  }
  for (const tool of Object.values(tools)) {
    const env = childEnv(tool, '/temporary', source)
    assert.deepEqual(env, {
      PATH: '/bin',
      PWD: '/temporary',
      ...(tool === 'codex' && { OPENAI_API_KEY: 'codex-only' }),
      ...(tool === 'claude' && { ANTHROPIC_API_KEY: 'claude-only' }),
    })
  }
  assert.deepEqual(childEnv(undefined, undefined, source), { PATH: '/bin' })
})

test(
  '六个独立 CLI 测试进程的检测、探测和携图请求均无旁路变量，临时目录退出即清理',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-fixtures-'))
    const record = join(dir, 'checks')
    const image = join(dir, 'input.png')
    const path = process.env.PATH
    const marker = process.env.PROTOFLOW_ENV_TEST
    process.env.PATH = dir + delimiter + path
    process.env.PROTOFLOW_ENV_TEST = 'should-not-leak'
    t.after(() => {
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      if (marker === undefined) delete process.env.PROTOFLOW_ENV_TEST
      else process.env.PROTOFLOW_ENV_TEST = marker
      rmSync(dir, { recursive: true, force: true })
    })
    writeFileSync(image, 'synthetic')
    for (const [key, bin] of Object.entries(tools)) {
      const command = join(dir, bin)
      writeFileSync(
        command,
        `#!/usr/bin/env node
const fs = require('node:fs')
const tool = ${JSON.stringify(bin)}
const version = process.argv.includes('--version')
const status = process.argv.includes('status') || process.argv.includes('usage')
if (process.env.PROTOFLOW_ENV_TEST !== undefined) process.exit(11)
const files = fs.readdirSync('.').filter(f => /^ref[0-9]+[.]png$/.test(f))
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ tool, cwd: process.cwd(), check: version || status, images: files.length })+'\\n')
if (version) { console.log('1.0.0'); process.exit(0) }
if (status) { console.log('{"status":"SUCCESS"}'); process.exit(0) }
fs.readFileSync(0)
const ok = '{"status":"ready"}'
const response = {
  agy: {event:'result',result:{status:'SUCCESS',response:ok}},
  codex: {type:'item.completed',item:{type:'agent_message',text:ok}},
  claude: {result:ok},
  opencode: {type:'text',part:{text:ok}}
}[tool]
console.log(response ? JSON.stringify(response) : ok)
`,
        { mode: 0o700 },
      )
      const engine = bin === 'agy' || bin === 'codex' ? new Cli(bin) : new LocalCli(key as LocalCli['id'])
      assert.equal((await engine.doctor()).available, true, bin)
      for (const images of [[], [image]]) {
        const response = await engine.run({
          agentId: 'architect-diverger',
          schema: images.length ? 'variant' : 'probe',
          instructions: 'test',
          prompt: 'test',
          images,
          step() {},
          settings: { defaultAdapter: engine.id, agentOverrides: {}, fallback: '' },
        })
        assert.equal(String(response).trim(), '{"status":"ready"}')
      }
    }
    const calls = readFileSync(record, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    for (const tool of Object.values(tools)) {
      const actual = calls.filter((c) => c.tool === tool && !c.check)
      assert.deepEqual(
        actual.map((c) => c.images),
        [0, 1],
      )
      assert.ok(actual.every((c) => !existsSync(c.cwd)))
    }
  },
)
