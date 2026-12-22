import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { clearConnection, connectEngine, scanLocal, settings, run } from '../server/harness/registry'
import { customEndpoint } from '../server/harness/compatible'
import { validateDecisions } from '../server/studio'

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
    assert.equal(calls, 1)
    assert.equal(settings.defaultAdapter, 'compatible')
    assert(!JSON.stringify([settings, await scanLocal()]).includes(marker))
    assert.equal((await run('intake-analyst', 'probe', 'ready')).status, 'ready')
    assert.equal(calls, 2)
    clearConnection()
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
  setBranches(s, steps.first, stories.clay)
  assert.deepEqual(
    pages(s).map((x) => x.id),
    ['first', 'glaze', 'kiln', 'save'],
  )
  steps.first.selected = 0
  steps.glaze.selected = 4
  steps.glaze.round = 1
  steps.kiln.selected = 1
  assert.equal(nearest(s, steps.kiln)?.id, 'save')
  steps.save.selected = 2
  assert.equal(nearest(s, steps.kiln), undefined)
  setBranches(s, steps.glaze, [['detail', '新预览', '详情']])
  assert(!steps.kiln)
  assert.equal(steps.save.selected, 2)
  assert.equal(steps.glaze.round, 1)
  assert.equal(nearest(s, steps.glaze)?.id, 'detail')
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
import { cliFailure } from '../server/harness/local-cli'
test('连接失败提示区分服务拒绝、登录和额度问题，不返回上游响应', () => {
  const detail = cliFailure('pi', 'API Error 403 do-not-display')
  assert.match(detail, /403/)
  assert(!detail.includes('do-not-display'))
  assert.match(cliFailure('claude', '401'), /登录/)
  assert.match(cliFailure('kimi', 'rate limit'), /429/)
})
