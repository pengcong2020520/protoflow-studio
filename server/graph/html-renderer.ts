import { icons } from '../../shared/icons'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Diagram } from '../../shared/Diagram'
import { layout, W, H, TAG } from '../../shared/layout'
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
  const diagram = renderToStaticMarkup(createElement(Diagram, { grid, title }))
  const anchor = (id: string) => 'page-' + grid.boxes.findIndex((b) => b.n.id === id)
  const links = print
    ? ''
    : grid.routes
        .map((r) => {
          const { edge, labelX, labelY, labelWidth } = r
          return `<a href="#${anchor(edge.toNodeId)}" aria-label="${esc(edge.label)}" style="left:${labelX - labelWidth / 2}px;top:${labelY - 13}px;width:${labelWidth}px"></a>`
        })
        .join('')
  const pages = grid.boxes
    .map(({ x, y, n }) => {
      const content = print
        ? '<div class="paper">' + icons(n.htmlFragment) + '</div>'
        : `<iframe title="${esc(n.title)}" width="${W}" height="${H}" sandbox="" srcdoc="${esc(frameDoc(n.htmlFragment))}"></iframe>`
      return `<article id="${anchor(n.id)}" style="left:${x}px;top:${y}px"><b class="frame-tag"><span>${esc(n.code)}</span>　${esc(n.title)}</b>${content}</article>`
    })
    .join('')
  const nav = print
    ? ''
    : `<nav aria-label="泳道导航"><a href="#overview">全景</a>${grid.lanes.map((l, i) => `<a href="#lane-${i}">${esc(l.title)}</a>`).join('')}<label><input type="checkbox" checked>适应宽度</label></nav>`
  const targets = print
    ? ''
    : grid.lanes.map((l, i) => `<div id="lane-${i}" style="top:${l.top}px"></div>`).join('')
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; frame-src 'self' about:"><title>${esc(title)}</title>
 <style>*{box-sizing:border-box}body{margin:0;background:#edf2f5;color:#223543;font:16px -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif}
 nav{position:sticky;top:0;left:0;z-index:1;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow-x:auto;background:white;border-bottom:1px solid #dae0e5;padding:10px 18px;font-size:14px}
 nav a,nav label{padding:7px 12px;border-radius:8px;color:#114c46;text-decoration:none;cursor:pointer}
 nav a:hover,nav a:focus-visible{background:#e0f5ee}
 #overview>a{position:absolute;height:26px;border-radius:8px}
 #overview>a:hover,#overview>a:focus-visible{outline:2px solid #087967}
 #overview>article:target{outline:3px solid #087967;outline-offset:3px;border-radius:16px}
 nav label{margin-left:auto}input{accent-color:#087967;vertical-align:middle}
 main#overview{position:relative;margin:0 auto;scroll-margin-top:64px;width:${grid.width}px;height:${grid.height}px}
 nav:has(:checked)+main{zoom:min(1,tan(atan2(100vw,${grid.width}px)))}
 #overview>div{position:absolute;left:0;scroll-margin-top:max(64px,calc(${grid.width * 64}px / 100vw * 1px))}
 #overview>article{position:absolute;width:${W}px;scroll-margin:110px 48px}
 main#overview>article>.frame-tag{display:block;position:absolute;top:-${TAG}px;font-weight:650;line-height:22px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 main#overview>article>.frame-tag span{color:#087967}
 .paper{contain:strict;width:${W}px;height:${H}px;overflow:hidden;font:14px/1.5 -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif;color:#181d24;background:white}
 .paper button{font:inherit}iframe,.paper{display:block;border:0;border-radius:16px;box-shadow:0 0 0 1px #dae0e5,0 6px 16px #13202c12}</style></head>
 <body>${nav}<main id="overview">${targets}${diagram}${links}${pages}</main></body></html>`
  return { ...grid, html }
}
