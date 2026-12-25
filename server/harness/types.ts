import type { Adapter, Settings, Schema, Status } from '../../shared/contracts'
export interface Request {
  agentId: string
  schema: Schema
  prompt: string
  instructions: string
  images: string[]
  settings: Settings
  step: (s: string) => void
  signal?: AbortSignal
}
export interface HarnessAdapter {
  id: Adapter
  doctor(settings: Settings): Promise<Status>
  run(req: Request): Promise<unknown>
}
