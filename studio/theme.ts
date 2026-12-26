import type { Variant, Visual } from '../shared/contracts'
import { refineContrast } from '../shared/contrast'
import { isReturn } from '../shared/destinations'
import { faces, radii } from '../shared/visual'

// Keep the selected layout and its artwork. Only restyle presentation properties,
// never project copy, data-action values, or text that happens to contain a hex code.
const tokens = ['canvas', 'surface', 'ink', 'primary', 'accent', 'onPrimary'] as const
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (v: number[]) => '#' + v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')

function parse(color: string) {
  if (color.startsWith('#')) {
    const s = color.length <= 5 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1)
    return { value: '#' + s.slice(0, 6).toLowerCase(), alpha: s.slice(6) }
  }
  const numbers = color.match(/[\d.]+/g)!.map(Number)
  return {
    value: hex(numbers.slice(0, 3)),
    alpha: numbers[3] === undefined ? '' : hex([255 * numbers[3]]).slice(1),
  }
}
const colors =
  /#(?:[a-f0-9]{8}|[a-f0-9]{6}|[a-f0-9]{4}|[a-f0-9]{3})\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi
const tone = (c: string) => {
  const [r, g, b] = rgb(c)
  return (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255
}
function mix(a: string, b: string, f: number) {
  const y = rgb(b)
  return hex(rgb(a).map((x, i) => x + (y[i] - x) * Math.min(1, Math.max(f, 0))))
}
function fragment(html: string) {
  const t = document.createElement('template')
  t.innerHTML = html
  return t
}
export function fitShortLabels(html: string) {
  const t = fragment(html)
  for (const b of t.content.querySelectorAll('button')) {
    const row = b.parentElement
    const label = b.textContent?.trim() || ''
    if (
      !row ||
      row.style.display !== 'flex' ||
      row.style.flexDirection === 'column' ||
      row.children.length < 3 ||
      label.length < 8 ||
      label.length > 12 ||
      !parseFloat(b.style.flexGrow) ||
      !b.querySelector('i') ||
      parseFloat(b.style.height) > 46
    )
      continue
    b.style.paddingInline = '3px'
    b.style.columnGap = '3px'
    b.style.whiteSpace = 'nowrap'
  }
  return t.innerHTML
}
function solid(value: string) {
  if (!value || !/^(#|rgb)/.test(value)) return ''
  // A translucent selection tint still shows the surface underneath it.
  // Keep the text role of the row instead of applying the filled CTA style.
  const color = parse(value)
  return color.alpha && parseInt(color.alpha, 16) < 192 ? '' : color.value
}

export function visualGuide(visual: Visual, first: string) {
  const template = fragment(first)
  const primary = Array.from(template.content.querySelectorAll('button')).find(
    (b) =>
      solid(b.style.backgroundColor) === visual.primary.toLowerCase() &&
      (parseFloat(b.style.height) || parseFloat(b.style.minHeight) || 44) >= 38,
  )?.style
  const root = template.content.firstElementChild as HTMLElement | null
  return {
    visual,
    font: root?.style.fontFamily || faces[visual.display],
    radius: primary?.borderRadius || radii[visual.corners] + 'px',
    weight: primary?.fontWeight || '600',
    size: primary?.fontSize || '15px',
    height: primary?.height || primary?.minHeight || '',
    shadow: primary?.boxShadow || 'none',
  }
}
export type Guide = ReturnType<typeof visualGuide>

export function alignPage(html: string, source: Visual, guide: Guide) {
  const t = fragment(html)
  const root = t.content.firstElementChild as HTMLElement | null
  if (!root) throw Error('页面内容为空，请重新选择')
  const target = guide.visual
  const roles = tokens.map((k) => ({ key: k, color: source[k].toLowerCase() }))
  const primary = source.primary.toLowerCase()
  const on = new Set<HTMLElement>()
  const inverse = new Set<HTMLElement>()
  const cardRadius = Math.min(20, radii[target.corners])
  const primaryText = source.onPrimary.toLowerCase()
  const fromInk = tone(source.ink),
    fromSurface = tone(source.surface)
  for (const el of t.content.querySelectorAll<HTMLElement>('[style], button')) {
    const st = el.style
    const bg = solid(st.backgroundColor)
    const filled = bg === primary
    if (filled || (!bg && el.parentElement && on.has(el.parentElement))) on.add(el)
    if (bg === source.ink.toLowerCase() || (!bg && el.parentElement && inverse.has(el.parentElement)))
      inverse.add(el)
    const button = el.tagName === 'BUTTON'
    const text = !!el.textContent?.trim()
    const control = button || text
    const isContainer =
      !button && text && (bg === source.surface.toLowerCase() || bg === source.canvas.toLowerCase())
    for (const prop of Array.from(st)) {
      if (!/color|background|border|shadow|outline/.test(prop)) continue
      const old = st.getPropertyValue(prop)
      const next = old.replace(colors, (raw) => {
        const { value, alpha } = parse(raw)
        const foreground = prop === 'color'
        if (
          foreground &&
          inverse.has(el) &&
          (value === primaryText || value === '#ffffff' || value === source.surface.toLowerCase())
        )
          return target.surface + alpha
        // A light design often uses the same white for cards and for button text.
        if (foreground && on.has(el) && (value === primaryText || value === '#ffffff'))
          return target.onPrimary + alpha
        const direct = roles.find(
          (r) =>
            r.color === value &&
            (foreground ? r.key !== 'canvas' && r.key !== 'surface' : r.key !== 'onPrimary'),
        )
        if (
          foreground &&
          !on.has(el) &&
          (value === primaryText || value === '#ffffff') &&
          direct?.key !== 'ink'
        )
          return target.ink + alpha
        if (!foreground && value === '#ffffff' && !direct) return target.surface + alpha
        if (direct) return target[direct.key] + alpha
        if (!control) return raw
        const channels = rgb(value)
        // Rebase neutral dividers and secondary text when changing light/dark mode.
        if (Math.max(...channels) - Math.min(...channels) < 38 && Math.abs(fromInk - fromSurface) > 0.25) {
          if (old.includes('gradient('))
            return (Math.abs(tone(value) - tone(source.canvas)) < 0.12 ? target.canvas : value) + alpha
          const part = (tone(value) - fromSurface) / (fromInk - fromSurface)
          return mix(target.surface, target.ink, part) + alpha
        }
        return raw
      })
      if (next !== old) st.setProperty(prop, next, st.getPropertyPriority(prop))
    }
    if (st.fontFamily || button) st.fontFamily = guide.font
    if (text && parseFloat(st.fontSize) >= 18) st.fontFamily = faces[target.display]
    if (isContainer && st.borderRadius && !st.borderRadius.includes('%') && !st.borderRadius.includes(' ')) {
      st.borderRadius = cardRadius + 'px'
    }
    if (isContainer && st.boxShadow && st.boxShadow !== 'none' && !st.boxShadow.includes('inset'))
      st.boxShadow = '0 3px 12px ' + target.ink + '0c'
    if (!button) continue
    const h = parseFloat(st.height) || parseFloat(st.minHeight) || 0
    const large = h >= 38 || (!h && (filled || el.textContent!.trim().length > 3))
    if (large && (filled || st.borderRadius) && !st.borderRadius.includes('%')) st.borderRadius = guide.radius
    else if (
      st.borderRadius &&
      !st.borderRadius.includes('%') &&
      !st.borderRadius.includes(' ') &&
      !st.borderRadius.includes('calc')
    )
      st.borderRadius = Math.min(cardRadius, h ? h / 2 : 10) + 'px'
    if (filled) {
      st.color = target.onPrimary
      if (large) {
        st.fontWeight = guide.weight
        st.fontSize = guide.size
        st.boxShadow = guide.shadow
        const height = parseFloat(guide.height)
        if (height >= 40 && height <= 52 && h >= 40 && h <= 52 && st.height.endsWith('px'))
          st.height = guide.height
      }
    }
  }
  root.style.backgroundColor = target.canvas
  root.style.color = target.ink
  root.style.fontFamily = guide.font
  refineContrast(t.content)
  return t.innerHTML
}

// Keep artwork and content in place. Reuse an existing back control, or
// attach a compact return to the title row when the layout has room for it.
export function withReturn(html: string, actions: Variant['actions'], guide: Guide) {
  const t = fragment(html),
    root = t.content.firstElementChild
  const old = actions.find(isReturn)
  const buttons = Array.from(t.content.querySelectorAll('button'))
  const el = old && buttons.find((b) => b.dataset.action === old.actionId)
  let row = root?.firstElementChild as HTMLElement | null
  for (let j = 0; row && j < 3; j++) {
    if (
      row.style.display === 'flex' &&
      row.style.flexDirection !== 'column' &&
      row.style.justifyContent === 'space-between'
    )
      break
    row = row.firstElementChild as HTMLElement | null
  }
  if (
    !row ||
    row.style.display !== 'flex' ||
    row.style.flexDirection === 'column' ||
    row.style.justifyContent !== 'space-between' ||
    (el && !row.contains(el))
  )
    return { html, actions }
  const first = row.firstElementChild as HTMLElement | null
  if (
    !first ||
    (!el &&
      (old ||
        first.closest('button') ||
        first.querySelector('button') ||
        row.children.length > 2 ||
        (first.textContent?.trim().length || 0) > 36 ||
        actions.some((a) => a.actionId === 'pf-back')))
  )
    return { html, actions }
  const back = el || t.ownerDocument.createElement('button')
  const v = guide.visual
  // Keep the hit area of an explicitly sized return control. Compact
  // header inserts still need to fit in the available title row.
  const reserved =
    el &&
    [el.style.height, el.style.minHeight].some((value) => value.endsWith('px') && parseFloat(value) >= 44)
  const size = reserved ? 44 : 34
  const margin = reserved ? '0' : '-5px 0'
  back.style.cssText = `display:flex;flex:0 0 ${size}px;align-items:center;justify-content:center;width:${size}px;height:${size}px;margin:${margin};border:1px solid ${v.ink}22;background:${v.surface};color:${v.ink};border-radius:${guide.radius};font-size:18px;padding:0`
  back.innerHTML = '<i data-icon="back"></i>'
  back.setAttribute('aria-label', '返回上一级')
  if (!el) {
    back.dataset.action = 'pf-back'
    const group = t.ownerDocument.createElement('div')
    group.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0'
    first.replaceWith(group)
    group.append(back, first)
    actions = [
      {
        actionId: 'pf-back',
        label: '返回',
        kind: 'back',
        suggestedTargetTitle: '',
        stateDesc: '返回上一级',
      },
      ...actions,
    ]
  }
  return { html: t.innerHTML, actions }
}
