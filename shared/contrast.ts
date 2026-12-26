// Called inside the offline browser on new proposals, and on detached templates
// after a palette change. Keep this function self-contained for page.evaluate.
// Only adjust text on known flat surfaces. No palette, copy or layout changes.
export function refineContrast(fragment: DocumentFragment | HTMLElement | null = null) {
  const root = fragment || document.body
  const metrics = {
    parse(value: string) {
      if (!/^rgba?\(/.test(value)) return null
      const [r, g, b, a = 1] = value.match(/[\d.]+/g)!.map(Number)
      return { rgb: [r, g, b], a }
    },
    blend(from: number[], to: number[], amount: number) {
      return from.map((c, i) => Math.round(c + (to[i] - c) * amount))
    },
    light(rgb: number[]) {
      const [r, g, b] = rgb
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    },
    ratio(fg: number[], bg: number[]) {
      const q = this.light(fg) / this.light(bg)
      return Math.max(q, 1 / q)
    },
  }
  let changed = 0
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (
      el.closest('svg') ||
      !Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
    )
      continue
    let color = '',
      size = 0
    const layers: { rgb: number[]; a: number }[] = []
    let solid = false
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const s = fragment ? node.style : getComputedStyle(node)
      if (
        (s.opacity && s.opacity !== '1') ||
        (s.textShadow && s.textShadow !== 'none') ||
        (s.backgroundImage && s.backgroundImage !== 'none') ||
        (s.mixBlendMode && s.mixBlendMode !== 'normal')
      )
        break
      if (!color) color = s.color
      if (!size && s.fontSize.endsWith('px')) size = parseFloat(s.fontSize)
      const fill = metrics.parse(s.backgroundColor)
      if (fill && fill.a > 0) {
        layers.push(fill)
        if (fill.a === 1) {
          solid = true
          break
        }
      }
    }
    const ink = metrics.parse(color)
    if (!solid || !ink || ink.a === 0) continue
    const bg = layers
      .reverse()
      .reduce((base, layer) => metrics.blend(base, layer.rgb, layer.a), [255, 255, 255])
    const painted = metrics.blend(bg, ink.rgb, ink.a)
    const minimum = (size || 14) < 14 ? 4.5 : 3
    const current = metrics.ratio(painted, bg)
    if (current >= minimum) continue
    // An invisible label in the original proposal needs a redraw. After a
    // theme remap the original designer didn't choose the new background.
    if (!fragment && current === 1) continue
    const black = [0, 0, 0],
      white = [255, 255, 255]
    const end = metrics.ratio(black, bg) > metrics.ratio(white, bg) ? black : white
    // Preserve translucent brand ink by first increasing coverage. For an
    // opaque tint, move only as far toward the legible pole as necessary.
    for (let i = 1; i <= 40; i++) {
      const a = i <= 20 ? ink.a + ((1 - ink.a) * i) / 20 : 1
      const rgb = i <= 20 ? ink.rgb : metrics.blend(ink.rgb, end, (i - 20) / 20)
      if (metrics.ratio(metrics.blend(bg, rgb, a), bg) < minimum + 0.05) continue
      el.style.color = 'rgba(' + rgb.join(',') + ',' + a + ')'
      changed++
      break
    }
  }
  return changed
}
