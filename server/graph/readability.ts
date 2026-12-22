// Run in the same offline document, after any compacting. Only report
// measurable defects. A deliberate visual direction isn't a lint failure.
export function readability() {
  const blocking = new Set<string>()
  const suggestions: string[] = []
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-action]'))
  for (const [i, button] of buttons.entries()) {
    const r = button.getBoundingClientRect()
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2
    // A scrollable area can contain additional actions outside the viewport.
    let scrollable = false
    for (
      let parent = button.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      const style = getComputedStyle(parent)
      if (
        (/auto|scroll/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1) ||
        (/auto|scroll/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1)
      ) {
        scrollable = true
        break
      }
    }
    if (!scrollable && !button.contains(document.elementFromPoint(x, y))) {
      blocking.add('第 ' + (i + 1) + ' 个按钮中心被遮挡或越界')
    } else if (r.height < 24 || r.width < 24) {
      suggestions.push('第 ' + (i + 1) + ' 个按钮点击区域过小')
    }
  }
  let tiny = 0
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement
    if (!el || el.closest('svg') || (walker.currentNode.textContent?.trim().length || 0) < 2) continue
    const rect = el.getBoundingClientRect()
    if (
      !rect.width ||
      !rect.height ||
      rect.bottom <= 0 ||
      rect.top >= innerHeight ||
      rect.right <= 0 ||
      rect.left >= innerWidth
    )
      continue
    const style = getComputedStyle(el)
    if (style.visibility !== 'visible' || style.opacity === '0') continue
    if (parseFloat(style.fontSize) * (el.currentCSSZoom || 1) < 11.95) tiny++
    // Gradients, images and translucent fills can't be judged from a single
    // computed color. Don't infer invisible text on those backgrounds.
    for (let bg: HTMLElement | null = el; bg; bg = bg.parentElement) {
      const paint = getComputedStyle(bg)
      if (paint.backgroundImage !== 'none' || paint.textShadow !== 'none') break
      if (paint.backgroundColor === 'rgba(0, 0, 0, 0)') continue
      if (paint.backgroundColor.startsWith('rgb(') && paint.backgroundColor === style.color)
        blocking.add('正文与背景同色')
      break
    }
  }
  if (tiny >= 3) suggestions.unshift('有 ' + tiny + ' 处文字在实际尺寸下小于 12px')
  return { blocking: blocking.size > 0, problems: [...blocking, ...suggestions].slice(0, 3) }
}
