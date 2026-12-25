import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { check } from './config/loader'
import { create, get, list } from './graph/store'
import { explore } from './workflow/explore'
import { initialRules } from '../shared/project'

export const projects = Router()

function text(v: unknown, max = 12000) {
  check(typeof v === 'string' && v.trim() && v.length <= max, '内容为空或超长')
  return v.trim()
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
      visualFrom: req.body.visualFrom,
      fresh: req.body.fresh === true,
      requireBranches: req.body.requireBranches === true,
      requiredPages: req.body.requiredPages,
    }),
  )
})
