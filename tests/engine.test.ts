import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { agents, definition, validate } from '../server/config/loader'
import { compileDesignSkill, designSkill } from '../server/config/design'
import { run, scanLocal, settings } from '../server/harness/registry'
import { mock } from '../server/harness/mock.adapter'
import { examples } from '../shared/example'
import type { Request } from '../server/harness/types'
test('Windows 换行和 Unix 换行加载同一套设计规则', () => {
  const text = readFileSync('skills/' + designSkill + '/SKILL.md', 'utf8').replace(/\r\n/g, '\n')
  const unix = compileDesignSkill(text)
  const windows = compileDesignSkill(text.replace(/\n/g, '\r\n'))
  for (const stage of ['visual-recipes', 'variant', 'interaction-review'] as const) {
    assert.ok(unix(stage))
    assert.equal(windows(stage), unix(stage))
  }
})
test('五角色、八技能与契约校验', () => {
  assert.equal(agents().length, 5)
  assert.equal(new Set(agents().flatMap((a) => a.skills)).size, 8)
  assert.throws(() => validate('variant', {}))
})
test('设计规范按任务装配，校对不收设计任务，需求解析不带设计偏好', async () => {
  const design = (await scanLocal()).design!
  assert.equal(design.name, designSkill)
  assert.match(design.hash, /^[a-f0-9]{64}$/)
  assert.equal(design.roles.length, 4)
  for (const agent of agents()) {
    const { prompt } = definition(agent.id)
    if (agent.id === 'intake-analyst') {
      assert.ok(!prompt('intake-context').includes(designSkill))
      assert.ok(!agent.skills.includes(designSkill))
    } else {
      assert.equal(agent.skillHashes[designSkill], design.hash)
      assert.ok(design.roles.includes(agent.title))
      assert.match(prompt('variant'), /字阶与数字/)
      assert.doesNotMatch(prompt('variant'), /\/Users\/|\.mjs|\.py\b|独立盲审/)
    }
  }
  const planner = definition('architect-diverger')
  assert.match(planner.prompt('visual-recipes'), /唯一主动作/)
  assert.match(planner.prompt('recipes'), /契约复用/)
  assert.match(planner.prompt('visual-replacement'), /色彩分层/)
  assert.match(definition('ripple-coordinator').prompt('ripple-proposal'), /合法修改权/)
  assert.match(definition('panorama-composer').prompt('panorama-graph'), /契约复用/)
  const copy = definition('panorama-composer').prompt('panorama-review')
  assert.match(copy, /语义精准性/)
  assert.doesNotMatch(copy, /色彩分层|唯一主角/)
  const review = definition('quality-linter').prompt('visual-review')
  assert.match(review, /三秒第一眼判断/)
  assert.doesNotMatch(review, /色彩分层|唯一主角/)
  assert.throws(() => compileDesignSkill('# ' + designSkill + '\n## 视觉方向\n说明'), /不完整/)
})
test('实际适配器请求包含当前任务的规则，连接探测不带规则', async (t) => {
  const received: Request[] = []
  t.mock.method(mock, 'run', async (req: Request) => {
    received.push(req)
    return req.schema === 'probe' ? { status: 'ready' } : examples[0]
  })
  const s = { ...settings, defaultAdapter: 'mock' as const, fallback: '' as const, agentOverrides: {} }
  await run('architect-diverger', 'variant', '绘制', { text: '需求素材' }, [], undefined, s)
  await run('architect-diverger', 'probe', '测试', {}, [], undefined, s)
  assert.ok(received[0].instructions.includes(designSkill))
  assert.match(received[0].instructions, /字阶与数字/)
  assert.doesNotMatch(received[0].instructions, /需求素材/)
  assert.ok(!received[1].instructions.includes(designSkill))
})
test('离线探测通过统一入口', async () => {
  const v = await run('intake-analyst', 'probe', 'test', {}, [], undefined, {
    ...settings,
    defaultAdapter: 'mock',
  })
  assert.equal(v.status, 'ready')
})
