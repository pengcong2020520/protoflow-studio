// Browser-only pass for newly generated proposals. Leave existing pages and user edits alone.
// Count both painted panels and nested/repeated low-contrast surfaces, including borderless cards.
export function grouping(repair: boolean, doc = document) {
  const view = doc.defaultView!
  const panel = doc.body.firstElementChild
  const boxes = Array.from(doc.querySelectorAll<HTMLElement>('body *')).filter((el) => {
    if (el === panel || el.closest('button,table,svg,[data-part]') || !el.innerText?.trim()) return false
    const s = view.getComputedStyle(el)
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
      s.backgroundColor !== view.getComputedStyle(el.parentElement!).backgroundColor
    // A selected item or a high-contrast data banner carries state. Preserve
    // those surfaces, along with artwork, controls and one-sided dividers.
    if (el.matches('[aria-selected="true"],[aria-current="true"],[aria-checked="true"]')) return false
    const [bg, ink, surface] = [
      s.backgroundColor,
      s.color,
      view.getComputedStyle(panel!).backgroundColor,
    ].map((value) =>
      value
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number),
    )
    if (
      filled &&
      bg &&
      ink &&
      surface &&
      s.backgroundImage === 'none' &&
      bg.some((c, i) => Math.abs(c - surface[i]) >= 96) &&
      bg.some((c, i) => Math.abs(c - ink[i]) >= 120)
    )
      return false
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
        return r.bottom > y && r.top < y + view.innerHeight
      }).length >= 3
    )
  })
  const crowded = stack.length > 0
  const affected = new Set([...nested, ...(crowded ? outer : [])])
  if (repair)
    for (const el of affected) {
      const s = view.getComputedStyle(el)
      // Keep an intentional high-contrast banner or selected row. Never touch artwork.
      const fg = s.backgroundColor
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number)
      const bg = view
        .getComputedStyle(panel!)
        .backgroundColor.match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number)
      const parent = view
        .getComputedStyle(el.parentElement!)
        .backgroundColor.match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number)
      const subtle =
        s.backgroundColor === 'rgba(0, 0, 0, 0)' ||
        (fg && [parent, bg].some((base) => base && fg.every((c, i) => Math.abs(c - base[i]) < 64)))
      if (subtle && s.backgroundImage === 'none') {
        el.style.boxShadow = 'none'
        el.style.border = 'none'
        el.style.backgroundColor = 'transparent'
        el.style.borderRadius = '0'
        if (el.offsetWidth >= 220 && el.previousElementSibling)
          el.style.borderTop = '1px solid color-mix(in srgb, currentColor 12%, transparent)'
      }
    }
  return { nested: nested.length, crowded, changed: affected.size }
}
