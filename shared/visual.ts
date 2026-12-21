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

function lightness(hex: string) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string) {
  const x = lightness(a) + 0.05,
    y = lightness(b) + 0.05
  return Math.max(x / y, y / x)
}
// Flag low-contrast pairs in the inspector without changing the model's palette.
export function contrastWarnings(v: Visual) {
  const warnings: string[] = []
  if (contrast(v.canvas, v.ink) < 4.5 || contrast(v.surface, v.ink) < 4.5) warnings.push('正文')
  if (contrast(v.primary, v.onPrimary) < 4.5) warnings.push('主操作文字')
  return warnings
}
