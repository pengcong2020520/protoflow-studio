import { Router, type RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { check } from './config/loader'
import { create, get, list } from './graph/store'
import { explore, redrawCard, type ReferenceImage } from './workflow/explore'
import { cancelJob } from './workflow/engine'
import { initialRules } from '../shared/project'

export const projects = Router()

function text(v: unknown, max = 12000) {
  check(typeof v === 'string' && v.trim() && v.length <= max, '内容为空或超长')
  return v.trim()
}

function optionalText(v: unknown, max = 3000) {
  if (v === undefined || v === null || v === '') return ''
  check(typeof v === 'string' && v.length <= max, '补充要求超长或格式无效')
  return v.trim()
}

function parseReferenceImages(raw: unknown): ReferenceImage[] {
  if (raw === undefined || raw === null) return []
  check(Array.isArray(raw) && raw.length <= 2, '参考图最多支持 2 张')
  return raw.map((item) => {
    check(typeof item === 'string', '参考图格式无效')
    const match = item.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/)
    check(match, '仅支持 PNG、JPEG 或 WebP 格式的参考图')
    const data = Buffer.from(match[2], 'base64')
    check(data.length > 0 && data.length <= 8 * 1024 * 1024, '单张参考图不能超过 8 MB')
    const ext = match[1] === 'jpeg' ? 'jpg' : (match[1] as 'png' | 'webp')
    return { ext, data }
  })
}

projects.get('/', (_, res) => {
  res.json(list())
})

projects.post('/', (req, res) => {
  const { name, brief, globalRules } = req.body
  const rules = structuredClone(initialRules)
  if (Array.isArray(globalRules))
    for (const r of globalRules) rules.push({ id: randomUUID(), label: text(r, 80), enabled: true })
  res.json(create(text(name, 60), text(brief), rules, req.body.brand === true))
})

projects.get('/:id', (req, res) => {
  res.json(get(req.params.id))
})

projects.post('/:id/explore/generate', (req, res) => {
  res.json(
    explore(get(req.params.id), {
      parent: req.body.parentNodeId,
      prompt: req.body.prompt,
      userRequest: optionalText(req.body.userRequest, 3000),
      referenceImages: parseReferenceImages(req.body.referenceImages),
      visualFrom: req.body.visualFrom,
      fresh: req.body.fresh === true,
      requireBranches: req.body.requireBranches === true,
      requiredPages: req.body.requiredPages,
      asyncReview: req.body.asyncReview === true,
      prefetch: req.body.prefetch === true,
    }),
  )
})

projects.post('/:id/explore/redraw', (req, res) => {
  const { roundId, variantKey } = req.body
  check(typeof roundId === 'string' && roundId.trim(), '轮次编号无效')
  check(['A', 'B', 'C'].includes(variantKey), '方案编号无效')
  res.json(
    redrawCard(get(req.params.id), {
      roundId,
      variantKey,
      prompt: typeof req.body.prompt === 'string' ? req.body.prompt : '',
      userRequest: optionalText(req.body.userRequest, 3000),
      referenceImages: parseReferenceImages(req.body.referenceImages),
      requireBranches: req.body.requireBranches === true,
      requiredPages: req.body.requiredPages,
      visualFrom: typeof req.body.visualFrom === 'string' ? req.body.visualFrom : undefined,
      detached: req.body.detached === true,
    }),
  )
})

export const projectsCancel: RequestHandler<{ id: string; jobId: string }> = (req, res) => {
  res.json(cancelJob(get(req.params.id), req.params.jobId))
}
