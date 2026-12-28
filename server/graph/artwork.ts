import { randomUUID } from 'node:crypto'
import { parseDocument } from 'htmlparser2'

type Node = ReturnType<typeof parseDocument>['children'][number]
type Tag = Extract<Node, { attribs: unknown }>

// Static drawings only. Reconstruct each element from known geometry and
// paint attributes. Never pass SVG input, CSS, arbitrary ids or links through
// the HTML allowlist. A gradient can refer only to stops in this drawing.
const geometry: Record<string, string> = {
  svg: 'width height',
  g: '',
  path: '',
  rect: 'x y width height rx ry',
  circle: 'cx cy r',
  ellipse: 'cx cy rx ry',
  line: 'x1 x2 y1 y2',
  polygon: '',
  polyline: '',
  defs: '',
  linearGradient: 'x1 y1 x2 y2',
  radialGradient: 'cx cy r fx fy fr',
  stop: 'offset',
}

const safeId = /^[A-Za-z_][\w-]{0,63}$/
const number = /^-?(?:\d{1,4}(?:\.\d{1,6})?|\.\d{1,6})%?$/
const paint = /^(?:none|transparent|currentColor|white|black|#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8})$/i
const transform = /^(?:(?:translate|scale|rotate|matrix|skewX|skewY)\([\d., +\-]+\)\s*){1,6}$/
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function compile(root: Tag, index: number) {
  const box = root.attribs.viewbox?.trim().split(/[\s,]+/)
  if (
    box?.length !== 4 ||
    box.some((v) => !number.test(v) || v.endsWith('%')) ||
    !(Number(box[2]) > 0 && Number(box[3]) > 0)
  )
    return ''
  const ids = new Map<string, string>()
  const defined = new Set<string>()
  const identify = (id: string) => {
    if (!ids.has(id)) ids.set(id, 'pfv-' + index + '-' + ids.size)
    return ids.get(id)!
  }
  let invalid = false
  let count = 0
  let shapes = 0
  const visit = (node: Node, parent: string, depth: number): string => {
    if (invalid || node.type === 'comment' || (node.type === 'text' && !node.data.trim())) return ''
    if (node.type !== 'tag' || ++count > 180 || depth > 10 || !Object.hasOwn(geometry, node.name)) {
      invalid = true
      return ''
    }
    const tag = node.name,
      a = node.attribs
    const gradient = tag === 'linearGradient' || tag === 'radialGradient'
    if (
      (tag === 'svg') !== (node === root) ||
      (tag === 'stop') !== (parent === 'linearGradient' || parent === 'radialGradient') ||
      gradient !== (parent === 'defs') ||
      !['', 'g', 'svg', 'defs', 'linearGradient', 'radialGradient'].includes(parent)
    ) {
      invalid = true
      return ''
    }
    const values = new Map<string, string>()
    if (tag === 'svg') {
      values.set('viewBox', box.join(' '))
      values.set('width', '100%')
      values.set('role', 'img')
      if (a['aria-label']) values.set('aria-label', a['aria-label'].slice(0, 100))
    } else if (gradient) {
      if (!safeId.test(a.id || '') || defined.has(a.id)) invalid = true
      else {
        defined.add(a.id)
        values.set('id', identify(a.id))
      }
      if (a.gradientunits === 'userSpaceOnUse') values.set('gradientUnits', a.gradientunits)
    } else if (!['stop', 'defs', 'g'].includes(tag)) {
      shapes++
    }
    const metrics = (geometry[tag] + ' opacity fill-opacity stroke-opacity stop-opacity stroke-width').split(
      ' ',
    )
    for (const name of metrics) {
      const v = a[name]
      if (name && v && number.test(v)) values.set(name, v)
    }
    for (const name of ['fill', 'stroke', 'stop-color', 'color']) {
      const v = a[name]
      if (!v) continue
      const link = /^url\(#([A-Za-z_][\w-]{0,63})\)$/.exec(v)
      if (paint.test(v)) values.set(name, v)
      else if (
        link &&
        !gradient &&
        (name === 'fill' || name === 'stroke') &&
        tag !== 'stop' &&
        tag !== 'defs'
      )
        values.set(name, 'url(#' + identify(link[1]) + ')')
      else invalid = true
    }
    if (tag === 'path') {
      if (!a.d || a.d.length > 6000 || !/^[Mm][AaCcHhLlMmQqSsTtVvZz\d.,\s+-]+$/.test(a.d)) invalid = true
      else values.set('d', a.d)
    }
    if (tag === 'polygon' || tag === 'polyline') {
      if (!a.points || a.points.length > 4000 || !/^[\d.,+\s-]+$/.test(a.points)) invalid = true
      else values.set('points', a.points)
    }
    if (a.transform && a.transform.length < 180 && transform.test(a.transform))
      values.set('transform', a.transform)
    for (const [name, choices] of [
      ['stroke-linecap', ['round', 'square', 'butt']],
      ['stroke-linejoin', ['round', 'bevel', 'miter']],
      ['fill-rule', ['evenodd', 'nonzero']],
    ] as const)
      if (choices.some((value) => value === a[name])) values.set(name, a[name])
    const attrs = [...values].map(([k, v]) => ' ' + k + '="' + escape(v) + '"').join('')
    return (
      '<' +
      tag +
      attrs +
      '>' +
      node.children.map((child) => visit(child, tag, depth + 1)).join('') +
      '</' +
      tag +
      '>'
    )
  }
  const result = visit(root, '', 0)
  if (invalid || !shapes || ids.size !== defined.size || result.length > 36000) return ''
  return result
}

export function withArtwork(html: string, scrub: (markup: string) => string) {
  if (!/<svg\b/i.test(html)) return scrub(html)
  const doc = parseDocument(html, {
    withStartIndices: true,
    withEndIndices: true,
    recognizeSelfClosing: true,
  })
  const token = 'pfvector-' + randomUUID() + '-'
  const vectors: string[] = []
  const chunks: string[] = []
  let from = 0
  const stack = [...doc.children].reverse()
  while (stack.length) {
    const node = stack.pop()!
    if (node.type !== 'tag') continue
    if (node.name !== 'svg') {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
      continue
    }
    const { startIndex: start, endIndex: end } = node
    if (start === null || end === null || start < from || end < start) continue
    chunks.push(html.slice(from, start))
    from = end + 1
    // The trusted icon expansion runs again in frameDoc. Do not retain
    // its inline SVG when measurement serializes the browser's DOM.
    const icon = node.parent?.type === 'tag' && node.parent.name === 'i' && node.parent.attribs['data-icon']
    if (icon || vectors.length >= 12 || end - start > 42000) continue
    const drawing = compile(node, vectors.length)
    if (drawing) {
      // Restore only intact elements, never strings inside HTML attributes.
      chunks.push('<span class="' + token + vectors.length + '"></span>')
      vectors.push(drawing)
    }
  }
  chunks.push(html.slice(from))
  const result = scrub(chunks.join(''))
  return result.replace(
    new RegExp('<span class="' + token + '(\\d+)"></span>', 'g'),
    (_, n) => vectors[Number(n)] || '',
  )
}
