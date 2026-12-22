import { refineContrast } from '../shared/contrast'

// Run on a rendered copy. No changes to the source HTML, layer order or text keys.
export function fitDetails(body: HTMLElement) {
  const view = body.ownerDocument.defaultView!
  let backgroundChanged = false
  const elements = body.querySelectorAll<HTMLElement>('[style]')
  for (const el of elements) {
    const s = el.style
    // A mutable value next to a submit button must be readable before submission.
    if (el.hasAttribute('data-part') && s.textOverflow === 'ellipsis' && !el.closest('button')) {
      const height = body.scrollHeight
      s.whiteSpace = 'normal'
      s.overflowWrap = 'anywhere'
      s.textOverflow = 'clip'
      s.overflow = 'auto'
      if (body.scrollHeight > height)
        s.maxHeight = Math.max(40, el.clientHeight - (body.scrollHeight - height)) + 'px'
    }
    // A fixed-height figure can leave its axis labels painted across the border.
    if (
      s.flexDirection === 'column' &&
      s.height.endsWith('px') &&
      el.scrollHeight > el.clientHeight + 1 &&
      el.childElementCount > 1 &&
      !el.querySelector('button') &&
      el.lastElementChild!.children.length >= 2 &&
      parseFloat(s.borderBottomWidth) > 0 &&
      view.getComputedStyle(el).overflowY === 'visible'
    ) {
      s.border = 'none'
      s.backgroundColor = 'transparent'
      s.boxShadow = 'none'
      s.paddingBlock = '0'
      backgroundChanged = true
    }
    // Snap an absolute callout's dashed leader to the nearest illustrated
    // layer, including after a change of scale. Ignore separators in lists.
    if (s.borderTopStyle !== 'dashed' || el.innerText.trim() || el.offsetHeight > 2) continue
    const label = el.parentElement!
    if (label.style.position !== 'absolute' || !label.innerText.trim() || !label.parentElement) continue
    const left = !!label.style.left
    if (left === !!label.style.right) continue
    const line = el.getBoundingClientRect()
    const near = Array.from(label.parentElement.querySelectorAll<HTMLElement>('[style]'))
      .filter(
        (e) =>
          e.style.backgroundImage.includes('gradient(') &&
          !e.innerText.trim() &&
          !e.closest('button') &&
          !label.contains(e),
      )
      .map((e) => {
        const r = e.getBoundingClientRect()
        const dy = r.y + r.height / 2 - line.y
        const dx = left ? r.left - line.right : line.left - r.right
        return { dx, dy, distance: Math.abs(dy) + Math.abs(dx) / 2, width: r.width }
      })
      .filter((r) => r.width >= 24 && Math.abs(r.dx) < 44 && Math.abs(r.dy) < 36)
      .sort((a, b) => a.distance - b.distance)[0]
    if (!near || line.width + near.dx < 18) continue
    el.style.width = line.width + near.dx - 3 + 'px'
    label.style.translate = '0 ' + ((parseFloat(label.style.translate.split(' ')[1]) || 0) + near.dy) + 'px'
  }
  if (backgroundChanged) refineContrast(body)
}
