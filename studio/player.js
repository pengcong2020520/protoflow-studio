import { popsHistory } from '../shared/destinations'
import { bindPage, session, buttonKey } from './behavior'
import { fitDetails } from './detail'
// Trusted parent-side event handling, shared by Studio and its standalone HTML.
// Page fragments stay inert inside the same script-disabled, network-disabled frames.
;(() => {
  /** @template {Element} T
   * @param {ParentNode} parent
   * @param {string} selector
   * @param {new () => T} ctor
   * @returns {T}
   */
  function required(parent, selector, ctor) {
    const el = parent.querySelector(selector)
    if (!(el instanceof ctor)) throw Error('预览控件缺失')
    return el
  }
  const panel = document.createElement('dialog')
  panel.className = 'prototype-player'
  panel.setAttribute('aria-label', '交互预览')
  panel.innerHTML =
    '<header><button type="button" class="player-back" aria-label="返回上一级"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span><small>交互预览</small><b></b></span><button type="button" class="player-close" aria-label="关闭预览"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="player-frame"></div><footer role="status" aria-live="polite"></footer>'
  const back = required(panel, '.player-back', HTMLButtonElement),
    close = required(panel, '.player-close', HTMLButtonElement),
    surface = required(panel, '.player-frame', HTMLElement),
    feedback = required(panel, 'footer', HTMLElement)
  close.onclick = () => panel.close()
  panel.onclick = (e) => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close()
  }
  let onDismiss
  panel.onclose = () => {
    onDismiss?.()
    onDismiss = null
    panel.querySelector('form')?.remove()
    surface.replaceChildren()
    back.onclick = null
    panel.remove()
  }
  window.playPanorama = (nodes, start = 0, options = {}) => {
    const { saved, onChange } = options
    if (!nodes.length) throw Error('缺少可预览的页面')
    const byId = (id) => nodes.find((n) => n.id === id)
    const history = (saved?.history || []).map(byId).filter((n) => n !== undefined)
    const controls = new Map(saved?.controls)
    const plan = nodes[0].behavior
    const runtime = plan && session(plan, saved?.runtime)
    const reset =
      panel.querySelector('button.player-reset') instanceof HTMLButtonElement
        ? required(panel, '.player-reset', HTMLButtonElement)
        : document.createElement('button')
    if (onChange) {
      reset.className = 'player-reset'
      reset.type = 'button'
      reset.textContent = '重置'
      reset.title = '恢复初始演示数据并返回首屏'
      reset.onclick = () => window.playPanorama(nodes, 0, { onChange })
      close.before(reset)
    } else reset.remove()
    let node
    const checkpoint = (open = true) => {
      if (!onChange) return
      const field = panel.querySelector('textarea')
      onChange({
        open,
        node: node.id,
        history: history.map((x) => x.id),
        controls: [...controls],
        runtime: runtime?.snapshot(),
        feedback: feedback.textContent || '',
        draft: field?.dataset.button ? { button: field.dataset.button, value: field.value } : undefined,
      })
    }
    onDismiss = () => {
      checkpoint(false)
      reset.onclick = null
    }
    const draw = (n, resume) => {
      node = n
      surface.inert = false
      const page = nodes.indexOf(n)
      panel.dataset.page = String(page + 1)
      delete panel.dataset.problem
      panel.querySelector('form')?.remove()
      const up = history.at(-1) || byId(n.parentNodeId)
      back.disabled = !up || n.actions.some((a) => popsHistory(a))
      const goBack = () => {
        if (up) draw(history.pop() || up)
      }
      back.onclick = goBack
      required(panel, 'header b', HTMLElement).textContent = n.title
      feedback.textContent =
        resume?.feedback ??
        (plan ? (onChange ? '演示进度自动保存到本机' : '演示数据 · 关闭预览后重置') : '仅演示跳转和操作说明')
      const opening = !panel.open
      const iframe = document.createElement('iframe')
      iframe.title = n.title + ' · 交互预览'
      iframe.sandbox = 'allow-same-origin'
      iframe.srcdoc = n.doc
      iframe.onload = () => {
        if (!iframe.isConnected || !iframe.contentDocument?.defaultView) return
        // Reveal the first page with its content instead of a blank frame.
        // Never reopen a preview dismissed while navigating between pages.
        if (!panel.open) {
          if (!opening) return
          panel.showModal()
        }
        const doc = iframe.contentDocument
        const realm = iframe.contentDocument.defaultView
        const style = doc.createElement('style')
        style.textContent =
          'button[data-action]{cursor:pointer;transition:opacity .12s}button[data-action]:active{opacity:.68}button:focus-visible{outline:2px solid currentColor;outline-offset:1px}'
        doc.head.append(style)
        const fail = (err) => {
          panel.dataset.problem = err.message
          feedback.textContent = '联动异常 · ' + err.message
        }
        let update
        try {
          if (plan && runtime)
            update = bindPage(
              doc.body,
              page,
              n.actions.map((a) => a.actionId),
              plan,
              runtime,
            )
          if (update) update()
          else fitDetails(doc.body)
        } catch (err) {
          fail(err)
        }
        iframe.dataset.ready = String(page + 1)
        doc.onkeydown = (e) => {
          if (e.key === 'Escape') panel.close()
          if (e.altKey && e.key === 'ArrowLeft') {
            e.preventDefault()
            goBack()
          }
        }
        doc.onclick = (e) => {
          if (!(e.target instanceof realm.Element)) return
          const el = e.target.closest('button[data-action]')
          if (!(el instanceof realm.HTMLButtonElement)) return
          e.preventDefault()
          const a = n.actions.find((a) => a.actionId === el.dataset.action)
          if (!a) return
          if ((a.kind === 'navigate' || a.kind === 'drawer') && byId(a.targetNodeId)) {
            history.push(n)
            draw(byId(a.targetNodeId))
            return
          }
          if (up && popsHistory(a)) return goBack()
          const rule = runtime?.events.get(buttonKey(page, n.actions.indexOf(a)))
          if (rule && runtime) {
            const apply = (input) => {
              try {
                feedback.textContent = runtime.fire(rule, input) || a.label
                update()
                checkpoint()
              } catch (err) {
                fail(err)
              }
            }
            if (!rule.edit) return apply()
            const form = document.createElement('form')
            form.className = 'player-edit'
            surface.inert = true
            form.innerHTML =
              '<label><strong></strong><textarea maxlength="120" required></textarea></label><div><button type="button">取消</button><button type="submit" class="primary">确认</button></div>'
            required(form, 'strong', HTMLElement).textContent = a.label
            const field = required(form, 'textarea', HTMLTextAreaElement)
            field.dataset.button = rule.button
            field.oninput = () => checkpoint()
            try {
              field.value = runtime.read(rule)
            } catch (err) {
              surface.inert = false
              fail(err)
              return
            }
            const dismiss = () => {
              surface.inert = false
              form.remove()
              el.focus()
              checkpoint()
            }
            required(form, 'button', HTMLButtonElement).onclick = dismiss
            form.onkeydown = (e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                dismiss()
              }
            }
            form.onsubmit = (e) => {
              e.preventDefault()
              if (!field.value.trim()) return
              dismiss()
              apply(field.value.trim())
            }
            panel.append(form)
            field.focus()
            field.select()
            checkpoint()
            return
          }
          feedback.textContent = a.stateDesc || a.label
          controls.set(n.id, a.actionId)
          highlight()
          checkpoint()
        }
        function highlight() {
          const id = controls.get(n.id)
          for (const b of doc.querySelectorAll('button')) {
            if (id && b.dataset.action === id) b.setAttribute('data-preview-active', 'true')
            else b.removeAttribute('data-preview-active')
          }
        }
        style.textContent += 'button[data-preview-active]{outline:2px solid currentColor;outline-offset:-3px}'
        highlight()
        const draft = resume?.draft
        if (draft && runtime?.events.get(draft.button)?.edit) {
          const action = n.actions.find(
            (a, index) => buttonKey(page, index) === draft.button && a.kind === 'inline-state',
          )
          if (!action) return
          const source = [...doc.querySelectorAll('button')].find(
            (el) => el.dataset.action === action.actionId,
          )
          source?.click()
          const field = panel.querySelector('textarea')
          if (field) {
            field.value = draft.value
            checkpoint()
          }
        }
      }
      surface.replaceChildren(iframe)
      if (!resume?.draft) checkpoint()
    }
    if (!panel.isConnected) document.body.append(panel)
    draw(byId(saved?.node) || nodes[start], saved)
  }
  const store = document.getElementById('play-data')
  if (store) {
    const nodes = JSON.parse(store.textContent || '[]')
    const items = [...document.querySelectorAll('.node')]
    const paper = required(document, '.paper', HTMLElement)
    const fit = () => {
      const ratio = Math.min(1, innerWidth / paper.offsetWidth)
      paper.style.zoom = String(ratio)
      paper.style.marginTop = ratio < 0.6 ? 56 / ratio + 'px' : '0'
    }
    fit()
    window.addEventListener('resize', fit)
    for (const el of items) {
      if (!(el instanceof HTMLElement)) continue
      const n = nodes.find((n) => n.id === el.dataset.node)
      const frame = required(el, 'iframe', HTMLIFrameElement)
      n.doc = frame.srcdoc
      const render = () => {
        const body = frame.contentDocument?.body
        if (!body?.childElementCount) return
        if (!nodes[0].behavior) return fitDetails(body)
        const plan = nodes[0].behavior
        bindPage(
          body,
          nodes.indexOf(n),
          n.actions.map((a) => a.actionId),
          plan,
          session(plan),
        )()
      }
      frame.addEventListener('load', render, { once: true })
      if (frame.contentDocument?.readyState === 'complete') render()
      el.onclick = () => window.playPanorama(nodes, nodes.indexOf(n))
    }
    required(document, '.start-tour', HTMLElement).onclick = () => window.playPanorama(nodes)
  }
})()
