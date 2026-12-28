import type { Visual } from '../../shared/contracts'
import type { FrameLayout } from '../../shared/project'
import { H, W } from '../../shared/layout'

// The same dominant slab with its one wide action at the same coordinates
// can survive replacing everything below it by a grid, timeline or list.
// Exclude global header/footer controls and repeated full-width list rows.
function focalAreas(boxes: FrameLayout) {
  const actions = boxes.filter(
    ([kind, , y, w, h]) => kind === 2 && w >= W * 0.5 && y > H * 0.12 && y + h < H * 0.82,
  )
  return boxes.flatMap(([kind, x, y, w, h]) => {
    if (kind || w < W * 0.65 || h < H * 0.23 || h > H * 0.62) return []
    const inside = actions.filter(
      ([, left, top, width, height]) =>
        left >= x - 1 && left + width <= x + w + 1 && top >= y - 1 && top + height <= y + h + 1,
    )
    if (inside.length !== 1) return []
    const [, left, top, width, height] = inside[0]
    return [{ y, h, x: x + w / 2, buttonX: left + width / 2, buttonY: top + height / 2 }]
  })
}

// Use the measured boxes, never a direction name, generated copy or DOM order.
// A panel alone (or a common bottom bar) is not a composition. Locate a broad
// action region next to a run of aligned rows, even if the clickable areas
// change from a text label to a full-width row.
function stacks(boxes: FrameLayout) {
  const wide = boxes.filter(([kind, , , width]) => kind !== 1 && width >= W * 0.69)
  const rows = wide.filter(([, , , , h]) => h >= H * 0.05 && h <= H * 0.15)
  const stacks: { y: number; h: number; start: number; end: number; sign: number }[] = []
  for (const [kind, x, y, w, h] of wide) {
    if (kind || h < H * 0.24 || h > H * 0.65) continue
    if (!boxes.some(([role, , top, , height]) => role === 2 && top >= y - 1 && top + height <= y + h + 1))
      continue
    for (const sign of [1, -1]) {
      const edge = sign > 0 ? y + h : y
      const near = rows.filter(
        ([, left, top, width, height]) =>
          Math.abs(left - x) <= W * 0.08 &&
          Math.abs(width - w) <= W * 0.12 &&
          (sign > 0 ? top >= edge - 2 : top + height <= edge + 2),
      )
      near.sort((a, b) => sign * (a[2] - b[2]))
      let start = 0,
        end = edge,
        count = 0
      for (const [, , top, , height] of near) {
        const from = sign > 0 ? top : top + height
        const gap = (from - end) * sign
        if (gap < -2) continue // wrappers of the same row count once
        if (gap > H * (count ? 0.045 : 0.105)) break
        if (!count) start = from
        end = from + sign * height
        count++
      }
      if (count >= 2) stacks.push({ y, h, start, end, sign })
    }
  }
  return stacks
}

// Require both an extended side column with several vertically distributed
// actions and a neighbouring work area. A floating button or toolbar is not a rail.
function rails(boxes: FrameLayout) {
  const result = new Set<number>()
  for (const [kind, x, y, w, h] of boxes) {
    if (kind || w < W * 0.13 || w > W * 0.4 || h < H * 0.57) continue
    const side = x < W * 0.1 ? -1 : x + w > W * 0.9 ? 1 : 0
    if (!side) continue
    const controls = boxes.filter(
      ([role, left, top, width, height]) =>
        role === 2 && left >= x - 2 && left + width <= x + w + 2 && top >= y - 2 && top + height <= y + h + 2,
    )
    const levels = controls.map((r) => r[2])
    if (levels.length < 3 || Math.max(...levels) - Math.min(...levels) < H * 0.18) continue
    if (
      boxes.some(
        ([role, left, top, width, height]) =>
          !role &&
          width >= W * 0.44 &&
          (side < 0 ? left >= x + w - 2 : left + width <= x + 2) &&
          Math.min(top + height, y + h) - Math.max(top, y) >= H * 0.43,
      )
    )
      result.add(side)
  }
  return result
}

