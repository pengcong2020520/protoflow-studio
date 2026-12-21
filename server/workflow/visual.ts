import type { Visual } from '../../shared/contracts'
import { faces, radii } from '../../shared/visual'
import { iconNames } from '../../shared/icons'
import { clean } from '../graph/sanitize'

// The model art-directs each project. Keep the vocabulary open, and separate
// art direction from the three independently varied interaction recipes.
export function directionTask(compare: boolean, previous: Visual[]) {
  if (!compare)
    return '按用户提供的平台、参考图和已选页面提炼一套统一视觉。三版 visual 相同，均遵循已有品牌的色彩、字体、间距、控件与图形风格。'
  return (
    '为同一业务与同一组关键数据设计 3 个截然不同的产品视觉方向。缩小到缩略图时也能一眼分清，三者的主色、display 字体（枚举值三者互不相同）、corners 形状、排版节奏和主视觉构图要显著不同。至少一个明亮、一个深色。' +
    (previous.length
      ? '沿全新的美术方向探索，不得复用 excludedVisuals 的主色、名称、标志性图形与材质。可用瑞士网格、半透明柔光、木刻版画、复古像素、印花手账、运动海报等，按业务自由创作。'
      : '由业务和受众决定三种设计语言及顺序。例如编辑排印与暖色画册、沉浸式夜景与精密仪表、原生极简与瑞士网格、创意印刷与几何插画、柔光玻璃与自然肌理等。每种都要有独立的标志性主视觉、专属材质与字体设计，避免套用固定三种模板。') +
    '请根据领域原创名称、配色和图形，不复刻任何产品。需求中明确指定的视觉约束优先。'
  )
}
export const describeVisual =
  ' visual.name 为用户看得懂的 4–8 字中文风格名，不含功能名称。motif 是一个能用纯 CSS 手绘的、反映本业务的具体标志性图形及构图方法；treatment 写清留白密度、线条、层次、控件与材质。配色均为 #RRGGBB，canvas 是整页底色，surface 承载内容，ink 为其上可读正文，primary 与 onPrimary 是主按钮底色与前景，accent 是撞色。'
export const paintTask =
  ' 严格执行 visual 的设计语言。根 div 铺满 375×706，背景 var(--canvas)，正文 var(--ink)，标题或主数字 font-family:var(--display)，控件圆角 var(--radius)，主操作 var(--primary) 配 var(--onPrimary)，辅助色 var(--accent)，表面 var(--surface)。变量由系统注入，不要自行定义。正文 13–17px，重点数字可用 44–80px，精心安排视线顺序。用定位元素、渐变、裁剪、多层圆弧或几何形状等 CSS 体现 motif。首屏有一个辨识度强的视觉中心，次页提取局部特征即可。不要把指令写到 UI 里。避免通篇堆叠相同白卡、标签或多余说明。图标用 <i data-icon="名称"></i>，可选 ' +
  iconNames.join('/') +
  '，图标随字号缩放。不输出 svg、图像或表情。'
export const carryTask =
  ' 若有 visual，所有新增页面都要延续该视觉的色板、字体、形状、图形语汇和材质。次页根据功能重新构图，装饰减量，无需重复首屏主图。' +
  paintTask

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
export function readable(v: Visual): Visual {
  const foreground = (bg: string, ink: string) =>
    contrast(bg, ink) >= 4.5 ? ink : contrast(bg, '#FFFFFF') >= 4.5 ? '#FFFFFF' : '#000000'
  return { ...v, ink: foreground(v.canvas, v.ink), onPrimary: foreground(v.primary, v.onPrimary) }
}
function closeColor(a: string, b: string) {
  return [1, 3, 5].every(
    (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 24,
  )
}
function sameLook(a: Visual, b: Visual) {
  const key = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  for (const field of ['name', 'motif', 'treatment'] as const)
    if (key(a[field]) === key(b[field])) return true
  if (a.primary.toLowerCase() === b.primary.toLowerCase()) return true
  return (
    closeColor(a.canvas, b.canvas) &&
    closeColor(a.primary, b.primary) &&
    (closeColor(a.accent, b.accent) || a.display === b.display || a.corners === b.corners)
  )
}
export function distinct(directions: Visual[], history: Visual[]) {
  if (directions.length !== 3) return false
  const previous = [...history]
  for (const v of directions) {
    if (previous.some((old) => sameLook(v, old))) return false
    previous.push(v)
  }
  if (
    new Set(directions.map((v) => v.display)).size !== 3 ||
    new Set(directions.map((v) => v.corners)).size < 2
  )
    return false
  const lights = directions.map((v) => lightness(v.canvas))
  return Math.max(...lights) - Math.min(...lights) > 0.38
}
// Resolve only typed, validated tokens. Generated HTML stays self-contained
// when reused as a reference, rendered in the browser or exported.
export function painted(html: string, v?: Visual) {
  if (!v) return clean(html)
  const tokens = {
    canvas: v.canvas,
    ink: v.ink,
    primary: v.primary,
    onPrimary: v.onPrimary,
    surface: v.surface,
    accent: v.accent,
    display: faces[v.display],
    radius: radii[v.corners] + 'px',
  }
  const resolved = html.replace(/var\(\s*--([a-zA-Z]+)\s*\)/g, (m, k: string) =>
    Object.hasOwn(tokens, k) ? tokens[k as keyof typeof tokens] : m,
  )
  return clean(resolved)
}

// A changed plan alone does not count: reject candidates that ignore their palette.
export function usesPalette(html: string, v: Visual) {
  const css = html.toLowerCase().replace(/\s/g, '')
  return [v.canvas, v.primary].every((c) => {
    const rgb = c
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16))
      .join(',')
    return (
      css.includes(c.toLowerCase()) || css.includes('rgb(' + rgb + ')') || css.includes('rgba(' + rgb + ',')
    )
  })
}
