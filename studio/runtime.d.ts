import type { PageNode } from '../shared/contracts'
import type { Round } from '../shared/project'
import type { Behavior, SessionState } from './behavior'

export interface StudioProject {
  id: string
  title: string
  symbol: string
  desc: string
  brand?: boolean
  live?: boolean
  trash?: boolean
  star?: boolean
  source?: string
  updatedAt?: number
  last?: number
}

export type PlayerNode = Pick<PageNode, 'id' | 'title' | 'parentNodeId' | 'actions'> & {
  behavior?: Behavior
  primary?: string
  doc: string
}
export type Playback = {
  node: string
  open: boolean
  history: string[]
  controls: [string, string][]
  runtime?: SessionState
  feedback: string
  draft?: { button: string; value: string }
}
export type PlaybackOptions = { saved?: Playback; onChange?: (snapshot: Playback) => void }
type StoredWorkspace = {
  entries: string[]
  view?: string
  warnings: string[]
  legacy: { key: string; title: string; brief?: string; brand?: boolean; rounds: Round[] }[]
  unfinished: { key: string; round: Round }[]
  isolated: string[]
}
declare global {
  interface Window {
    studioWorkspace: {
      load: () => { ok: boolean; data: StoredWorkspace }
      save: (snapshot: { entries: string[]; view: string }) => { ok: boolean }
    }
    playPanorama: (nodes: PlayerNode[], start?: number, options?: PlaybackOptions) => void
  }
}
