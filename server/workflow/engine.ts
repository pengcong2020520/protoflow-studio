import { randomUUID } from 'node:crypto'
import { busy, branch, type Project, type Job } from '../../shared/project'
import { dir, persist } from '../graph/store'
import { check } from '../config/loader'
import { run, settings } from '../harness/registry'
import type { Schema } from '../../shared/contracts'

export function context(p: Project, target = '') {
  return {
    name: p.name,
    rules: p.rules.filter((r) => r.enabled).map((r) => r.label),
    brief: p.messages[0].text,
    updates: p.messages
      .slice(1)
      .filter((m) => !m.suggestions?.length || m.from === 'me')
      .slice(-14)
      .map((m) => m.text),
    references: p.refs.filter((r) => !r.target || r.target === target).map((r) => r.summary),
    path: branch(p, p.selected),
  }
}

export function free(p: Project) {
  check(!busy(p), '已有任务在运行，请稍候')
}

export function job(
  p: Project,
  type: string,
  fn: (call: ReturnType<typeof runner>, step: (s: string) => void) => Promise<'waiting' | 'done'>,
) {
  free(p)
  const j: Job = { id: randomUUID(), status: 'queued', type, steps: [] }
  const step = (s: string) => {
    if (j.status === 'running' && s !== j.steps.at(-1)) {
      j.steps.push(s)
      persist(p)
    }
  }
  const call = runner(p, step)
  p.job = j
  p.queued = 0
  persist(p)
  setImmediate(async () => {
    j.status = 'running'
    persist(p)
    try {
      j.status = await fn(call, step)
    } catch (e) {
      j.status = 'error'
      j.steps.push(e instanceof Error ? e.message : '任务失败')
    }
    persist(p)
  })
  return j
}

function runner(p: Project, step: (s: string) => void) {
  const prefs = structuredClone(settings)
  const refs = p.refs.slice()
  return <K extends Schema>(
    agent: string,
    key: K,
    task: string,
    data: unknown,
    target = '',
    images: boolean | string[] = true,
  ) =>
    run(
      agent,
      key,
      task,
      data,
      Array.isArray(images)
        ? images
        : images
          ? refs
              .filter((r) => !r.target || r.target === target)
              .slice(-3)
              .map((r) => dir(p.id) + '/references/' + r.file)
          : [],
      step,
      prefs,
    )
}

export type Call = ReturnType<typeof runner>
