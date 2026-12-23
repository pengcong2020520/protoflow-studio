import { demo } from '../shared/example'
import { Router } from 'express'
import multer from 'multer'
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { check } from './config/loader'
import { create, get, list, persist, dir } from './graph/store'
import { free, intake } from './workflow/engine'
import { explore } from './workflow/explore'
import { visualOf } from '../shared/visual'
import { findCard, initialRules } from '../shared/project'
export const projects = Router()
export function text(v: unknown, max = 12000) {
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
  const p = create(text(name, 60), text(brief), rules, req.body.brand === true)
  if (req.body.example) {
    p.rounds = structuredClone(demo.rounds)
    persist(p)
  }
  res.json(p)
})
projects.get('/:id', (req, res) => {
  res.json(get(req.params.id))
})
projects.post('/:id/chat', (req, res) => {
  const p = get(req.params.id),
    s = text(req.body.text)
  p.messages.push({ from: 'me', text: s })
  res.json(intake(p, s))
})
projects.patch('/:id/rules', (req, res) => {
  const p = get(req.params.id),
    { id, label } = req.body
  if (id) {
    const rule = p.rules.find((r) => r.id === id)
    check(rule, '规则不存在')
    rule.enabled = !rule.enabled
  } else p.rules.push({ id: randomUUID(), label: text(label, 100), enabled: true })
  persist(p)
  res.json(p.rules)
})
const upload = multer({ limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 1 } })
projects.post('/:id/references', upload.single('file'), (req, res) => {
  const p = get(String(req.params.id)),
    buf = req.file?.buffer,
    target = req.body.target || ''
  check(buf, '请选择图片')
  check(!target || p.graph?.nodes.some((n) => n.id === target), '目标页面无效')
  const type =
    buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      ? 'png'
      : buf[0] === 255 && buf[1] === 216
        ? 'jpeg'
        : buf.toString('ascii', 8, 12) === 'WEBP'
          ? 'webp'
          : ''
  check(type, '支持 PNG、JPEG 或 WebP')
  const id = randomUUID(),
    file = id + '.' + type
  mkdirSync(dir(p.id) + '/references', { recursive: true })
  writeFileSync(dir(p.id) + '/references/' + file, buf)
  const ref = { id, file, target, summary: '' }
  p.refs.push(ref)
  res.json(intake(p, '分析最新上传的截图', ref))
})
projects.get('/:id/references/:ref', (req, res) => {
  const p = get(req.params.id),
    r = p.refs.find((r) => r.id === req.params.ref)
  check(r, '找不到图片')
  res.set('X-Content-Type-Options', 'nosniff').sendFile(r.file, { root: dir(p.id) + '/references' })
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
projects.post('/:id/explore/fuse', (req, res) => {
  const { selectedVariantIds, fusionPrompt, parentNodeId } = req.body
  check(Array.isArray(selectedVariantIds) && selectedVariantIds.length >= 2, '请选择至少两张卡片')
  res.json(
    explore(get(req.params.id), {
      fusion: selectedVariantIds,
      visualFrom: req.body.visualFrom,
      prompt: text(fusionPrompt),
      parent: parentNodeId,
    }),
  )
})
projects.post('/:id/explore/select', (req, res) => {
  const p = get(req.params.id),
    { variantId, expand } = req.body
  free(p)
  check(
    findCard(p, variantId) &&
      p.rounds.some((r) => r.complete && !r.nodeId && variantId.startsWith(r.id + ':')),
    '请选择已完成的方案',
  )
  if (req.body.styleOnly === true) {
    check(
      visualOf(p, variantId) && p.rounds.some((r) => !r.parent && variantId.startsWith(r.id + ':')),
      '请选择首屏视觉',
    )
    p.visualSource = variantId
    p.selected = ''
    persist(p)
    return res.json(explore(p, { parent: '', visualFrom: variantId }))
  }
  p.visualSource = undefined
  p.selected = variantId
  persist(p)
  res.json(expand ? explore(p) : p)
})
