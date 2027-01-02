// A movable accent is a separate overlay drawn on top of a longer path.
// Reuse only its authored segments and vertices. No SVG data, selectors or
// coordinates are accepted from the interaction plan.
type Point = [number, number]

function split(path: Element) {
  const d = path.getAttribute('d')?.trim()
  if (!d || d.length > 1800 || !/^M[LCQ\d.,\s+\-]+$/.test(d)) return
  const numbers = d.match(/[MLCQ]|[+-]?(?:\d+\.\d+|\d+|\.\d+)/g)
  if (!numbers || numbers.length > 256 || numbers.join('') !== d.replace(/[,\s]/g, '')) return
  const points: Point[] = []
  const segments: string[] = []
  let command = ''
  for (let i = 0; i < numbers.length;) {
    if (/^[MLCQ]$/.test(numbers[i])) command = numbers[i++]
    if (!command || (points.length && command === 'M')) return
    const count = command === 'C' ? 6 : command === 'Q' ? 4 : 2
    const coords = numbers.slice(i, i + count).map(Number)
    if (coords.length !== count || coords.some((x) => !Number.isFinite(x) || Math.abs(x) > 9999)) return
    i += count
    if (points.length) segments.push('M ' + points.at(-1)!.join(' ') + ' ' + command + ' ' + coords.join(' '))
    points.push([coords[count - 2], coords[count - 1]])
    if (command === 'M') command = 'L'
  }
  return { points, segments }
}

function aligned(a: Element, b: Element) {
  if (a === b || a.getAttribute('viewBox') !== b.getAttribute('viewBox')) return false
  const x = a.getBoundingClientRect(),
    y = b.getBoundingClientRect()
  return (
    x.width > 0 &&
    x.height > 0 &&
    (['left', 'top', 'width', 'height'] as const).every((k) => Math.abs(x[k] - y[k]) < 0.5)
  )
}

function track(el: HTMLElement) {
  const svg = el.querySelector(':scope > svg[role="img"]:only-child')
  const path = svg?.querySelector(':scope > path[stroke="currentColor" i][fill="none"]:not([transform])')
  const marker = svg?.querySelector(':scope > :is(circle,ellipse):not([transform])')
  if (!svg || !path || !marker || svg.children.length !== 2 || svg.hasAttribute('transform')) return
  const active = split(path)
  if (!active || active.segments.length !== 1) return
  const original = path.getAttribute('d')!
  const cx = marker.getAttribute('cx'),
    cy = marker.getAttribute('cy')
  if (cx === null || cy === null || !active.points.some(([x, y]) => x === Number(cx) && y === Number(cy)))
    return
  let match: ReturnType<typeof split>
  for (const drawing of el.ownerDocument.querySelectorAll('svg[role="img"]:not([transform])')) {
    if (!aligned(svg, drawing)) continue
    for (const other of drawing.querySelectorAll(':scope > path[fill="none"][stroke]:not([transform])')) {
      const full = split(other)
      if (
        !full ||
        full.segments.length < 2 ||
        full.segments.length > 32 ||
        !full.segments.includes(active.segments[0])
      )
        continue
      // A thick casing and the line it outlines can share exactly the same path.
      // Overlapping paths with different continuations are ambiguous.
      if (match && match.segments.join('|') !== full.segments.join('|')) return
      match = full
    }
  }
  if (!match || new Set(match.points.map((p) => p.join(','))).size !== match.points.length) return
  const { points, segments } = match
  const reset = () => {
    path.setAttribute('d', original)
    marker.setAttribute('cx', cx)
    marker.setAttribute('cy', cy)
  }
  return {
    points,
    reset,
    select(value: string) {
      const i = Number(value) - 1
      if (!/^[1-9]\d*$/.test(value) || !points[i]) throw Error('图形位置超出可选范围')
      // The original accent may start, rather than end, at this point.
      if (points[i][0] === Number(cx) && points[i][1] === Number(cy)) return reset()
      path.setAttribute('d', segments[Math.max(0, i - 1)])
      marker.setAttribute('cx', String(points[i][0]))
      marker.setAttribute('cy', String(points[i][1]))
    },
  }
}

export function tracksFor(parts: Map<string, HTMLElement>) {
  const tracks = new Map<string, NonNullable<ReturnType<typeof track>>>()
  for (const [id, el] of parts) {
    const t = track(el)
    if (t) tracks.set(id, t)
  }
  return tracks
}
