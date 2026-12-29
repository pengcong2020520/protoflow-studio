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

// Detect a non-interactive index next to a stack of larger readouts. Work
// with text positions, not copy or element names. A narrow sidebar on its
// own, or a single large heading, is not a repeated split composition.
function splitColumns(boxes: FrameLayout) {
  const sides = new Set<number>()
  if (!boxes.some(([k, , y, w, h]) => k === 2 && w >= W * 0.4 && h >= 32 && y > H * 0.6)) return sides
  const columns = boxes.filter(
    ([k, , y, w, h]) => !k && y < H * 0.35 && w >= W * 0.18 && w <= W * 0.8 && h >= H * 0.45,
  )
  const levels = ([, x, y, w, h]: number[], minHeight: number) =>
    boxes.flatMap(([k, left, top, width, height]) =>
      k === 1 &&
      height >= minHeight &&
      left >= x - 1 &&
      left + width <= x + w + 1 &&
      top >= y - 1 &&
      top + height <= y + h + 1
        ? [top + height / 2]
        : [],
    )
  const wideColumns = columns
    .filter((c) => c[3] >= W * 0.44)
    .filter((c) => {
      const line = levels(c, H * 0.04)
      return line.length >= 2 && Math.max(...line) - Math.min(...line) >= c[4] * 0.18
    })
  if (!wideColumns.length) return sides
  for (const small of columns) {
    const [, x, y, w, h] = small
    if (w > W * 0.4) continue
    const side = x < W * 0.1 ? -1 : x + w > W * 0.9 ? 1 : 0
    if (!side || sides.has(side)) continue
    const rows = levels(small, 0)
    if (rows.length < 3) continue
    const start = Math.min(...rows),
      end = Math.max(...rows)
    if (end - start < h * 0.55 || !rows.some((v) => v - start > h * 0.18 && end - v > h * 0.18)) continue
    for (const wide of wideColumns) {
      const [, left, top, width, height] = wide
      const gap = side < 0 ? left - x - w : x - left - width
      if (
        width + w < W * 0.8 ||
        gap < -1 ||
        gap > W * 0.1 ||
        Math.abs(top - y) > H * 0.06 ||
        Math.abs(top + height - y - h) > H * 0.06
      )
        continue
      sides.add(side)
      break
    }
  }
  return sides
}

// A sparse feature area, a broad heading at or below its lower edge, a
// full row of separated captions and a wide action. Require the whole
// reading sequence. Matching the area alone would reject unrelated art.
function featureStack(boxes: FrameLayout) {
  const text = boxes.filter(([k]) => k === 1)
  const areas = text.map(panel)
  const anchors = text.filter(
    ([, x, y, w, h]) =>
      (x < W * 0.19 || x + w > W * 0.81) && y > H * 0.33 && y < H * 0.68 && w >= W * 0.4 && h >= H * 0.04,
  )
  const buttons = boxes.filter(([k, , y, w, h]) => k === 2 && w >= W * 0.4 && h >= 32 && y > H * 0.62)
  if (!buttons.length) return false
  for (const [, , top, , height] of anchors) {
    const art = boxes.some(([k, x, y, w, h]) => {
      if (
        k ||
        y < 0 ||
        y > H * 0.2 ||
        w < W * 0.75 ||
        h < H * 0.27 ||
        h > H * 0.6 ||
        Math.abs(y + h - top) > H * 0.075
      )
        return false
      const area = panel([0, x, y, w, Math.min(h, top - y)])
      return areas.reduce((sum, line) => sum + overlap(area, line), 0) < area.area * 0.2
    })
    if (!art) continue
    const labels = text.filter(
      ([, , y, w, h]) => y >= top + height && y <= top + H * 0.2 && w <= W * 0.36 && h <= H * 0.043,
    )
    for (const [, x, y] of labels) {
      if (x > W * 0.25 || !buttons.some(([, , t]) => t > y + H * 0.05 && t < y + H * 0.22)) continue
      const row = labels.filter(([, , t]) => Math.abs(t - y) < H * 0.013)
      if (
        row.some(([, a]) => a >= x + W * 0.2 && a <= x + W * 0.41) &&
        row.some(([, a]) => a >= x + W * 0.51)
      )
        return true
    }
  }
  return false
}

