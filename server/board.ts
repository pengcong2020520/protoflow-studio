import { Router } from 'express'
import { check } from './config/loader'
import { free } from './workflow/engine'
import { get } from './graph/store'
import { commit, current, panorama, restore } from './graph/graph'
import { lint } from '../shared/lint'
import { render } from './graph/html-renderer'
import { png } from './export/png-exporter'
export const board = Router()
board.post('/:id/panorama/generate', (req, res) => {
  res.json(panorama(get(req.params.id)))
})
board.patch('/:id/lanes/:lane/lock', (req, res) => {
  const p = get(req.params.id)
  free(p)
  const graph = structuredClone(current(p)),
    l = graph.lanes.find((l) => l.id === req.params.lane)
  check(l && typeof req.body.locked === 'boolean', '泳道或状态无效')
  l.locked = req.body.locked
  res.json(commit(p, graph))
})
board.post('/:id/snapshots/:version/restore', (req, res) => {
  const p = get(req.params.id)
  free(p)
  res.json(restore(p, Number(req.params.version)))
})
board.get('/:id/lint', (req, res) => {
  const p = get(req.params.id)
  res.json(lint(current(p), p.rules))
})
board.post('/:id/export', async (req, res) => {
  const p = get(req.params.id),
    g = structuredClone(current(p))
  const { laneId, format } = req.body
  if (laneId) {
    g.lanes = g.lanes.filter((l) => l.id === laneId)
    check(g.lanes.length, '泳道不存在')
    g.nodes = g.nodes.filter((n) => n.laneId === laneId)
  }
  check(format === 'html' || format === 'png', '无效格式')
  const grid = render(g, p.name, format === 'png')
  const content = format === 'html' ? grid.html : await png(grid)
  res.attachment('protoflow-v' + g.version + '.' + format).send(content)
})
import { explore } from './workflow/explore'
import { propose, confirm } from './graph/diff-ripple'
board.post('/:id/nodes/:node/reshape', (req, res) => {
  const p = get(req.params.id)
  res.json(explore(p, { nodeId: req.params.node, prompt: req.body.prompt, repair: !!req.body.repair }))
})
board.post('/:id/nodes/:node/propose-ripple', (req, res) => {
  res.json(propose(get(req.params.id), req.params.node, req.body.variantId))
})
board.post('/:id/proposals/:proposal/confirm', (req, res) => {
  res.json(confirm(get(req.params.id), req.params.proposal, req.body.selectedImpactIds))
})
