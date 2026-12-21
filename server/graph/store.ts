import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdirSync, readdirSync } from 'node:fs'
import { check, dataRoot, read, save } from '../config/loader'
import { initialRules, type Project } from '../../shared/project'
import { publish } from '../workflow/sse-bus'
const root = resolve(dataRoot, 'projects')
const projects = new Map<string, Project>()
export function dir(id: string) {
  check(/^[a-f0-9-]{36}$/.test(id), '项目编号无效')
  return resolve(root, id)
}
export function persist(p: Project, type = 'project.updated', detail: unknown = {}) {
  save(dir(p.id) + '/project.json', p)
  projects.set(p.id, p)
  publish(p.id, type, detail)
}
// Importing layout or validation helpers must never mark jobs in another process as interrupted.
export function loadProjects() {
  mkdirSync(root, { recursive: true })
  for (const id of readdirSync(root).filter((v) => /^[a-f0-9-]{36}$/.test(v))) {
    const p = read<Project | null>(dir(id) + '/project.json', null)
    if (!p || id !== p.id) continue
    if (p.job && ['queued', 'running'].includes(p.job.status)) {
      p.queued = 0
      p.job.status = 'error'
      p.job.steps.push('服务已重启，请重新发起任务')
      persist(p)
    }
    projects.set(id, p)
  }
}
export const list = () =>
  Array.from(projects.values(), ({ id, name, createdAt }) => ({ id, name, createdAt })).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
export function get(id: string) {
  const p = projects.get(id)
  check(p, '找不到该项目')
  return p
}
export function create(name: string, brief: string, rules = initialRules, brand = false) {
  const p: Project = {
    id: randomUUID(),
    name,
    createdAt: new Date().toISOString(),
    brand,
    rules: structuredClone(rules),
    messages: [{ from: 'me', text: brief }],
    rounds: [],
    refs: [],
    selected: '',
    versions: [],
  }
  persist(p)
  return p
}
