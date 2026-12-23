import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initialSteps } from '../studio/flow'
// @ts-expect-error Plain JS module shared by the Electron renderer and these tests.
import { autosaver, encodeProject, decodeProject } from '../studio/checkpoint.js'

const { workspace } = createRequire(import.meta.url)('../desktop/workspace.cjs')
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'protoflow-store-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, store: workspace(root), key: randomUUID() }
}
function entry(key: string, draft = 'note', id = 'live1') {
  const state = { steps: initialSteps(), at: 'first', series: {}, snapshots: [], draft, themed: new Map() }
  state.steps.style.selected = 1
  const project = { id, live: true, source: key }
  const markup = { a: 'a', b: 'b', c: 'c', d: 'unused' }
  return encodeProject(project, state, { variants: ['a', 'b', 'c'].map((id) => ({ id })) }, markup)
}
test('desktop saves each project independently and refuses paths outside the workspace', (t) => {
  const { root, store, key } = fixture(t),
    other = randomUUID()
  const a = entry(key),
    b = entry(other, 'other', 'live2')
  const view = JSON.stringify({ route: 'live2/board', home: { draft: 'draft' } })
  store.save({ entries: [a, b], view })
  const reload = workspace(root).load()
  assert.deepEqual(reload.entries.sort(), [a, b].sort())
  assert.equal(reload.view, view)
  const { state, markup } = decodeProject(a)
  assert.equal(state.steps.style.selected, 1)
  assert.equal('themed' in state, false)
  assert.deepEqual(markup, { a: 'a', b: 'b', c: 'c' })
  const damaged = JSON.parse(a)
  delete damaged.markup.b
  assert.throws(() => decodeProject(JSON.stringify(damaged)))
  assert.throws(() => store.save({ entries: [entry('../escape')], view }))
  assert.equal(existsSync(join(root, 'escape')), false)
})
test('unmodified saves do not rotate backups, damaged latest snapshots recover independently', (t) => {
  const { root, store, key } = fixture(t)
  const file = join(root, 'projects', key, 'studio.json')
  const original = entry(key),
    changed = entry(key, 'changed')
  const write = (value: string) => store.save({ entries: [value], view: '{}' })
  write(original)
  write(changed)
  write(changed)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  data.data = entry(key, 'corrupt')
  writeFileSync(file, JSON.stringify(data))
  const reopened = workspace(root)
  assert.deepEqual(reopened.load().entries, [original])
  assert.deepEqual(reopened.load().warnings, [key])
  reopened.save({ entries: [original], view: '{}' })
  assert.deepEqual(workspace(root).load().warnings, [])
  assert.equal(JSON.parse(readFileSync(file + '.previous', 'utf8')).data, original)
})
test('legacy candidates and a completed pending generation are recovered without inventing selections', (t) => {
  const { root, store, key } = fixture(t)
  const file = join(root, 'projects', key, 'project.json')
  mkdirSync(join(root, 'projects', key), { recursive: true })
  const round = { id: 'round', complete: true, cards: [{}, {}, {}], visuals: {}, visualMode: 'compare' }
  writeFileSync(
    file,
    JSON.stringify({
      id: key,
      name: 'Title',
      messages: [],
      rounds: [round],
      job: { id: 'job', status: 'waiting' },
    }),
  )
  assert.deepEqual(store.load().legacy[0].rounds, [round])
  const data = JSON.parse(entry(key))
  function pending(job: string) {
    data.state.pending = { job, step: 'first' }
    store.save({ entries: [JSON.stringify(data)], view: '{}' })
    return workspace(root).load()
  }
  assert.deepEqual(pending('old').unfinished, [])
  assert.deepEqual(pending('job').unfinished, [{ key, round }])
  assert.deepEqual(store.load().legacy, [])
})
test('flush before debounce includes all dirty drafts and retries a failed save', () => {
  let ok = false
  const writes: string[][] = []
  const saver = autosaver(
    {
      save: ({ entries }: { entries: string[] }) => {
        writes.push(entries)
        return { ok }
      },
    },
    (dirty: Set<string>) => ({ view: '{}', entries: Array.from(dirty, (key) => [key, key]) }),
    () => {},
  )
  saver.change('a')
  saver.change('b')
  assert.equal(saver.flush(), false)
  ok = true
  assert.equal(saver.flush(), true)
  saver.change('b')
  saver.flush()
  assert.deepEqual(writes, [
    ['a', 'b'],
    ['a', 'b'],
  ])
})
