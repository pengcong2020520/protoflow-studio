import { inSession } from './harness/session'
import { projectRules } from '../shared/project'
import { readRuleFlags } from './project-rules'
import { Router, type RequestHandler } from 'express'
import { demo } from '../shared/example'
import { create, persist } from './graph/store'
import { check, validate } from './config/loader'
import { reviewPanorama } from './workflow/panorama-review'
import { interactions } from './workflow/interactions'
import { connectEngine, clearConnection, scanLocal, studioStatus, run } from './harness/registry'
import type { Output } from '../shared/contracts'

type CandidateSet = { page: string; candidates: unknown[] }
export function validateDecisions(sets: CandidateSet[], result: Output<'studio-preferences'>) {
  const remaining = new Map(sets.map((s) => [s.page, s.candidates.length]))
  check(remaining.size === sets.length, '候选页面重复')
  for (const item of result.choices) {
    const count = remaining.get(item.page)
    check(
      count && item.index >= 0 && Number.isInteger(item.index) && item.index < count,
      '引擎返回了无效的页面或方案，未替换已有选择',
    )
    remaining.delete(item.page)
  }
  check(!remaining.size, '推荐结果不完整，请重试')
  return result
}
export const studio = Router()
studio.get('/status', (_, res) => {
  res.json(studioStatus())
})
studio.get('/scan', async (_, res) => {
  res.json(await scanLocal())
})
studio.post('/connect', async (req, res) => {
  const connectionId = await connectEngine(req.body.id, req.body.config)
  res.json({ ok: true, connectionId })
})
studio.post('/disconnect', (_, res) => {
  clearConnection()
  res.json({ ok: true })
})
export const requireConnection: RequestHandler = (req, res, next) => {
  if (!inSession(req.get('X-ProtoFlow-Connection'), next))
    res.status(409).json({ error: '连接已变更，请确认引擎后重试' })
}
studio.use(requireConnection)
studio.post('/interactions', async (req, res) => {
  const graph = validate('panorama-graph', req.body.graph)
  const { revision } = req.body
  if (revision)
    check(
      typeof revision.issue === 'string' && revision.issue.trim() && revision.issue.length <= 1200,
      '请简述需要修复的联动问题',
    )
  res.json(
    await interactions(
      graph,
      req.body.primary,
      String(req.body.brief || ''),
      req.body.inspect === true,
      revision ? { plan: validate('interactions', revision.plan), issue: revision.issue.trim() } : undefined,
      readRuleFlags(req.body.rules),
    ),
  )
})
studio.post('/panorama', async (req, res) => {
  const graph = validate('panorama-graph', req.body.graph)
  res.json(
    await reviewPanorama(graph, req.body.texts, req.body.inspect === true, readRuleFlags(req.body.rules)),
  )
})
// Continue from the built-in habit example without touching its source.
studio.post('/replay', (req, res) => {
  check(req.body.sample === 'habit', '本机未配置这组示例')
  const p = create(demo.name.slice(0, 55), demo.messages[0].text)
  p.rounds = structuredClone(demo.rounds.filter((r) => r.complete))
  persist(p)
  res.json({ id: p.id })
})
studio.post('/decide', async (req, res) => {
  const { preferences, options, notes } = req.body
  check(Array.isArray(preferences) && preferences.length > 0 && preferences.length <= 100, '请先选定风格')
  check(
    Array.isArray(options) &&
      options.length > 0 &&
      options.length <= 100 &&
      options.every(
        (o) =>
          o &&
          typeof o.page === 'string' &&
          Array.isArray(o.candidates) &&
          o.candidates.length >= 3 &&
          o.candidates.length <= 60,
      ),
    '请提供完整候选页',
  )
  const result = await run(
    'architect-diverger',
    'studio-preferences',
    '只做审美偏好合并和选版。preferences 首项为用户亲自选定的基础风格，其后是亲自选定的页面，结合 notes 的明确偏好，归纳字体、留白、主色、层次、信息密度和布局倾向。对 options 的每一项仅返回一次原 page 编号与该项 candidates 最适合的数组下标 index（从 0 开始），不要改变已有选择或另创页面。summary 用一两句中文说明偏好，reason 为 24 字以内的具体选择理由。',
    {
      preferences,
      options,
      notes,
      rules: projectRules(readRuleFlags(req.body.rules))
        .filter((r) => r.enabled)
        .map((r) => r.label),
    },
  )
  res.json(validateDecisions(options, result))
})
