import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agents, validate } from '../server/config/loader'
import { run, settings } from '../server/harness/registry'
test('五角色、七技能与契约校验', () => {
  assert.equal(agents().length, 5)
  assert.equal(new Set(agents().flatMap((a) => a.skills)).size, 7)
  assert.throws(() => validate('variant', {}))
})
test('离线探测通过统一入口', async () => {
  const v = await run('intake-analyst', 'probe', 'test', {}, [], undefined, {
    ...settings,
    defaultAdapter: 'mock',
  })
  assert.equal(v.status, 'ready')
})
