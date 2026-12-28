import { inputLimits } from '../shared/inputs'

export type Note = {
  stepName?: string
  at?: number
  id: string
  stepId?: string
  text?: string
  img?: string
  status?: string
  error?: string
  round?: number
  trimmed?: boolean
  runId?: string
}

export function requestFor(notes: Note[], noteId = '') {
  const chosen = noteId ? notes.find((m) => m.id === noteId) : undefined
  if (noteId && !chosen) throw Error('本条要求已移除，请重新发送')
  // Explicit retry uses only that turn and constraints successfully applied
  // before it. Later contradictory requests must not override the retry.
  const prior = (chosen ? notes.slice(0, notes.indexOf(chosen)) : notes)
    .filter((m) => m.status === 'applied')
    .map((m) => m.text?.trim() || '')
    .filter(Boolean)
    .reverse()
  let userRequest = chosen ? chosen.text?.trim() || '' : prior.shift() || ''
  if (userRequest.length > inputLimits.request) throw Error('本条要求超过输入上限，请缩短后重试')
  let used = 0
  for (const text of prior) {
    const next = userRequest ? userRequest + (used ? '；' : '\n补充要求：') + text : text
    if (next.length > inputLimits.request) break
    userRequest = next
    used++
  }
  return { userRequest, trimmed: used < prior.length, referenceImages: chosen?.img ? [chosen.img] : [] }
}

type Session = {
  notes: Note[]
  pending?: { step: string; noteId?: string }
  steps?: Record<string, { retryBatch?: true }>
}
export function settleNotes(s: Session, round?: number) {
  // An interrupted ordinary round has no conversation entry to retry. Only
  // persist the hint, never the request, CLI error, or permission to resend.
  const pending = s.pending
  const step = pending && s.steps && Object.hasOwn(s.steps, pending.step) ? s.steps[pending.step] : null
  if (step && !pending?.noteId) {
    if (round !== undefined && round >= 0) delete step.retryBatch
    else step.retryBatch = true
  }
  const busy = s.notes.filter((m) => ['pending', 'generating', 'waiting-engine'].includes(m.status || ''))
  for (const m of busy) {
    delete m.runId
    if (round !== undefined && round >= 0 && m.id === s.pending?.noteId && m.stepId === s.pending.step) {
      m.status = 'applied'
      m.round = round
      delete m.error
    } else {
      m.status = 'interrupted'
      delete m.error
    }
  }
  return busy.length > 0 || Boolean(step && !pending?.noteId)
}
