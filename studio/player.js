import { chatRehearsal, schedule } from './demo-player'
// Trusted parent-side event handling, shared by Studio and its standalone HTML.
// Page fragments stay inert inside the same script-disabled, network-disabled frames.
;(() => {
  const panel = document.createElement('dialog')
  panel.className = 'prototype-player'
  panel.setAttribute('aria-label', '交互预览')
  panel.innerHTML =
    '<header><button type="button" class="player-back" aria-label="返回上一级"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span><small>交互预览</small><b></b></span><button type="button" class="player-close" aria-label="关闭预览"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="player-frame"></div><footer role="status" aria-live="polite"></footer>'
  const back = panel.querySelector('.player-back'),
    close = panel.querySelector('.player-close'),
    surface = panel.querySelector('.player-frame'),
    feedback = panel.querySelector('footer')
  close.onclick = () => panel.close()
  panel.onclick = (e) => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close()
  }
  panel.onclose = () => {
    surface.replaceChildren()
    back.onclick = null
    panel.remove()
  }
  window.playPanorama = (nodes, start = 0) => {
    const history = []
    const byId = (id) => nodes.find((n) => n.id === id)
    const controls = new Map()
    const rehearsal = chatRehearsal(nodes)
    const values = new Map()
    const draw = (n) => {
      const up = history.at(-1) || byId(n.parentNodeId)
      back.disabled = !up || n.actions.some((a) => /^返回「/.test(a.stateDesc))
      const goBack = () => {
        if (up) draw(history.pop() || up)
      }
      back.onclick = goBack
      panel.querySelector('header b').textContent = n.title
      feedback.textContent = '点击页面中的按钮体验交互'
      const iframe = document.createElement('iframe')
      iframe.title = n.title + ' · 交互预览'
      iframe.sandbox = 'allow-same-origin'
      iframe.srcdoc = n.doc
      iframe.onload = () => {
        const doc = iframe.contentDocument
        if (!iframe.isConnected || !doc) return
        const style = doc.createElement('style')
        style.textContent =
          'button[data-action]{cursor:pointer;transition:opacity .12s}button[data-action]:active{opacity:.68}button:focus-visible{outline:2px solid currentColor;outline-offset:1px}'
        doc.head.append(style)
        rehearsal?.(n, doc, feedback)
        if (n.sample === 'chat' && n.id.endsWith('-plan0')) schedule(doc, feedback, values)
        doc.onkeydown = (e) => {
          if (e.key === 'Escape') panel.close()
          if (e.altKey && e.key === 'ArrowLeft') {
            e.preventDefault()
            goBack()
          }
        }
        doc.onclick = (e) => {
          const el = e.target.closest('button[data-action]')
          if (!el) return
          e.preventDefault()
          const a = n.actions.find((a) => a.actionId === el.dataset.action)
          if (!a) return
          if (a.kind !== 'inline-state' && byId(a.targetNodeId)) {
            history.push(n)
            draw(byId(a.targetNodeId))
            return
          }
          if (up && /^返回「/.test(a.stateDesc)) return goBack()
          feedback.textContent = a.stateDesc || a.label
          controls.set(n.id, a.actionId)
          highlight()
        }
        function highlight() {
          const id = controls.get(n.id)
          for (const b of doc.querySelectorAll('button[data-action]')) {
            if (id && b.dataset.action === id) b.setAttribute('data-preview-active', 'true')
            else b.removeAttribute('data-preview-active')
          }
        }
        style.textContent += 'button[data-preview-active]{outline:2px solid currentColor;outline-offset:-3px}'
        highlight()
      }
      surface.replaceChildren(iframe)
    }
    if (!panel.open) {
      document.body.append(panel)
      panel.showModal()
    }
    draw(nodes[start])
  }
  const store = document.getElementById('play-data')
  if (store) {
    const nodes = JSON.parse(store.textContent)
    const items = [...document.querySelectorAll('.node')]
    for (const el of items) {
      const n = nodes.find((n) => n.id === el.dataset.node)
      n.doc = el.querySelector('iframe').srcdoc
      el.onclick = () => window.playPanorama(nodes, nodes.indexOf(n))
    }
    document.querySelector('.start-tour').onclick = () => window.playPanorama(nodes)
  }
})()
