import { studio, requireConnection } from './studio'
import { loadProjects } from './graph/store'
import { createServer as httpServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { board } from './board'
import { projects } from './projects'
import express from 'express'
import { resolve } from 'node:path'
import { configure, doctor, run } from './harness/registry'
import { login } from './harness/pi-oauth-manager'
import { reload, check } from './config/loader'
import { stream } from './workflow/sse-bus'
const preview = process.argv.includes('--studio')
const desktop = preview && process.argv.includes('--desktop')
export const desktopToken = desktop ? randomBytes(32).toString('hex') : undefined
const port = desktop ? 0 : Number(process.env.PORT || (preview ? 4517 : 4318))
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
if (preview) app.use(['/api/studio/panorama', '/api/studio/interactions'], express.json({ limit: '2mb' }))
app.use(express.json({ limit: '256kb' }))
if (preview) {
  app.use('/api/studio', studio)
  // Studio does not expose the developer console, OAuth or routing controls.
  app.use('/api/system', (_, res) => void res.sendStatus(404))
  app.use('/api/projects', requireConnection)
}
app.get('/api/system/doctor', async (_, res) => {
  res.json(await doctor())
})
app.patch('/api/system/harness', (req, res) => {
  configure(req.body)
  res.json({ ok: true })
})
app.post('/api/system/reload', (_, res) => {
  reload()
  res.json({ ok: true })
})
app.post('/api/system/pi/oauth/openai-codex/start', async (_, res) => {
  res.json({ url: await login() })
})
app.post('/api/system/probe', async (_, res) => {
  const result = await run('intake-analyst', 'probe', '只返回 status 字段，其值必须为 ready。')
  check(result.status === 'ready', '连通测试未收到 ready')
  res.json(result)
})
app.get('/api/projects/:id/events', (req, res) => stream(req.params.id, req, res))
app.use('/api/projects', projects, board)
app.use('/api', (_, res) => {
  res.status(404).json({ error: '接口不存在' })
})
app.use(((err, req, res, next) => {
  res.status(400).json({ error: err.message?.slice(0, 320) || '请求失败' })
}) as express.ErrorRequestHandler)
if (preview)
  app.get(['/', '/ProtoFlow-Studio.html'], (_, res) =>
    res
      .set('Cache-Control', 'no-store')
      .sendFile('ProtoFlow-Studio.html', { root: resolve(desktop ? '.local/desktop' : '.local/studio') }),
  )
else if (process.argv.includes('--production')) app.use(express.static(resolve('dist')))
else {
  const { createServer } = await import('vite')
  const vite = await createServer({
    configFile: resolve('vite.config.ts'),
    server: {
      middlewareMode: true,
      hmr: { server },
      watch: { ignored: ['**/.local/**', '**/projects/**'] },
      fs: { strict: true, allow: [resolve('web'), resolve('shared'), resolve('node_modules')] },
    },
  })
  app.use(vite.middlewares)
}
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