export function composition(geometry: FrameLayout) {
  return { stacks: stacks(geometry), rails: rails(geometry), focal: focalAreas(geometry) }
}

export function sharedComposition(a: ReturnType<typeof composition>, b: ReturnType<typeof composition>) {
  for (const side of a.rails) if (b.rails.has(side)) return '同侧纵向操作栏与相邻主工作区的组织重复'
  if (
    a.stacks.some((x) =>
      b.stacks.some(
        (y) =>
          x.sign === y.sign &&
          Math.abs(x.y - y.y) < H * 0.09 &&
          Math.abs(x.h - y.h) < H * 0.09 &&
          Math.abs(x.start - y.start) < H * 0.09 &&
          Math.abs(x.end - y.end) < H * 0.12,
      ),
    )
  )
    return '大块操作区和多行列表的顺序、占比和位置过近'
  if (
    a.focal.some((x) =>
      b.focal.some(
        (y) =>
          Math.abs(x.y - y.y) < H * 0.055 &&
          Math.abs(x.h - y.h) < H * 0.075 &&
          Math.abs(x.x - y.x) < W * 0.11 &&
          Math.abs(x.buttonX - y.buttonX) < W * 0.13 &&
          Math.abs(x.buttonY - y.buttonY) < H * 0.045,
      ),
    )
  )
    return '主内容区和宽按钮的视觉重心重合，需同时改变区域比例与操作入口位置'
  return ''
}

// OKLab keeps differences between dark and light tones comparable. Compare
// roles, not the closest individual swatch or a colour name.
function tone(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { lightness, x, y, chroma: Math.hypot(x, y), hue: Math.atan2(y, x) }
}
type Tone = ReturnType<typeof tone>
function distance(a: Tone, b: Tone) {
  return Math.hypot(a.lightness - b.lightness, a.x - b.x, a.y - b.y)
}
function sameHue(a: Tone, b: Tone, degrees: number) {
  if (Math.min(a.chroma, b.chroma) < 0.025) return Math.max(a.chroma, b.chroma) < 0.035
  return Math.cos(a.hue - b.hue) >= Math.cos((degrees * Math.PI) / 180)
}

export function palette(v: Visual) {
  return {
    canvas: tone(v.canvas),
    surface: tone(v.surface),
    ink: tone(v.ink),
    primary: tone(v.primary),
    accent: tone(v.accent),
    display: v.display,
    soft: v.corners === 'large' || v.corners === 'pill',
  }
}

export function sharedStyle(a: ReturnType<typeof palette>, b: ReturnType<typeof palette>) {
  if (
    distance(a.canvas, b.canvas) > 0.04 ||
    distance(a.surface, b.surface) > 0.045 ||
    distance(a.ink, b.ink) > 0.065 ||
    (a.soft !== b.soft && a.display !== b.display)
  )
    return ''
  if (
    distance(a.primary, b.primary) < 0.11 &&
    distance(a.accent, b.accent) < 0.075 &&
    sameHue(a.primary, b.primary, 20) &&
    sameHue(a.accent, b.accent, 20)
  )
    return '底色与文字层次接近，主辅用色及字形或控件轮廓雷同'
  // Reversing colour roles can change the whole feel of the page. Only
  // veto a swap if the foundation tones are also nearly indistinguishable.
  if (
    Math.max(distance(a.canvas, b.canvas), distance(a.surface, b.surface), distance(a.ink, b.ink)) <= 0.03 &&
    a.soft === b.soft &&
    Math.min(a.primary.chroma, b.primary.chroma, a.accent.chroma, b.accent.chroma) >= 0.04 &&
    sameHue(a.primary, b.accent, 12) &&
    sameHue(b.primary, a.accent, 12) &&
    !sameHue(a.primary, b.primary, 45) &&
    Math.min(distance(a.primary, b.accent), distance(b.primary, a.accent)) < 0.07
  )
    return '底色、明暗层次和控件轮廓接近，主辅色只是互换角色'
  return ''
}
