import { layout, short, W, H } from '../../shared/layout'
import { frameDoc } from '../../shared/render'
import type { Graph } from '../../shared/contracts'
export const esc = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export function render(g: Graph, title: string, print = false) {
  const grid = layout(g)
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; frame-src 'self' about:"><title>${esc(title)}</title>
 <style>*{box-sizing:border-box}body{margin:0;background:#f1f3f6;color:#202737;font:16px -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif;width:${grid.width}px;height:${grid.height}px}
 body>section,body>article,body>svg{position:absolute}body>section{left:12px;width:${grid.width - 24}px;background:white;border-radius:20px;padding:20px 34px;font-weight:bold;font-size:20px}body>section>span{color:#087b65;margin-right:14px}body>article{width:${W}px}body>article>b{display:block;position:absolute;top:-28px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.paper{contain:strict;width:375px;height:706px;overflow:hidden;font:14px/1.5 -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif;color:#181d24;background:white}.paper button{font:inherit}iframe,.paper{display:block;border:0;border-radius:16px;box-shadow:0 0 0 1px #dae0e5,0 6px 16px #13202c12}</style></head>
 <body>${grid.lanes.map((l) => `<section style="top:${l.top}px;height:${l.height}px"><span>${esc(l.code)}</span>${esc(l.title)}</section>`).join('')}
 <svg width="${grid.width}" height="${grid.height}" xmlns="http://www.w3.org/2000/svg"><defs><marker id="tip" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#dc684a"/></marker></defs>
 ${grid.routes.map((r) => `<path d="${r.d}" stroke="#dc684a" stroke-width="2" fill="none" marker-end="url(#tip)"/><text x="${r.labelX}" y="${r.labelY}" font-size="13" fill="#ad482f" text-anchor="middle">${esc(short(r.edge.label))}</text>`).join('')}</svg>
 ${grid.boxes.map(({ x, y, n }) => `<article style="left:${x}px;top:${y}px"><b>${esc(n.code + '　' + n.title)}</b>${print ? '<div class="paper">' + n.htmlFragment + '</div>' : '<iframe width="' + W + '" height="' + H + '" sandbox="" srcdoc="' + esc(frameDoc(n.htmlFragment)) + '"></iframe>'}</article>`).join('')}</body></html>`
  return { ...grid, html }
}
