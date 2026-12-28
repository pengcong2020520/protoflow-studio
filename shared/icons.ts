// Control icons use only local path data. Static artwork is separately
// reconstructed from geometry by the server before it can reach the renderer.
const paths = {
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  upRight: 'M5 19 19 5M6 5h13v13',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  plus: 'M4 12h16M12 4v16',
  check: 'm4 12 5 5L20 6',
  menu: 'M4 6h16M4 12h12M4 18h16',
  close: 'M5 5l14 14M19 5 5 19',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18M8 15h3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  chat: 'M7 4h10q4 0 4 4v6q0 4-4 4H9l-6 3V8q0-4 4-4ZM8 10h8m-8 4h4',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21q0-7 8-7t8 7',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v4',
  wave: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
  chart: 'M4 20V11M10 20V4m6 16v-7m5 7V8',
  trend: 'm3 17 6-6 4 4 8-10m-7 0h7v7',
  bag: 'M4 8h16l1 13H3ZM8 10V7a4 4 0 1 1 8 0v3',
  home: 'M3 10l9-7 9 7v11h-7v-7h-4v7H3Z',
  bookmark: 'M6 3h12v18l-6-4-6 4Z',
  heart: 'M12 21 4 13C-2 6 7 0 12 7c5-7 14-1 8 6Z',
  send: 'M3 9 22 2l-7 19-4-8ZM11 13 22 2',
  bell: 'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3Zm5 10q2 3 4 0',
  layers: 'M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  play: 'M7 4v16l13-8Z',
  edit: 'M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4',
}
export const iconNames = Object.keys(paths)
export function icons(html: string) {
  return html.replace(/<i\b[^>]*\bdata-icon="([a-zA-Z]+)"[^>]*>\s*<\/i>/g, (tag, name: string) => {
    if (!Object.hasOwn(paths, name)) return tag
    return (
      tag.slice(0, -4) +
      '<svg aria-hidden="true" width="1em" height="1em" style="vertical-align:-0.14em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[name as keyof typeof paths] +
      '"/></svg></i>'
    )
  })
}
