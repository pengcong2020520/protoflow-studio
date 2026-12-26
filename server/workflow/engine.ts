import { randomUUID } from 'node:crypto'
import { busy, branch, type Project, type Job } from '../../shared/project'
import { dir, persist } from '../graph/store'
import { check } from '../config/loader'
import { sessionSignal } from '../harness/session'
import { run, settings } from '../harness/registry'
import type { Schema, Variant } from '../../shared/contracts'

const activeJobs = new Map<
  string,
  { jobId: string; priority: 'foreground' | 'prefetch'; controller: AbortController }
>()
const bgReviews = new Map<string, AbortController>()

export function registerBackgroundReview(projectId: string, roundId: string) {
  const key = projectId + ':' + roundId
  bgReviews.get(key)?.abort()
  const controller = new AbortController()
  const owner = sessionSignal()
  owner?.throwIfAborted()
  const abort = () => controller.abort()
  owner?.addEventListener('abort', abort, { once: true })
  controller.signal.addEventListener('abort', () => owner?.removeEventListener('abort', abort), {
    once: true,
  })
  bgReviews.set(key, controller)
  return controller
}

export function clearBackgroundReview(projectId: string, roundId: string, controller?: AbortController) {
  const key = projectId + ':' + roundId
  const cur = bgReviews.get(key)
  if (!cur) return
  if (controller && cur !== controller) return
  cur.abort()
  bgReviews.delete(key)
}

export function cancelJob(p: Project, jobId?: string) {
  const active = activeJobs.get(p.id)
  const matches = !jobId || p.job?.id === jobId
  if (!matches) return { ok: true, cancelled: false }
  let cancelled = false
  if (active && (!jobId || active.jobId === jobId)) {
    active.controller.abort()
    activeJobs.delete(p.id)
    cancelled = true
  }
  if (p.job && ['queued', 'running'].includes(p.job.status)) {
    p.job.status = 'cancelled'
    if (p.job.steps.at(-1) !== '已停止生成') p.job.steps.push('已停止生成')
    persist(p)
    cancelled = true
  }
  return { ok: true, cancelled }
}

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
  fn: (
    call: ReturnType<typeof runner>,
    step: (s: string) => void,
    signal: AbortSignal,
  ) => Promise<'waiting' | 'done'>,
  opts?: { priority?: 'foreground' | 'prefetch'; roundId?: string; targetKey?: Variant['variantKey'] },
) {
  const owner = sessionSignal()
  owner?.throwIfAborted()
  const priority = opts?.priority ?? 'foreground'
  const current = activeJobs.get(p.id)
  if (priority === 'foreground' && current?.priority === 'prefetch') cancelJob(p)
  free(p)
  const controller = new AbortController()
  const j: Job = {
    id: randomUUID(),
    status: 'queued',
    type,
    priority,
    roundId: opts?.roundId,
    targetKey: opts?.targetKey,
    steps: [],
  }
  activeJobs.set(p.id, { jobId: j.id, priority, controller })
  const step = (s: string) => {
    if (j.status === 'running' && s !== j.steps.at(-1)) {
      j.steps.push(s)
      persist(p)
    }
  }
  const call = runner(p, step, controller.signal)
  p.job = j
  p.queued = 0
  persist(p)
  const cancel = () => cancelJob(p, j.id)
  owner?.addEventListener('abort', cancel, { once: true })
  setImmediate(async () => {
    if (controller.signal.aborted || j.status === 'cancelled') {
      owner?.removeEventListener('abort', cancel)
      j.status = 'cancelled'
      if (activeJobs.get(p.id)?.jobId === j.id) activeJobs.delete(p.id)
      persist(p)
      return
    }
    j.status = 'running'
    persist(p)
    try {
      const next = await fn(call, step, controller.signal)
      j.status = controller.signal.aborted ? 'cancelled' : next
    } catch (e) {
      if (controller.signal.aborted || (e instanceof Error && e.name === 'AbortError')) {
        j.status = 'cancelled'
        if (j.steps.at(-1) !== '已停止生成') j.steps.push('已停止生成')
      } else {
        j.status = 'error'
        j.steps.push(e instanceof Error ? e.message : '任务失败')
      }
    } finally {
      owner?.removeEventListener('abort', cancel)
      if (activeJobs.get(p.id)?.jobId === j.id) activeJobs.delete(p.id)
      persist(p)
    }
  })
  return j
}

export function runner(p: Project, step: (s: string) => void, signal?: AbortSignal) {
  signal = sessionSignal(signal)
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
      undefined,
      signal,
    )
}

export type Call = ReturnType<typeof runner>
