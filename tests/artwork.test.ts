import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { clean } from '../server/graph/sanitize'
import { anchors } from '../server/graph/anchors'
import { launchRenderer } from '../server/harness/renderer'
import { examples } from '../shared/example'
import { icons } from '../shared/icons'
import { frameDoc } from '../shared/render'
import { occupiedAreas } from '../server/workflow/directions'
import type { Round } from '../shared/project'

const art =
  '<svg width="200" height="160" viewBox="0 0 200 160" aria-label="封面 &amp; 光影">' +
  '<defs><linearGradient id="light" gradientUnits="userSpaceOnUse" x2="130"><stop offset="0%" stop-color="#ffffff" stop-opacity=".8"/><stop offset="100%" stop-color="#111111" stop-opacity=".1"/></linearGradient></defs>' +
  '<g transform="translate(10 10)"><path d="M4 1 Q 5 12 98 90 Z" fill="currentColor"/><ellipse cx="32" cy="21" rx="16" ry="8" fill="url(#light)"/></g></svg>'

test('静态图形经过测量和多次清洗仍有可用的本图渐变，控件图标只展开一次', async () => {
  const html = clean(
    '<div><div data-part="art" style="color:#451079">' +
      art +
      '</div>' +
      art +
      '<i data-icon="back"></i></div>',
  )
  for (const key of ['pfv-0-0', 'pfv-1-0']) {
    assert.ok(html.includes('id="' + key + '"') && html.includes('fill="url(#' + key + ')"'))
  }
  assert.match(html, /viewBox="0 0 200 160"/)
  assert.ok(html.includes('gradientUnits="userSpaceOnUse"'))
  assert.ok(html.includes('aria-label="封面 &amp; 光影"'))
  assert.equal(clean(html), html)
  assert.equal(clean(icons(html)), html)
  const card = { ...examples[0], htmlFragment: html, actions: [] }
  const [boxes] = await anchors([card], (report) => assert.equal(report.blocking, false))
  assert.equal(boxes.filter((b) => b[3] === 200 && b[4] === 160).length, 2)
  assert.ok(boxes.length < 8)
  assert.equal((card.htmlFragment.match(/<svg /g) || []).length, 2)
})

test('图形只保留静态几何和本图着色，拒绝外链、嵌套文档、动画、跨图引用、超限路径', () => {
  const safe = clean(
    art
      .replace('<svg ', '<svg onload="bad()" style="position:fixed" ')
      .replace('<g ', '<g class="x" data-action="go" onclick="bad()" href="https://example.invalid" '),
  )
  assert.ok(safe.includes('<path'))
  assert.doesNotMatch(safe, /onload|style=|class=|data-action|onclick|href|example\.invalid/)
  const bad = [
    '<script>bad()</script>',
    '<style>path{}</style>',
    '<foreignObject><div>嵌套</div></foreignObject>',
    '<use href="#light"/>',
    '<image href="https://example.invalid"/>',
    '<animate attributeName="fill"/>',
    '<path d="M2 0" fill="url(https://example.invalid)"/>',
    '<rect width="5" fill="url(#external)"/>',
    '<defs><linearGradient id="light"></linearGradient></defs>',
    '<rect/>'.repeat(190),
    '<path d="M1 0' + 'L2 3'.repeat(1600) + '"/>',
    '<g>'.repeat(12) + '</g>'.repeat(12),
  ]
  for (const node of bad)
    assert.equal(clean('<div>' + art.replace('</svg>', node + '</svg>') + '结束</div>'), '<div>结束</div>')
  assert.equal(clean(art.replace('viewBox', 'invalid')), '')
  assert.equal(clean(art.replace('200 160', '-1 160')), '')
  assert.equal((clean(art.repeat(14)).match(/<svg /g) || []).length, 12)
  assert.doesNotMatch(clean('<div aria-label="&lt;svg&gt;">普通文本</div>'), /<svg\b/)
})

test('使用真实浏览器渲染静态图案，跨页面 tint 只改变图形，保留光影和外部底色', async () => {
  const code = await build({
    entryPoints: ['studio/behavior.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'actions',
  })
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ offline: true })
    const doc = frameDoc(
      clean('<div data-part="layer" style="color:#702040;background:#ffffff">' + art + '</div>'),
    )
    await page.setContent('<main></main>')
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const result = await page.evaluate(async (html) => {
      const { session, bindPage } = (window as any).actions
      const plan = {
        initial: [{ key: 'ink', value: '#702040' }],
        events: [],
        bindings: [1, 2].map((n) => ({ target: 'p' + n + 's1', property: 'tint', value: '{ink}' })),
      }
      const runtime = session(plan)
      const views = await Promise.all(
        [0, 1].map(async (page) => {
          const frame = document.createElement('iframe')
          const loaded = new Promise<void>((ok) => {
            frame.onload = () => ok()
          })
          frame.srcdoc = html
          document.body.appendChild(frame)
          await loaded
          const d = frame.contentDocument!,
            view = frame.contentWindow!,
            draw = bindPage(d.body, page, [], plan, runtime)
          return () => {
            draw()
            return [
              view.getComputedStyle(d.querySelector('path')!).fill,
              view.getComputedStyle(d.querySelector('div')!).backgroundColor,
              d.querySelector('ellipse')!.getAttribute('fill'),
              d.querySelectorAll('stop').length,
            ]
          }
        }),
      )
      const before = views.map((draw) => draw())
      runtime.fire({ steps: [{ op: 'set', key: 'ink', value: '#126B70' }], feedback: '' })
      return [before, views.map((draw) => draw())]
    }, doc)
    assert.deepEqual(
      result,
      ['rgb(112, 32, 64)', 'rgb(18, 107, 112)'].map((fill) =>
        Array(2).fill([fill, 'rgb(255, 255, 255)', 'url(#pfv-0-0)', 2]),
      ),
    )
  } finally {
    await browser.close()
  }
})

test('避让指引仅包含当前项目最近画面的可测区域和按钮位置', () => {
  const card = { ...examples[0], variantKey: 'A' as const }
  const round: Round = {
    id: 'r',
    parent: '',
    depth: 1,
    nodeId: '',
    kind: '设计',
    version: 0,
    complete: true,
    cards: [card],
    geometry: {
      A: [
        [0, 0, 0, 375, 706],
        [0, 15, 12, 330, 210],
        [0, 16, 13, 329, 211],
        [1, 2, 32, 160, 28],
        [2, 22, 134, 250, 46],
      ],
    },
  }
  const occupied = occupiedAreas([round])
  assert.deepEqual(occupied, [{ regions: [[16, 13, 329, 211]], controls: [[22, 134, 250, 46]] }])
  assert.equal(occupiedAreas(Array(12).fill(round)).length, 9)
})
