import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

// Two connections may both be called "compatible". Keep the authority that
// accepted a request through timers, retries, parallel draws and visual checks.
const scope = new AsyncLocalStorage<AbortSignal>()
let current: { id: string; controller: AbortController } | undefined

export function replaceSession(connected: boolean) {
  const previous = current
  current = undefined
  previous?.controller.abort()
  if (connected) current = { id: randomUUID(), controller: new AbortController() }
}

export function connectionId() {
  return current?.id
}

export function inSession(id: string | undefined, next: () => void) {
  if (!current || current.id !== id) return false
  scope.run(current.controller.signal, next)
  return true
}

export function sessionSignal(signal?: AbortSignal) {
  const owner = scope.getStore() ?? current?.controller.signal
  return owner && signal && owner !== signal ? AbortSignal.any([owner, signal]) : (owner ?? signal)
}