export function composition(geometry: FrameLayout) {
  return {
    feature: featureStack(geometry),
    splits: splitColumns(geometry),
    stacks: stacks(geometry),
    rails: rails(geometry),
    focal: focalAreas(geometry),
  }
}

export function sharedComposition(a: ReturnType<typeof composition>, b: ReturnType<typeof composition>) {
  if (a.feature && b.feature) return '上部主视觉、下方大标题、横向信息列和主操作的组织重复'
  for (const side of a.splits) if (b.splits.has(side)) return '同侧纵向索引与大字信息列并置，主操作均在下部'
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

type Panel = { x: number; y: number; right: number; bottom: number; area: number }

function panel([, x, y, w, h]: number[]): Panel {
  return { x, y, right: x + w, bottom: y + h, area: w * h }
}

function overlap(a: Panel, b: Panel) {
  const w = Math.min(a.right, b.right) - Math.max(a.x, b.x)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
  return Math.max(w, 0) * Math.max(h, 0)
}

// A large illustration with a few captions is poor evidence that a dense
// text panel shares its style. Estimate text coverage from measured text
// boxes only. Skip screen wrappers, toolbars, empty and clipped regions.
function measuredPanels(boxes: FrameLayout) {
  const text = boxes.filter(([kind]) => kind === 1).map(panel)
  return boxes
    .filter(
      ([kind, x, y, w, h]) =>
        kind === 0 &&
        x >= 0 &&
        y >= 0 &&
        x + w <= W &&
        y + h <= H * 0.9 &&
        w >= W * 0.7 &&
        h >= H / 3 &&
        h <= (2 * H) / 3,
    )
    .map(panel)
    .flatMap((area) => {
      const coverage = text.reduce((sum, line) => sum + overlap(area, line), 0) / area.area
      return coverage ? [{ ...area, coverage: Math.min(coverage, 1) }] : []
    })
}

type MeasuredPanel = ReturnType<typeof measuredPanels>[number]

function matchingPanels(a: MeasuredPanel, b: MeasuredPanel) {
  const intersection = overlap(a, b)
  const union = a.area + b.area - intersection
  return (
    intersection >= (2 * union) / 3 &&
    Math.min(a.coverage, b.coverage) * 5 >= Math.max(a.coverage, b.coverage)
  )
}

// The same broad frame may contain an inset action in one design and a
// separate bottom action in the other. Require a comparable band of controls.
function matchingActions(a: FrameLayout, b: FrameLayout) {
  return a.some(([, x, y, w, h]) =>
    b.some(
      ([, left, top, width, height]) =>
        Math.abs(y + h / 2 - (top + height / 2)) <= H * 0.12 &&
        Math.max(h, height) <= 1.5 * Math.min(h, height) &&
        Math.min(x + w, left + width) - Math.max(x, left) >= Math.min(w, width) / 2,
    ),
  )
}

// Only compare pairs of substantial controls. A generic footer, one small
// toolbar item or extra row actions are insufficient evidence.
function actionPair(boxes: FrameLayout) {
  const rows = boxes.filter(([kind, , , w, h]) => kind === 2 && w >= W * 0.24 && h >= 32)
  if (rows.length !== 2 || rows.some(([, x, y, w, h]) => x < 0 || x + w > W || y < H * 0.48 || y + h > H))
    return
  const [a, b] = rows.sort((a, b) => a[2] - b[2])
  if (b[2] - a[2] >= H * 0.12 && a[2] + a[4] <= b[2]) return { inline: false, rows }
  const [left, right] = rows.sort((a, b) => a[1] - b[1])
  if (
    Math.abs(a[2] - b[2]) > H * 0.015 ||
    a[2] < H * 0.7 ||
    b[2] < H * 0.7 ||
    left[1] + left[3] > right[1] ||
    left[3] + right[3] < W * 0.74 ||
    Math.abs(left[3] - right[3]) < W * 0.1 ||
    Math.abs(left[4] - right[4]) > H * 0.015
  )
    return
  return { inline: true, rows }
}
type Palette = ReturnType<typeof palette>
function pairedControls(a: Palette, b: Palette) {
  const p = a.pair,
    q = b.pair
  if (
    !p ||
    !q ||
    p.inline !== q.inline ||
    a.soft !== b.soft ||
    a.display !== b.display ||
    distance(a.ink, b.ink) > 0.024
  )
    return ''
  if (!p.rows.every((box, i) => matchingActions([box], [q.rows[i]]))) return ''
  if (!p.inline) {
    // A pale panel on white may become a white panel on a pale canvas.
    // Only compare a genuine reversal of roles with matching type and paint.
    const reverse = Math.max(distance(a.surface, b.canvas), distance(b.surface, a.canvas))
    const direct = Math.max(distance(a.canvas, b.canvas), distance(a.surface, b.surface))
    if (
      reverse < 0.023 &&
      reverse * 2 < direct &&
      direct < 0.08 &&
      a.corners === b.corners &&
      distance(a.primary, b.primary) < 0.065 &&
      sameHue(a.primary, b.primary, 30)
    )
      return '底色与内容底色对调，文字、主色、控件轮廓与两层操作位置接近'
  } else if (
    Math.max(distance(a.canvas, b.canvas), distance(a.surface, b.surface)) < 0.023 &&
    p.rows.every(
      (r, i) => Math.abs(r[3] - q.rows[i][3]) < W * 0.08 && Math.abs(r[4] - q.rows[i][4]) < H * 0.015,
    ) &&
    Math.min(a.primary.chroma, b.primary.chroma) > 0.06 &&
    sameHue(a.primary, b.primary, 65) &&
    distance(a.primary, b.primary) < 0.18 &&
    Math.min(
      Math.abs(a.primary.lightness - a.canvas.lightness),
      Math.abs(b.primary.lightness - b.canvas.lightness),
    ) > 0.36
  )
    return '底色、字形、对比与控件轮廓接近，底部主次操作的排列和比例也重复'
  return ''
}

export function palette(v: Visual, boxes: FrameLayout = []) {
  return {
    pair: actionPair(boxes),
    panels: measuredPanels(boxes),
    actions: boxes.filter(([kind, , , w, h]) => kind === 2 && w >= W * 0.4 && h >= 32),
    canvas: tone(v.canvas),
    surface: tone(v.surface),
    ink: tone(v.ink),
    primary: tone(v.primary),
    accent: tone(v.accent),
    display: v.display,
    corners: v.corners,
    soft: v.corners === 'large' || v.corners === 'pill',
  }
}

export function sharedStyle(a: Palette, b: Palette) {
  const paired = pairedControls(a, b)
  if (paired) return paired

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
  // A new accent can leave the same type, contrast and prominent surfaces
  // intact. A matching region is evidence of style only in combination with
  // those signals. It does not on its own establish a repeated layout.
  const contrastA = a.primary.lightness - a.canvas.lightness
  const contrastB = b.primary.lightness - b.canvas.lightness
  if (
    a.soft === b.soft &&
    (a.display === b.display || distance(a.primary, b.primary) < 0.06) &&
    distance(a.surface, b.surface) <= 0.04 &&
    distance(a.ink, b.ink) <= 0.04 &&
    contrastA * contrastB > 0 &&
    Math.abs(contrastA - contrastB) < 0.16 &&
    sameHue(a.primary, b.primary, 120) &&
    matchingActions(a.actions, b.actions) &&
    a.panels.some((x) => b.panels.some((y) => matchingPanels(x, y)))
  )
    return '大面积内容区和操作位置接近，底色、明暗层次及控件轮廓雷同'

  // Replacing a small accent can leave an otherwise identical palette.
  // Require both matching typography and actual control geometry.
  if (
    a.display === b.display &&
    a.corners === b.corners &&
    Math.max(distance(a.canvas, b.canvas), distance(a.surface, b.surface), distance(a.ink, b.ink)) < 0.022 &&
    distance(a.primary, b.primary) < 0.06 &&
    sameHue(a.primary, b.primary, 20) &&
    a.actions.some(([, x, , w, h]) =>
      b.actions.some(
        ([, left, , width, height]) =>
          Math.abs(x + w / 2 - left - width / 2) < W * 0.08 &&
          Math.abs(w - width) < W * 0.15 &&
          Math.abs(h - height) < H * 0.015,
      ),
    )
  )
    return '底色和主色、字形与控件形态近似，宽按钮尺寸也接近'

  return ''
}
