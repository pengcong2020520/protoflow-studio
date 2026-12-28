import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { check, dataRoot, read, save } from '../config/loader'
import { acceptedRound, initialRules, type Project } from '../../shared/project'
const root = resolve(dataRoot, 'projects')
const projects = new Map<string, Project>()
export const unavailableProjects = new Set<string>()
const projectId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export function dir(id: string) {
  check(projectId.test(id), '项目编号无效')
  return resolve(root, id)
}
function readProject(id: string) {
  const p = read<(Project & { storageVersion?: number }) | null>(dir(id) + '/project.json', null)
  check(
    p &&
      p.id === id &&
      (p.storageVersion === undefined || p.storageVersion === 1) &&
      typeof p.name === 'string' &&
      typeof p.createdAt === 'string' &&
      Array.isArray(p.rules) &&
      Array.isArray(p.messages) &&
      typeof p.messages[0]?.text === 'string' &&
      Array.isArray(p.refs) &&
      Array.isArray(p.rounds) &&
      p.rounds.every((r) => typeof r?.id === 'string' && Array.isArray(r.cards)) &&
      (!p.job || (typeof p.job.id === 'string' && Array.isArray(p.job.steps))),
    '项目记录损坏或版本不兼容',
  )
  return p
}
export function persist(p: Project) {
  const file = dir(p.id) + '/project.json'
  check(!unavailableProjects.has(p.id), '项目已隔离，请先恢复备份')
  // Never rotate an unreadable file over the last valid recovery copy.
  if (existsSync(file)) save(file + '.previous', readProject(p.id))
  save(file, { ...p, storageVersion: 1 })
  projects.set(p.id, p)
}
// Importing layout or validation helpers must never mark jobs in another process as interrupted.
export function loadProjects() {
  mkdirSync(root, { recursive: true })
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const id = entry.name
    if (!entry.isDirectory() || !projectId.test(id)) continue
    try {
      const p = readProject(id)
      unavailableProjects.delete(id)
      let changed = false
      for (const r of p.rounds) {
        if (r.visualMode !== 'compare' || acceptedRound(r) || (!r.complete && r.reviewState !== 'pending'))
          continue
        r.complete = false
        r.reviewState = 'failed'
        changed = true
      }
      if (p.job && ['queued', 'running'].includes(p.job.status)) {
        p.queued = 0
        p.job.status = 'error'
        p.job.steps.push('服务已重启，请重新发起任务')
        changed = true
      }
      if (changed) persist(p)
      projects.set(id, p)
    } catch {
      projects.delete(id)
      unavailableProjects.add(id)
    }
  }
}
export const list = () =>
  Array.from(projects.values(), ({ id, name, createdAt }) => ({ id, name, createdAt })).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )

// Only the Studio knows which local projects are active (not in the trash).
// Do not enumerate other folders, including projects no longer in its index.
export function visualPeers(owner: Project, ids?: string[]) {
  if (owner.brand || !ids?.length) return []
  return [...new Set(ids)].slice(0, 3).flatMap((id) => {
    const p = projects.get(id)
    if (!p || p.id === owner.id || p.brand || unavailableProjects.has(id)) return []
    return p.rounds.filter((r) => r.visualMode === 'compare' && acceptedRound(r)).slice(-3)
  })
}
export function get(id: string) {
  check(!unavailableProjects.has(id), '项目记录无法读取，已隔离。请退出后检查本机备份。')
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
  }
  persist(p)
  return p
}
