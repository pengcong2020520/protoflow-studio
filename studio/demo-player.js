// Runtime data for the archived inbox rehearsal. No mutations to the design, user
// projects or customer records. Each new playback starts from the original sample.
export function chatRehearsal(nodes) {
  const inbox = nodes.find((n) => n.sample === 'chat' && n.id.endsWith('-missed0'))
  const profile = nodes.find((n) => n.parentNodeId === inbox?.id && n.id.endsWith('-profile0'))
  if (!inbox || !profile) return
  const queue = []
  let current = 0
  const copy = (doc) => {
    const it = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    const result = []
    while (it.nextNode()) {
      const node = it.currentNode
      if (node.data.trim() && !node.parentElement.closest('button,svg')) result.push(node)
    }
    return result
  }
  const slots = (doc) => Array.from(doc.querySelectorAll('button[data-action^="focus-"]'))
  const original = new DOMParser().parseFromString(inbox.doc, 'text/html')
  const labels = copy(original)
  if (labels.length !== 9 || !slots(original).length) return
  queue.push({ name: labels[4].data, topic: labels[6].data, when: labels[2].data, note: labels[5].data })
  for (const row of slots(original)) {
    const parts = Array.from(row.querySelectorAll('span')).filter(
      (s) => !s.childElementCount && s.textContent.trim(),
    )
    if (parts.length < 2 || !row.lastElementChild) return
    queue.push({
      name: parts[0].textContent,
      topic: parts[1].textContent,
      when: row.lastElementChild.textContent.trim(),
    })
  }
  const remaining = () => queue.filter((r) => !r.done)
  return function mount(n, doc, feedback) {
    if (n.id === inbox.parentNodeId) {
      const count = remaining().length
      if (count === queue.length) return
      const it = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const next = remaining()[0]
      while (it.nextNode()) {
        const text = it.currentNode
        text.data = text.data.replace(/6(?=\s*条漏看)/g, String(count))
        if (text.data.includes(queue[0].name) && queue[0].done) text.data = next ? next.name : '已清空'
        if (queue[0].done && /询问明早|燕麦奶/.test(text.data))
          text.data = next?.topic || '暂时没有新的漏看消息'
        if (queue[0].done && text.data.trim() === '09:36') text.data = next?.when || '完成'
        if (/2 条转人工 · 4 条订货/.test(text.data)) text.data = '已处理 ' + (queue.length - count) + ' 条'
      }
    }
    const fields = copy(doc)
    if (n.id === inbox.id) {
      if (fields.length !== 9) return
      const rows = slots(doc)
      function update() {
        const active = queue[current]
        const waiting = remaining().filter((r) => r !== active)
        fields[1].data = '待处理 ' + remaining().length + ' 条'
        fields[2].data = active.done ? '已处理' : active.when
        fields[3].data = active.done ? '处理完成' : '第 1 / ' + remaining().length + ' 条'
        fields[4].data = active.name
        fields[5].data = active.note || '企微私聊'
        fields[6].data = active.topic
        fields[7].data = '待处理队列（余 ' + waiting.length + ' 条）'
        for (const [index, row] of rows.entries()) {
          const record = waiting[index]
          row.style.display = record ? 'flex' : 'none'
          if (!record) continue
          const cells = Array.from(row.querySelectorAll('span')).filter(
            (s) => !s.childElementCount && s.textContent.trim(),
          )
          cells[0].textContent = record.name
          cells[1].textContent = record.topic
          Object.assign(cells[1].style, {
            minWidth: '0',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            overflow: 'hidden',
            maxWidth: '150px',
          })
          row.lastElementChild.firstChild.textContent = record.when.split('·').at(-1).trim()
          row.onclick = (e) => {
            e.stopPropagation()
            current = queue.indexOf(record)
            update()
            feedback.textContent = '当前查看 ' + record.name
          }
        }
      }
      if (queue[current].done && remaining().length) current = queue.indexOf(remaining()[0])
      update()
      const reply = doc.querySelector('[data-action="reply-wang"]')
      if (reply)
        reply.onclick = (e) => {
          e.stopPropagation()
          const record = queue[current]
          const box = doc.createElement('div')
          box.style.cssText =
            'position:fixed;inset:0;background:#0004;display:flex;align-items:flex-end;z-index:20'
          const form = doc.createElement('div')
          form.style.cssText = 'width:100%;padding:20px;box-shadow:0 -4px 24px #0001'
          form.style.background = doc.body.firstElementChild.style.backgroundColor
          form.style.color = doc.body.firstElementChild.style.color
          const title = doc.createElement('b')
          title.textContent = '回复' + record.name
          const input = doc.createElement('textarea')
          input.placeholder = '输入回复内容，仅在本次预览中演示'
          input.style.cssText =
            'display:block;width:100%;height:104px;font:16px/1.5 inherit;padding:12px;margin:12px 0;border-radius:10px;border:1px solid #8886;resize:none'
          const cancel = reply.cloneNode(false),
            send = reply.cloneNode(false)
          cancel.textContent = '取消'
          send.textContent = '模拟回复'
          cancel.style.opacity = '.76'
          const bar = doc.createElement('div')
          bar.style.cssText = 'display:flex;gap:12px'
          bar.append(cancel, send)
          form.append(title, input, bar)
          box.append(form)
          doc.body.append(box)
          input.focus()
          box.onclick = (event) => event.stopPropagation()
          cancel.onclick = () => box.remove()
          send.onclick = () => {
            if (!input.value.trim()) {
              input.focus()
              return
            }
            record.done = true
            box.remove()
            update()
            feedback.textContent = '已模拟回复' + record.name + '，未发送真实消息'
          }
        }
    }
    if (n.id === profile.id && fields.length >= 17) {
      const record = queue[current],
        mark = doc.querySelector('button[data-action="mark_handled"]')
      if (!mark) return
      if (current) {
        fields[0].data = record.name
        fields[1].data = '企微私聊'
        fields[4].data = record.when
        fields[6].data = record.topic
        // The sample only contains full order details for the original customer.
        const section = fields[9].parentElement.closest('div')?.parentElement?.parentElement
        const history = fields[15].parentElement.closest('div')?.parentElement?.parentElement
        if (section && !section.contains(mark) && !section.contains(fields[0])) section.style.display = 'none'
        if (history && !history.contains(mark) && !history.contains(fields[6])) {
          history.replaceChildren()
          history.textContent = '此示例未提供该客户的订单与配送记录'
          history.style.padding = '18px'
          history.style.fontSize = '14px'
        }
      }
      function status() {
        if (current) fields[5].data = '待回复'
        if (record.done) {
          fields[5].data = '已处理'
          fields[5].parentElement.style.color = mark.style.backgroundColor
          fields[5].parentElement.style.borderColor = mark.style.backgroundColor
          fields[8].data = '已完成跟进'
          mark.textContent = '已处理'
          mark.style.opacity = '.72'
          mark.disabled = true
        }
      }
      status()
      mark.onclick = (e) => {
        e.stopPropagation()
        record.done = true
        status()
        feedback.textContent = record.name + '的留言已处理，剩余 ' + remaining().length + ' 条'
      }
    }
  }
}

