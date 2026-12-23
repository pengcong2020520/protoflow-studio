// The generated rounds remain in project.json. This checkpoint also retains
// their exact pre-theme HTML, selection tree and any manual board changes.
export function encodeProject(project, state, first, fragments) {
  const { themed, ...saved } = state // derived Map, rebuilt from selected originals
  const markup = Object.create(null)
  for (const series of [first, ...Object.values(saved.series)]) {
    for (const card of series.variants) {
      if (!fragments[card.id]) throw Error('候选页面缺少内容')
      markup[card.id] = fragments[card.id]
    }
  }
  return JSON.stringify({
    key: project.live ? project.source : project.id,
    project,
    state: saved,
    first,
    markup,
  })
}

export function decodeProject(json) {
  const { key, project, state, first, markup } = JSON.parse(json)
  if (
    !(project.live ? key === project.source && /^live[0-9]+$/.test(project.id) : project.id === 'habit') ||
    !state.steps[state.at] ||
    !state.steps.first ||
    !state.steps.style ||
    !Array.isArray(state.snapshots)
  )
    throw Error('项目格式无效')
  const seen = new Set()
  function visit(id, parent) {
    const step = state.steps[id]
    if (seen.has(id) || step?.id !== id || step.parent !== parent) throw Error('页面树无效')
    seen.add(id)
    const series = id === 'style' ? first : state.series[id]
    const count = series?.variants.length || 0
    if (
      (step.selected !== null && (!Number.isInteger(step.selected) || !series?.variants[step.selected])) ||
      (step.round && !series?.variants[step.round * 3]) ||
      count % 3
    )
      throw Error('候选页面已缺失')
    for (const card of series?.variants || []) {
      if (!Object.hasOwn(markup, card.id) || typeof markup[card.id] !== 'string')
        throw Error('候选页面内容无效')
    }
    for (const child of step.children) visit(child, id)
  }
  visit('style', null)
  visit('first', 'style')
  if (!seen.has(state.at)) throw Error('无效的页面位置')
  return { project, state, first, markup }
}

export function autosaver(bridge, collect, report) {
  let timer,
    pending = new Set()
  const cache = new Map()
  function flush() {
    clearTimeout(timer)
    try {
      const { view, entries } = collect(pending)
      const changes = entries.filter(([id, value]) => cache.get(id) !== value)
      if (changes.length || cache.get('view') !== view) {
        const response = bridge.save({ entries: changes.map(([, value]) => value), view })
        if (!response?.ok) throw Error('本地写入失败')
        for (const [id, json] of changes) cache.set(id, json)
        cache.set('view', view)
      }
      pending.clear()
      report('已保存到本机')
      return true
    } catch {
      report('保存失败，点击重试', true)
      return false
    }
  }
  function change(id) {
    if (id) pending.add(id)
    clearTimeout(timer)
    timer = setTimeout(flush, 260)
    report('正在保存')
  }
  return { change, flush }
}
