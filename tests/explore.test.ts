import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { branch, busy } from '../shared/project'
import { clean } from '../server/graph/sanitize'
const root = mkdtempSync(join(tmpdir(), 'protoflow-test-'))
process.env.PROTOFLOW_DATA = root
const { create } = await import('../server/graph/store')
const { configure, settings } = await import('../server/harness/registry')
const { explore, signature } = await import('../server/workflow/explore')
after(() => rmSync(root, { recursive: true, force: true }))
test('探索、重选、融合和向下展开均校验三个不同配方', async () => {
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('习惯打卡', '阅读和散步')
  for (let i = 0; i < 4; i++) {
    const round = p.rounds.at(-1)
    if (i === 3) p.selected = round!.id + ':A'
    explore(p, i === 2 ? { fusion: [round!.id + ':A', round!.id + ':C'], prompt: '混合' } : {})
    assert.throws(() => explore(p), /已有任务/)
    while (busy(p)) await wait(5)
    assert.equal(p.job?.status, 'waiting', p.job?.steps.at(-1))
    assert.equal(p.rounds[i].cards.length, 3)
  }
  assert.equal(branch(p, p.rounds[3].id + ':B').length, 2)
  assert.equal(new Set(p.rounds.flatMap((r) => r.cards.map((c) => signature(c.recipe)))).size, 12)
  assert.throws(() => explore(p, { fusion: ['bad'] }))
})
test('不信任原型中的脚本、远程资源及事件属性', () => {
  assert.equal(
    clean(
      '<img src="file:///private"><button onclick="evil()" style="background:url(//evil)" data-action="go">前进</button><script>evil()</script>',
    ),
    '<button data-action="go">前进</button>',
  )
})
test('生成期间的对话按提交顺序排队，已发起任务不被覆盖', async () => {
  const { intake } = await import('../server/workflow/engine')
  configure({ ...settings, defaultAdapter: 'mock' })
  const p = create('习惯打卡', '阅读和散步')
  const first = explore(p)
  const a = intake(p, '第一条'),
    b = intake(p, '第二条')
  assert.equal(p.job?.id, first.id)
  assert.equal(p.queued, 2)
  while (busy(p)) await wait(5)
  assert.equal(first.status, 'waiting')
  assert.equal(a.status, 'done')
  assert.equal(b.status, 'done')
  assert.equal(p.job?.id, b.id)
  assert.equal(p.queued, 0)
})
