// Runs in the playback document. Locate a single-edge marker without
// interpreting its meaning or inferring which option should be selected.
export function readChoices(frame: HTMLIFrameElement) {
  const doc = frame.contentDocument!
  // The submitted screenshot reloads the document at the initial scroll offset.
  const { scrollX, scrollY } = frame.contentWindow!
  return Array.from(doc.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).flatMap((el) => {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      return []
    const label = el.innerText.trim().replace(/\s+/g, ' ').slice(0, 68)
    const parts: Element[] = [el]
    if (el.parentElement?.querySelectorAll('button').length === 1) parts.push(el.parentElement)
    for (const child of el.querySelectorAll('span,b,strong')) {
      if (child.textContent?.trim()) parts.push(child)
    }
    let line: { x: number; y: number; side: string; width: number } | undefined
    for (const part of parts) {
      const style = getComputedStyle(part)
      const edges = ['left', 'top', 'right', 'bottom'].filter(
        (side) => parseFloat(style.getPropertyValue('border-' + side + '-width')) >= 1,
      )
      if (edges.length !== 1) continue
      const side = edges[0]
      const width = parseFloat(style.getPropertyValue('border-' + side + '-width'))
      if (style.getPropertyValue('border-' + side + '-style') !== 'solid') continue
      const box = part.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const x =
        side === 'left'
          ? box.left + width / 2
          : side === 'right'
            ? box.right - width / 2
            : box.left + box.width / 2
      const y =
        side === 'top'
          ? box.top + width / 2
          : side === 'bottom'
            ? box.bottom - width / 2
            : box.top + box.height / 2
      line = { x: Math.floor(x + scrollX), y: Math.floor(y + scrollY), side, width }
      break
    }
    return [
      {
        label,
        x: Math.round(r.x + scrollX),
        y: Math.round(r.y + scrollY),
        pressed: el.getAttribute('aria-pressed') === 'true',
        line,
      },
    ]
  })
}

export type Choice = ReturnType<typeof readChoices>[number]

export function measuredChoices(choices: Choice[], colors: (string | null)[]) {
  return choices.map(({ line, ...state }, index) => {
    const pixel = colors[index]
    return line && pixel ? { ...state, line: { ...line, pixel } } : state
  })
}
