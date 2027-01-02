// Treat a typed value as a solid RGB replacement, including over a gradient.
export function solidHex(value: string) {
  const match = /^#?([a-f0-9]{6})$/i.exec(value.trim())
  return match ? '#' + match[1].toUpperCase() : null
}

export function paintLayer(
  style: Pick<CSSStyleDeclaration, 'backgroundColor' | 'backgroundImage' | 'color'>,
  property: 'backgroundColor' | 'color',
  value: string,
) {
  const solid = solidHex(value)
  if (!solid) return
  if (property === 'backgroundColor') style.backgroundImage = 'none'
  style[property] = solid
}
