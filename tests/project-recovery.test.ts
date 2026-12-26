import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('损坏、跨版本与错目录项目只读隔离，启动和其他项目写入不受影响', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'protoflow-recovery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  process.env.PROTOFLOW_DATA = root
  const { create, dir, get, list, loadProjects, persist, unavailableProjects } =
    await import('../server/graph/store')
  const good = create('正常', '一')
  const broken = create('损坏', '二')
  const future = create('新版', '三')
  const wrong = create('目录', '四')
  const source = (id: string) => join(dir(id), 'project.json')
  const original = readFileSync(source(broken.id))
  broken.name = '已改名'
  persist(broken)
  assert.deepEqual(readFileSync(source(broken.id) + '.previous'), original)
  writeFileSync(source(broken.id), '{"')
  writeFileSync(source(wrong.id), JSON.stringify(good))
  writeFileSync(source(future.id), JSON.stringify({ ...future, storageVersion: 99 }))
  loadProjects()
  assert.deepEqual(
    list().map((p) => p.id),
    [good.id],
  )
  const { workspace } = createRequire(import.meta.url)('../desktop/workspace.cjs')
  assert.deepEqual(
    workspace(root, unavailableProjects).load().isolated.sort(),
    [broken.id, wrong.id, future.id].sort(),
  )
  assert.throws(() => get(broken.id), /隔离/)
  assert.throws(() => persist(broken), /隔离/)
  persist(get(good.id))
  assert.equal(readFileSync(source(broken.id), 'utf8'), '{"')
  assert.deepEqual(readFileSync(source(broken.id) + '.previous'), original)
  writeFileSync(source(broken.id), original)
  loadProjects()
  assert.equal(get(broken.id).name, '损坏')
})
