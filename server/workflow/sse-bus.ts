import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
const events = new EventEmitter()
export function publish(id: string, type: string, detail: unknown = {}) {
  events.emit(id, JSON.stringify({ type, detail, time: Date.now() }))
}
export function stream(id: string, req: Request, res: Response) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  })
  const send = (line: string) => res.write('data: ' + line + '\n\n')
  events.on(id, send)
  send(JSON.stringify({ type: 'connected' }))
  const ping = setInterval(() => res.write(': keepalive\n\n'), 15000)
  req.on('close', () => {
    clearInterval(ping)
    events.off(id, send)
  })
}
