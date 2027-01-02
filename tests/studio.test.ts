import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { AddressInfo } from 'node:net'
import {
  clearConnection,
  connectEngine,
  scanLocal,
  studioStatus,
  settings,
  run,
  upgradeSettings,
} from '../server/harness/registry'
import { findTool } from '../server/harness/discovery'
import { Cli } from '../server/harness/cli'
import { customEndpoint } from '../server/harness/compatible'
import { cliFailure, LocalCli, openCodeText } from '../server/harness/local-cli'
import { validateDecisions } from '../server/studio'

test('工作台冷启动不连接偏好引擎，拒绝无效的连接目标', async () => {
  assert.equal(studioStatus().settings.defaultAdapter, null)
  for (const id of ['mock', 'pi-sdk', '__proto__', '../custom']) {
    await assert.rejects(connectEngine(id as never), /请选择/)
  }
  assert.equal((await scanLocal()).settings.defaultAdapter, null)
})

test('Windows 识别原生命令，以固定参数执行 npm 入口，跳过任意脚本和相对路径', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'protoflow CLI-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const add = (name: string) => {
    const file = join(dir, name)
    writeFileSync(file, '', { mode: 0o700 })
    return file
  }
  add('codex.cmd')
  const node = add('node.exe')
  assert.equal(findTool('codex', ['.', dir], true), undefined)
  mkdirSync(join(dir, 'node_modules/@openai/codex/bin'), { recursive: true })
  const js = add('node_modules/@openai/codex/bin/codex.js')
  assert.deepEqual(findTool('codex', [dir], true), { command: node, args: [js] })
  const exe = add('codex.exe')
  assert.deepEqual(findTool('codex', [dir], true), { command: exe, args: [] })
})

test('偏好提议每页只选一版，禁止越界、漏选或替换未授权页面', async () => {
  const options = [
    { page: 'glaze', candidates: [0, 1, 2] },
    { page: 'save', candidates: [0, 1, 2, 3, 4, 5] },
  ]
  const result = await run('architect-diverger', 'studio-preferences', '提议', { options }, [], undefined, {
    ...settings,
    defaultAdapter: 'mock',
    fallback: '',
    agentOverrides: {},
  })
  assert.equal(validateDecisions(options, result), result)
  const [a, b] = result.choices
  for (const choices of [[a], [a, a], [a, { ...b, index: 6 }], [{ ...a, page: 'first' }, b]]) {
    assert.throws(() => validateDecisions(options, { ...result, choices }))
  }
})
test('自定义地址拒绝明文外站、隐藏凭据、查询和非 HTTP 协议', () => {
  for (const baseUrl of [
    'http://example.test/v1',
    'https://foo:bar@localhost',
    'https://foo.invalid/?token=test',
    'file:///tmp/x',
  ]) {
    assert.throws(() => customEndpoint({ baseUrl, model: 'test', apiKey: 'sample' }))
  }
})
test('Pi 自定义服务经回环 SSE 验证，失败不切换，凭据只在内存，断开后失效', async (t) => {
  if (process.env.PROTOFLOW_OFFLINE_TEST === '1') return t.skip('该模式只允许 mock')
  const marker = 'ephemeral-test-value'
  let calls = 0
  const server = createServer(async (req, res) => {
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    const payload = JSON.parse(Buffer.concat(parts).toString())
    if (
      req.url !== '/v1/chat/completions' ||
      req.headers.authorization !== 'Bearer ' + marker ||
      payload.model !== 'local/preview'
    ) {
      res.writeHead(400)
      res.end('bad transport')
      return
    }
    calls++
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const chunk of [{ role: 'assistant', content: '{"status":"ready"}' }, {}]) {
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'm1',
            object: 'chat.completion.chunk',
            created: Date.now(),
            model: 'local/preview',
            choices: [{ index: 0, delta: chunk, finish_reason: chunk.role ? null : 'stop' }],
          }) +
          '\n\n',
      )
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as AddressInfo
    const config = { baseUrl: 'http://127.0.0.1:' + port + '/v1', model: 'local/preview', apiKey: marker }
    const before = settings.defaultAdapter
    await assert.rejects(connectEngine('compatible', { ...config, apiKey: 'other' }))
    assert.equal(settings.defaultAdapter, before)
    await connectEngine('compatible', config)
    assert.equal(studioStatus().settings.defaultAdapter, 'compatible')
    assert.equal(calls, 1)
    assert.equal(settings.defaultAdapter, 'compatible')
    assert(!JSON.stringify([settings, await scanLocal()]).includes(marker))
    assert.equal((await run('architect-diverger', 'probe', 'ready')).status, 'ready')
    assert.equal(calls, 2)
    clearConnection()
    assert.equal(studioStatus().settings.defaultAdapter, null)
    await assert.rejects(connectEngine('compatible'))
  } finally {
    clearConnection()
    server.closeAllConnections()
    server.close()
  }
})

