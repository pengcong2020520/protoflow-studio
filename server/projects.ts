import { readRuleFlags } from './project-rules'
import { Router, type RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { check } from './config/loader'
import { create, get, list } from './graph/store'
import { parseReferenceImages } from './references'
import { inputLimits } from '../shared/inputs'
import { explore, redrawCard } from './workflow/explore'
import { cancelJob } from './workflow/engine'
import { initialRules } from '../shared/project'

export const projects = Router()

function text(v: unknown, max = 12000) {
  check(typeof v === 'string' && v.trim() && v.length <= max, '内容为空或超长')
  return v.trim()
}

function optionalText(v: unknown, max = inputLimits.request) {
  if (v === undefined || v === null || v === '') return ''
  check(typeof v === 'string' && v.length <= max, '补充要求超长或格式无效')
  return v.trim()
}

function peerIds(value: unknown) {
  if (value === undefined) return
  check(
    Array.isArray(value) &&
      value.length <= 3 &&
      value.every((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)),
    '本机对照项目编号无效',
  )
  return value as string[]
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

projects.post('/:id/explore/generate', async (req, res) => {
  if (req.body.prefetch === true) check(!req.body.referenceImages?.length, '后台预备不接受附图')
  res.json(
    explore(get(req.params.id), {
      peerIds: peerIds(req.body.peerIds),
      parent: req.body.parentNodeId,
      stepId: req.body.stepId,
      revision: req.body.revision === true,
      prompt: req.body.prompt,
      rules: readRuleFlags(req.body.rules),
      userRequest: optionalText(req.body.userRequest),
      referenceImages: await parseReferenceImages(req.body.referenceImages),
      visualFrom: req.body.visualFrom,
      fresh: req.body.fresh === true,
      requireBranches: req.body.requireBranches === true,
      requiredPages: req.body.requiredPages,
      prefetch: req.body.prefetch === true,
    }),
  )
})

projects.post('/:id/explore/redraw', async (req, res) => {
  const { roundId, variantKey } = req.body
  check(typeof roundId === 'string' && roundId.trim(), '轮次编号无效')
  check(['A', 'B', 'C'].includes(variantKey), '方案编号无效')
  res.json(
    redrawCard(get(req.params.id), {
      peerIds: peerIds(req.body.peerIds),
      roundId,
      variantKey,
      prompt: typeof req.body.prompt === 'string' ? req.body.prompt : '',
      rules: readRuleFlags(req.body.rules),
      userRequest: optionalText(req.body.userRequest),
      referenceImages: await parseReferenceImages(req.body.referenceImages),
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
