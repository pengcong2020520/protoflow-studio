import type { Project } from './project'
import type { Variant, Visual } from './contracts'

export const displayNames = { serif: '衬线标题', sans: '黑体标题', mono: '等宽数字', rounded: '圆体标题' }
export const cornerNames = { square: '直角', small: '小圆角', large: '大圆角', pill: '胶囊' }
export const faces = {
  serif: 'Georgia, Songti SC, STSong, Noto Serif SC, serif',
  sans: 'Helvetica Neue, PingFang SC, Microsoft YaHei, sans-serif',
  mono: 'SFMono-Regular, Menlo, Consolas, monospace',
  rounded: 'ui-rounded, Arial Rounded MT Bold, Yuanti SC, PingFang SC, sans-serif',
}
export const radii = { square: 0, small: 6, large: 22, pill: 100 }
export function visualOf(p: Project, id: string) {
  const [round, key] = id.split(':')
  return p.rounds.find((r) => r.id === round)?.visuals?.[key as Variant['variantKey']]
}
export function activeVisual(p: Project) {
  const selected = p.selected || p.visualSource
  if (selected) return visualOf(p, selected)
  if (p.brand) return p.rounds.find((r) => r.complete && !r.nodeId && r.visualMode === 'shared')?.visuals?.A
}
export function boardVisual(p: Project) {
  return (p.graph && p.graphVisuals?.[p.graph.version]) || undefined
}
