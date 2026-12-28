// Sibling wrappers can carry the indicator outside a button. Only move
// decoration shared by the same mutually exclusive set, never its labels.
type Option = { el: HTMLElement; selected: boolean }

function accents(boxes: HTMLElement[], pick: number) {
  const edge = ['borderLeft', 'borderRight', 'borderTop', 'borderBottom'] as const
  const rest = boxes.filter((_, i) => i !== pick)
  // Require one unambiguous edge of identical width/style. Do not move
  // separators, different swatch colors, or a border around an illustration.
  const sides = edge.filter((side) => {
    const style = boxes[pick].style
    return (
      style[`${side}Style`] &&
      style[`${side}Style`] !== 'none' &&
      style[`${side}Style`] !== 'hidden' &&
      parseFloat(style[`${side}Width`]) !== 0 &&
      style[`${side}Color`] &&
      rest.every(
        ({ style: s }) =>
          s[`${side}Style`] === style[`${side}Style`] &&
          s[`${side}Width`] === style[`${side}Width`] &&
          s[`${side}Color`] &&
          s[`${side}Color`] === rest[0].style[`${side}Color`] &&
          s[`${side}Color`] !== style[`${side}Color`],
      )
    )
  })
  if (sides.length !== 1) return
  const prop = `${sides[0]}Color` as const
  const active = boxes[pick].style[prop],
    normal = rest[0].style[prop]
  return (from: HTMLElement, to: HTMLElement) => {
    from.style[prop] = normal
    to.style[prop] = active
  }
}

function disclosure(group: Option[], boxes: HTMLElement[], pick: number) {
  const host = boxes[pick],
    panel = host.lastElementChild
  if (
    !panel?.matches('[data-part]') ||
    !panel.textContent?.trim() ||
    panel.querySelector('button') ||
    !boxes.every(
      (box, i) =>
        box.firstElementChild === group[i].el &&
        box.children.length === (i === pick ? 2 : 1) &&
        !['absolute', 'fixed'].includes(box.style.position),
    )
  )
    return
  const marks = group.map(({ el }) => el.lastElementChild)
  const alt = marks.find((_, i) => i !== pick)?.getAttribute('data-icon')
  if (
    !alt ||
    alt === 'check' ||
    !marks.every(
      (m, i) =>
        m?.matches('i[data-icon]:not([data-part])') &&
        !m.textContent?.trim() &&
        m.getAttribute('data-icon') === (i === pick ? 'check' : alt),
    )
  )
    return
  // Only a single expanded item has a detail panel and a checkmark.
  // Keep the same nodes so their text and layer bindings stay valid.
  const glyphs = marks as Element[]
  const marker = glyphs[pick]
  const outer = [
    'background-color',
    'border-radius',
    'padding',
    'border-left',
    'border-right',
    'border-top',
    'border-bottom',
    'box-shadow',
  ]
  const inner = ['height', 'padding']
  const copy = (from: HTMLElement, to: HTMLElement, props: string[]) => {
    const css = props.map((k) => [k, from.style.getPropertyValue(k)])
    return () => {
      for (const [k, v] of css) to.style.setProperty(k, v)
    }
  }
  const apply = group.map(({ el }, i) => {
    const changes = [
      copy(host, boxes[i], outer),
      copy(boxes[i], host, outer),
      copy(group[pick].el, el, inner),
      copy(el, group[pick].el, inner),
    ]
    return () => changes.forEach((fn) => fn())
  })
  let last = pick
  return (next: number) => {
    if (next !== last) {
      if (last !== pick) group[last].el.append(glyphs[last])
      if (next !== pick) group[pick].el.append(glyphs[next])
      group[next].el.append(marker)
      boxes[next].append(panel)
      last = next
    }
    if (next !== pick) apply[next]()
  }
}

export function optionFrame(group: Option[], remember: (el: HTMLElement) => void) {
  const pick = group.findIndex((r) => r.selected)
  const boxes = group.map(({ el }) => el.parentElement!)
  if (
    pick < 0 ||
    group.length < 2 ||
    new Set(boxes).size !== boxes.length ||
    !boxes.every(
      (e) =>
        e?.parentElement &&
        e.parentElement === boxes[0].parentElement &&
        e.tagName === boxes[0].tagName &&
        e.querySelectorAll('button').length === 1 &&
        !e.matches('[role="img"]') &&
        !e.querySelector('[role="img"]'),
    )
  )
    return
  const panel = disclosure(group, boxes, pick)
  const accent = panel ? undefined : accents(boxes, pick)
  if (!panel && !accent) return
  return {
    boxes,
    render() {
      const on = group.findIndex((r) => r.el.getAttribute('aria-pressed') === 'true')
      const next = on < 0 ? pick : on
      if (next !== pick) {
        remember(boxes[pick])
        remember(boxes[next])
      }
      if (panel) panel(next)
      else if (next !== pick) accent?.(boxes[pick], boxes[next])
    },
  }
}

// Some mutually exclusive controls contain an empty outlined element that
// reserves space even when transparent. Only treat it as a selection mark if
// every option has the same outline and the initial selection explains all
// of their opacities. Never move or recolor artwork or distinct swatches.
export function optionOutline(group: Option[], remember: (el: HTMLElement) => void) {
  const marks: { el: HTMLElement; display: string }[] = []
  let outline: string | undefined
  for (const { el, selected } of group) {
    const candidates = [
      ...el.querySelectorAll<HTMLElement>(':scope > [data-part]:empty:not([data-icon]):not([hidden])'),
    ].filter((m) => {
      const s = m.style
      return (
        s.width &&
        s.height &&
        s.borderStyle === 'solid' &&
        parseFloat(s.borderWidth) > 0 &&
        !s.backgroundImage &&
        !s.backgroundColor &&
        s.display !== 'none' &&
        !s.visibility
      )
    })
    if (candidates.length !== 1) return
    const mark = candidates[0],
      s = mark.style
    const shape = [s.width, s.height, s.border, s.borderRadius].join('|')
    if (!s.border || (outline && shape !== outline) || Number(s.opacity || 1) !== Number(selected)) return
    outline = shape
    marks.push({ el: mark, display: s.display })
  }
  for (const { el } of marks) remember(el)
  return () => {
    const active = group.map(({ el }) => el.getAttribute('aria-pressed') === 'true')
    if (active.filter(Boolean).length !== 1) return
    // Keep the footprint stable even if a visibility rule requested
    // display:none or left an obsolete marker permanently visible.
    marks.forEach(({ el, display }, i) => {
      el.style.display = display
      el.style.opacity = active[i] ? '1' : '0'
    })
  }
}