// The weekly sample contains one populated week. Counter totals and staffing
// choices are scoped to this playback, independently from canvas edits.
export function schedule(doc, feedback, values) {
  const all = Array.from(doc.querySelectorAll('button[data-action]'))
  const rows = all
    .filter((b) => b.dataset.action.endsWith('-minus'))
    .map((b) => ({
      minus: b,
      amount: b.nextElementSibling,
      plus: b.nextElementSibling?.nextElementSibling,
    }))
  if (
    !rows.length ||
    !rows.every((r) => r.amount && r.plus && Number.isFinite(parseInt(r.amount.textContent)))
  )
    return
  const total = () => rows.reduce((sum, r) => sum + parseInt(r.amount.textContent), 0)
  const totals = Array.from(doc.querySelectorAll('div,span,strong,b')).filter(
    (el) => !el.childElementCount && el.textContent.trim() === String(total()),
  )
  for (const { minus, plus, amount } of rows) {
    const key = minus.dataset.action
    if (values.has(key)) amount.textContent = values.get(key)
    for (const [b, delta] of [
      [minus, -1],
      [plus, 1],
    ])
      b.onclick = (e) => {
        e.stopPropagation()
        const qty = Math.max(0, parseInt(amount.textContent) + delta)
        amount.textContent = amount.textContent.replace(/\d+/, String(qty))
        values.set(key, amount.textContent)
        for (const field of totals) field.textContent = String(total())
        feedback.textContent = '本周回访合计 ' + total() + ' 位会员'
      }
  }
  for (const field of totals) field.textContent = String(total())
  for (const [key, items] of Map.groupBy(
    all.filter((b) => b.dataset.action.includes('-staff-')),
    (b) => b.dataset.action.split('-staff-')[0],
  )) {
    const selected = items.find((b) => b.style.backgroundColor === rows[0].plus.style.backgroundColor)
    const other = items.find((b) => b !== selected)
    if (!selected || !other) continue
    const active = selected.style.cssText,
      normal = other.style.cssText
    function apply(id) {
      for (const b of items) b.style.cssText = b.dataset.action === id ? active : normal
      values.set(key, id)
    }
    apply(values.get(key) || selected.dataset.action)
    for (const b of items)
      b.onclick = (e) => {
        e.stopPropagation()
        apply(b.dataset.action)
        feedback.textContent = '已选择 ' + b.textContent.trim()
      }
  }
  for (const b of all) {
    if (b.dataset.action.startsWith('select-week-'))
      b.onclick = (e) => {
        e.stopPropagation()
        feedback.textContent = '此示例仅提供第 2 周的排程'
      }
    if (b.dataset.action === 'save-week-schedule')
      b.onclick = (e) => {
        e.stopPropagation()
        feedback.textContent = '本次预览已保留排程，共 ' + total() + ' 位会员'
      }
  }
}