import { initialSteps, liveBranches, matchStyle, nearest, pages, setBranches, stories } from '../studio/flow'
import { sampleLooks } from '../shared/example'
test('逐级探索并独立保留兄弟分支选择，末页向上寻找未完成的同级入口', () => {
  const steps = initialSteps()
  const s = { steps }
  setBranches(s, steps.first, stories.habit)
  assert.deepEqual(
    pages(s).map((x) => x.id),
    ['first', 'record', 'timer', 'week'],
  )
  steps.first.selected = 0
  steps.record.selected = 4
  steps.record.round = 1
  steps.timer.selected = 1
  assert.equal(nearest(s, steps.timer)?.id, 'week')
  steps.week.selected = 2
  assert.equal(nearest(s, steps.timer), undefined)
  setBranches(s, steps.record, [['detail', '新预览', '详情']])
  assert(!steps.timer)
  assert.equal(steps.week.selected, 2)
  assert.equal(steps.record.round, 1)
  assert.equal(nearest(s, steps.record)?.id, 'detail')
})
test('根据实际首屏入口去重，排除页内动作、返回以及祖先页面', () => {
  const t = initialSteps().first
  const labels = ['返回', '收件箱', '收件箱', '排程', '工作台', '页内操作']
  const actions = labels.map((label, j) => ({
    actionId: String(j),
    label,
    suggestedTargetTitle: label,
    kind: j === 5 ? ('inline-state' as const) : ('navigate' as const),
    stateDesc: '',
  }))
  assert.deepEqual(
    liveBranches(t, { actions }, ['工作台']).map((x) => x[1]),
    ['收件箱', '排程'],
  )
  assert.equal(matchStyle([sampleLooks[1]], sampleLooks), 1)
})
test('OpenCode 使用隔离目录、禁用工具并通过 stdin 和附件传入设计请求', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-opencode-test-'))
  const original = process.env.PATH
  t.after(() => {
    if (original === undefined) delete process.env.PATH
    else process.env.PATH = original
    rmSync(dir, { recursive: true, force: true })
  })
  const images = ['one.png', 'two.png'].map((name) => {
    writeFileSync(join(dir, name), name)
    return join(dir, name)
  })
  writeFileSync(
    join(dir, 'opencode'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const args = process.argv.slice(2)
assert.equal(args[0], 'run')
assert.ok(args.includes('--pure') && !args.includes('--auto'))
assert.equal(args[args.indexOf('--format') + 1], 'json')
assert.equal(JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).agent.protoflow.permission['*'], 'deny')
assert.equal(fs.realpathSync(process.env.PWD), process.cwd())
const files = args.filter((arg, i) => args[i - 1] === '--file')
assert.deepEqual(files, ['ref0.png', 'ref1.png'])
assert.deepEqual(files.map(f => fs.readFileSync(path.join(process.env.PWD, f), 'utf8')), ['one.png', 'two.png'])
assert.match(fs.readFileSync(0, 'utf8'), /check-screenshots/)
console.log(JSON.stringify({type:'text',part:{text:JSON.stringify({status:'ready'})}}))
`,
    { mode: 0o700 },
  )
  process.env.PATH = dir + delimiter + original
  const result = await new LocalCli('opencode-cli').run({
    agentId: 'architect-diverger',
    schema: 'probe',
    prompt: 'check-screenshots',
    instructions: 'test',
    images,
    settings,
    step: () => {},
  })
  assert.equal(result, '{"status":"ready"}')
})
test('agy 连接在隔离目录里验证，失败分类不暴露原始输出', async (t) => {
  if (process.platform === 'win32') return t.skip()
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-agy-'))
  const original = process.env.PATH
  t.after(() => {
    if (original === undefined) delete process.env.PATH
    else process.env.PATH = original
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(
    join(dir, 'agy'),
    `#!/usr/bin/env node
const fs=require('node:fs')
const assert=require('node:assert/strict')
assert.equal(fs.realpathSync(process.env.PWD),process.cwd())
assert.ok(process.argv.includes('--sandbox'))
const line=JSON.parse(fs.readFileSync(0,'utf8'))
assert.equal(line.event,'user')
const code=line.message.content.split('\\n')[0]
console.log(JSON.stringify({event:'result',result:code==='ready'
  ?{status:'SUCCESS',structured_output:{status:'ready'}}
  :{status:'ERROR',error:code+' private@example.test'}}))
`,
    { mode: 0o700 },
  )
  process.env.PATH = dir + delimiter + original
  const probe = (instructions: string) =>
    new Cli('agy').run({
      agentId: 'architect-diverger',
      schema: 'probe',
      prompt: 'ready',
      instructions,
      images: [],
      settings,
      step: () => {},
    })
  assert.deepEqual(await probe('ready'), { status: 'ready' })
  for (const [code, hint] of [
    ['UNAUTHENTICATED', 'agy login'],
    ['resource_exhausted', '429'],
    ['403', '403'],
    ['unknown flag', 'agy update'],
    ['deadline exceeded', '超时'],
    ['no such host', '网络'],
  ]) {
    await assert.rejects(
      probe(code),
      (e: Error) => e.message.includes(hint) && !e.message.includes('private@'),
    )
  }
})
test('扫描列出 OpenCode 和 agy，旧设置中的 Gemini CLI 在读取时迁移至 agy', async () => {
  const { engines } = await scanLocal()
  assert.ok('opencode-cli' in engines && 'agy-cli' in engines)
  assert.ok(!('gemini-cli' in engines))
  const saved = {
    ...settings,
    defaultAdapter: 'gemini-cli',
    fallback: 'opencode-cli',
    agentOverrides: { a: 'gemini-cli', b: 'codex-cli' },
  } as const
  assert.deepEqual(upgradeSettings(saved), {
    ...saved,
    defaultAdapter: 'agy-cli',
    agentOverrides: { a: 'agy-cli', b: 'codex-cli' },
  })
  assert.equal(upgradeSettings({ ...settings, fallback: 'gemini-cli' }).fallback, 'agy-cli')
  assert.equal(upgradeSettings({ ...settings, fallback: '' }).fallback, '')
})
test('OpenCode 只合并文本事件，忽略推理、工具和步骤元数据', () => {
  const output = [
    { type: 'step_start' },
    { type: 'reasoning', part: { text: 'ignore' } },
    { type: 'tool_use', part: { text: 'ignore' } },
    { type: 'text', part: { text: '{"status":"' } },
    { type: 'text', part: { text: 'ready"}' } },
    { type: 'step_finish', part: { reason: 'stop' } },
  ]
  assert.equal(openCodeText(output.map((e) => JSON.stringify(e)).join('\r\n') + '\n'), '{"status":"ready"}')
})
test('OpenCode 失败或截断时拒绝部分结果，错误信息不泄漏上游原文', () => {
  const partial = '{"type":"text","part":{"text":"{}"}}\n'
  assert.throws(() => openCodeText('{"type":"step_start"}'), /未返回/)
  assert.throws(() => openCodeText(partial + '{"type":"step_finish","part":{"reason":"length"}}'), /截断/)
  assert.throws(() => openCodeText('invalid private-value'), /未响应/)
  const error = JSON.stringify({ type: 'error', error: { data: { message: '403 private-value' } } })
  assert.throws(
    () => openCodeText(partial + error),
    (e: Error) => e.message.includes('403') && !e.message.includes('private-value'),
  )
})
test('连接失败提示区分服务拒绝、登录和额度问题，不返回上游响应', () => {
  const detail = cliFailure('pi', 'API Error 403 do-not-display')
  assert.match(detail, /403/)
  assert(!detail.includes('do-not-display'))
  assert.match(cliFailure('claude', '401'), /登录/)
  assert.match(cliFailure('kimi', 'rate limit'), /429/)
  assert.match(cliFailure('opencode', 'Free usage limit reached. private-value'), /额度已用尽/)
})

test('agy 不传 json-schema 并附带 Schema 文本，支持 fenced JSON 与 AbortSignal 中止', async (t) => {
  if (process.platform === 'win32') return t.skip()
  const { parseJsonResponse } = await import('../server/harness/registry')
  assert.deepEqual(parseJsonResponse('说明\n```json\n{"status":"ready"}\n```\n结束'), {
    status: 'ready',
  })
  assert.deepEqual(parseJsonResponse('前缀 {"status":"ready"} 后缀'), { status: 'ready' })
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-agy-fast-'))
  const original = process.env.PATH
  t.after(() => {
    if (original === undefined) delete process.env.PATH
    else process.env.PATH = original
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(
    join(dir, 'agy'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const assert = require('node:assert/strict')
assert.ok(!process.argv.includes('--json-schema'))
const line = JSON.parse(fs.readFileSync(0, 'utf8'))
const text = line.message.content
if (text.startsWith('slow')) {
  setTimeout(() => {}, 5000)
} else {
  assert.match(text, /"required":\\["status"\\]/)
  console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: '\`\`\`json\\n{"status":"ready"}\\n\`\`\`' } }))
}
`,
    { mode: 0o700 },
  )
  process.env.PATH = dir + delimiter + original
  const cli = new Cli('agy')
  const raw = await cli.run({
    agentId: 'architect-diverger',
    schema: 'probe',
    prompt: 'ready',
    instructions: 'fast',
    images: [],
    settings,
    step: () => {},
  })
  assert.deepEqual(parseJsonResponse(raw), { status: 'ready' })

  const ac = new AbortController()
  setTimeout(() => ac.abort(), 80)
  await assert.rejects(
    cli.run({
      agentId: 'architect-diverger',
      schema: 'probe',
      prompt: 'slow',
      instructions: 'slow',
      images: [],
      settings,
      step: () => {},
      signal: ac.signal,
    }),
    (e: Error) => e.name === 'AbortError',
  )
})
test('agy 连接分类脱敏，失败不隐式重试，取消优先', async (t) => {
  if (process.platform === 'win32') return t.skip()
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-agy-failure-'))
  const old = process.env.PATH
  t.after(() => {
    if (old === undefined) delete process.env.PATH
    else process.env.PATH = old
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir + delimiter + old
  const cli = new Cli('agy')
  const request = {
    agentId: 'architect-diverger',
    schema: 'probe',
    instructions: 'probe',
    prompt: 'ready',
    images: [],
    settings,
    step: () => {},
  } as const
  const call = (signal?: AbortSignal) => cli.run({ ...request, images: [], signal })
  for (const [text, pattern] of [
    ['401 unauthenticated', /登录|授权|agy login/],
    ['403 forbidden', /403|无权/],
    ['429 too many requests', /429|限流/],
    ['503 server overloaded', /过载|繁忙|稍后|暂时/],
    ['deadline exceeded', /超时/],
    ['connect ECONNREFUSED', /网络|代理/],
    ['unknown flag --test', /更新|版本|agy update/],
  ] as const) {
    writeFileSync(
      join(dir, 'agy'),
      "#!/bin/sh\nprintf '%s\\n' '" + text + " private-value https://example.invalid/path' 1>&2\nexit 1\n",
      { mode: 0o700 },
    )
    await assert.rejects(call(), (err: Error) => {
      assert.match(err.message, pattern)
      assert.doesNotMatch(err.message, /private-value|example\.invalid|--test/)
      return true
    })
  }
  writeFileSync(join(dir, 'agy'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o700 })
  const ac = new AbortController()
  const cancelled = call(ac.signal)
  ac.abort()
  await assert.rejects(cancelled, (e: Error) => e.name === 'AbortError')
})
