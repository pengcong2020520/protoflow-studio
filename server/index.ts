import { publicFailure } from './errors'
import { requestBytes } from '../shared/inputs'
import { createServer as httpServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import express from 'express'
import { studio, requireConnection } from './studio'
import { projects, projectsCancel } from './projects'
import { loadProjects } from './graph/store'
export { unavailableProjects } from './graph/store'

const desktop = process.argv.includes('--desktop')
export const desktopToken = desktop ? randomBytes(32).toString('hex') : undefined
const port = desktop ? 0 : Number(process.env.PORT || 4517)
const app = express()
const server = httpServer(app)

app.use((req, res, next) => {
  const hosts = ['127.0.0.1:' + req.socket.localPort, 'localhost:' + req.socket.localPort]
  res.set('X-Frame-Options', 'DENY').set('Referrer-Policy', 'no-referrer')
  if (
    (desktop && req.headers['x-protoflow-session'] !== desktopToken) ||
    !hosts.includes(req.headers.host || '') ||
    (req.headers.origin && !hosts.map((h) => 'http://' + h).includes(req.headers.origin))
  )
    return void res.sendStatus(403)
  if (req.path.startsWith('/api/')) {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && !req.is('application/json') && !req.is('multipart/form-data'))
      return void res.sendStatus(415)
  }
  next()
})

app.use(['/api/studio/panorama', '/api/studio/interactions'], express.json({ limit: '2mb' }))
app.use(
  ['/api/projects/:id/explore/generate', '/api/projects/:id/explore/redraw'],
  express.json({ limit: requestBytes }),
)
app.use(express.json({ limit: '256kb' }))
app.use('/api/studio', studio)
// Keep legacy developer console endpoints explicitly closed.
app.use('/api/system', (_, res) => void res.sendStatus(404))
// Cancellation is idempotent even after the provider has been revoked. It
// still requires the desktop token and can only address this exact job.
app.post('/api/projects/:id/jobs/:jobId/cancel', projectsCancel)
app.use('/api/projects', requireConnection, projects)
app.use('/api', (_, res) => {
  res.status(404).json({ error: '接口不存在' })
})
app.use(((err, _req, res, _next) => {
  const failure = publicFailure(err)
  res.status(400).json({ code: failure.code, error: failure.message.slice(0, 320) })
}) as express.ErrorRequestHandler)

app.get(['/', '/ProtoFlow-Studio.html'], (_, res) =>
  res
    .set('Cache-Control', 'no-store')
    .sendFile('ProtoFlow-Studio.html', { root: resolve(desktop ? '.local/desktop' : '.local/studio') }),
)

export const listening = new Promise<string>((ready, reject) => {
  server.once('error', reject)
  server.listen(port, '127.0.0.1', () => {
    loadProjects()
    const address = server.address() as import('node:net').AddressInfo
    const url = 'http://127.0.0.1:' + address.port
    console.log('ProtoFlow Studio ' + url)
    ready(url)
  })
})
