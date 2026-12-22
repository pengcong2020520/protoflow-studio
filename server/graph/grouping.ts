// Browser-only pass for newly generated proposals. Leave existing pages and user edits alone.
// Count both painted panels and nested/repeated low-contrast surfaces, including borderless cards.
export function grouping(repair: boolean) {
  const panel = document.body.firstElementChild
  const boxes = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter((el) => {
    if (el === panel || el.closest('button,table,svg,[data-part]') || !el.innerText?.trim()) return false
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (
      r.width < 60 ||
      r.height < 26 ||
      /absolute|fixed/.test(s.position) ||
      s.visibility !== 'visible' ||
      !Number(s.opacity)
    )
      return false
    const framed = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].every(
      (v) => parseFloat(v) >= 0.5,
    )
    const filled =
      s.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
      s.backgroundColor !== getComputedStyle(el.parentElement!).backgroundColor
    return framed || s.boxShadow !== 'none' || (filled && parseFloat(s.borderTopLeftRadius) >= 4)
  })
  const large = boxes.filter((el) => el.offsetWidth >= 120 && el.offsetHeight >= 48)
  const nested = boxes.filter((el) => large.some((parent) => parent !== el && parent.contains(el)))
  const outer = large.filter((el) => !nested.includes(el))
  const stack = outer.filter((el) => {
    const y = el.getBoundingClientRect().top
    return (
      outer.filter((o) => {
        const r = o.getBoundingClientRect()
        return r.bottom > y && r.top < y + innerHeight
      }).length >= 3
    )
  })
  const crowded = stack.length > 0
  const affected = new Set([...nested, ...(crowded ? outer : [])])
  if (repair)
    for (const el of affected) {
      const s = getComputedStyle(el)
      // Keep an intentional high-contrast banner or selected row. Never touch artwork.
      const fg = s.backgroundColor
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number)
      const bg = getComputedStyle(panel!)
        .backgroundColor.match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number)
      const subtle =
        s.backgroundColor === 'rgba(0, 0, 0, 0)' || (fg && bg && fg.every((c, i) => Math.abs(c - bg[i]) < 48))
      el.style.boxShadow = 'none'
      el.style.border = 'none'
      if (subtle && s.backgroundImage === 'none') {
        el.style.backgroundColor = 'transparent'
        el.style.borderRadius = '0'
        if (el.offsetWidth >= 220 && el.previousElementSibling)
          el.style.borderTop = '1px solid color-mix(in srgb, currentColor 12%, transparent)'
      }
    }
  return { nested: nested.length, crowded, changed: affected.size }
}
