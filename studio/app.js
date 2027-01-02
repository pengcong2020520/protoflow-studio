'use strict'
const $ = (s, el = document) => el.querySelector(s),
  $$ = (s, el = document) => Array.from(el.querySelectorAll(s))
import { paintLayer, solidHex } from './paint'
import { select } from 'd3-selection'
import { zoom as d3Zoom, zoomIdentity } from 'd3-zoom'
import interact from 'interactjs'
import { requestFor, settleNotes } from './requests'
import { inputLimits, imageLimitText, invalidImage, imageProblem } from '../shared/inputs'
import { frameDoc } from '../shared/render'
import { autosaver, encodeProject, decodeProject } from './checkpoint'
import { fitDetails } from './detail'
import { bindPage, session, slots } from './behavior'
import { alignPage, fitShortLabels, visualGuide, withReturn } from './theme'
import { assemble, reviewCopy, withChanges } from './panorama'
import { layout } from '../shared/layout'
import { inspectTheme, measureTheme, themeIssues } from './acceptance'
import { lint } from '../shared/lint'
import { initialRules, projectRules, acceptedRound, passedReview, redrawProblem } from '../shared/project'
import {
  pages,
  nearest,
  initialSteps,
  projectTitle,
  stories,
  liveBranches,
  setBranches,
  branchPlan,
  resetPages,
  archiveOrphans,
  visitStep,
  matchStyle,
} from './flow'
const { collection, fragments, mode: runtime, buildInfo } = JSON.parse($('#data').textContent)
let board,
  camera,
  panBehavior,
  disposeEditor,
  engines,
  task = 0
const network = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname)
let activeEngine = null,
  connectionId
const desktop = runtime === 'desktop' && window.studioWorkspace
let recorder, captureEditor
const scheduleSave = (id = current?.id) => recorder?.change(id)
const saveBadge = () =>
  desktop
    ? '<button type="button" class="save-state" data-act="save-now" title="已保存到本机，点击立即保存" aria-label="立即保存到本机">' +
      i('Save', 16) +
      '<span>已保存到本机</span></button>'
    : ''
async function api(path, body) {
  if (!network) throw Error('离线文件无法连接引擎。请打开本机预览。')
  const session = connectionId
  /** @type {Record<string,string>} */
  const headers = session ? { 'X-ProtoFlow-Connection': session } : {}
  const res = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { headers },
  ).catch(() => {
    throw Error('与本机服务的连接中断，请检查工作台是否仍在运行后重试。')
  })
  const result = await res.json().catch(() => {
    throw Error('本机服务响应格式异常，请重试')
  })
  if (session !== connectionId && path !== 'studio/connect') throw Error('连接已变更，请重试')
  if (res.status === 409) updateEngine(null)
  if (!res.ok) throw Error(result.error || '请求失败')
  return result
}
function frame(html, alt) {
  return `<iframe title="${esc(alt)}" sandbox="allow-same-origin" tabindex="-1" aria-hidden="true" class="screen-doc" srcdoc="${esc(frameDoc(html))}"></iframe>`
}
const picture = (id, alt = '') => `<span class="screen">${frame(fragments[id] || '', alt)}</span>`
const freshState = () => ({
  notes: /** @type {import('./requests').Note[]} */ ([]),
  draft: '',
  file: '',
  img: '',
  rules: initialRules.map((r) => r.enabled),
  at: 'style',
  steps: initialSteps(),
  edits: {},
  snapshots: [],
  locked: [],
  series: {},
})
const stepNow = () => state().steps[state().at]
function originals(node, project = current) {
  const s = states[project.id]
  if (node.id === 'style') return collection[project.id]
  if (s.series[node.id]) return s.series[node.id]
  if (node.id === 'first' && !project.live) {
    const source = collection[project.id],
      base = source.variants[s.steps.style.selected || 0]
    const first = collection[project.id + '-locked']?.variants
    const list = first ?? [base, ...source.variants.filter((v) => v !== base)]
    return (s.series.first = {
      reviews: [],
      variants: list.map((d, index) => {
        return {
          ...d,
          index,
          key: letters[index % 3],
          layout: /[\u4e00-\u9fff]/.test(d.layout) ? d.layout : d.why.split(/[。；]/)[0],
        }
      }),
    })
  }
  const example = !project.live && collection[node.entry]
  return (s.series[node.id] = example ? structuredClone(example) : { variants: [], reviews: [] })
}
function series(node = stepNow()) {
  const raw = originals(node)
  if (node.id === 'style' || !raw.variants.length) return raw
  const s = state(),
    base = selectedAt(s.steps.style)
  if (!base) return raw
  const first = node.id === 'first' ? null : selectedAt(s.steps.first)
  const origin = first || base
  s.themed ??= new Map()
  const cacheKey = origin.id + ':' + node.id
  if (s.themed.get(cacheKey)?.source === raw.variants) return s.themed.get(cacheKey)
  const guide = visualGuide(base.v, fragments[origin.id])
  const variants = raw.variants.map((d) => {
    const id = origin.id + '-' + node.id + '-' + d.id
    const html = alignPage(fragments[d.id], d.v, guide)
    const aligned =
      node.id === 'first'
        ? { html: fitShortLabels(html), actions: d.actions }
        : withReturn(html, d.actions, guide)
    fragments[id] = aligned.html
    return { ...d, id, actions: aligned.actions, v: base.v, sourceVisual: d.v }
  })
  // Keep each original round's audit available after the visual guide is
  // applied. Themed HTML is derived, while the review belongs to the draft.
  const result = { variants, reviews: raw.reviews, source: raw.variants }
  s.themed.set(cacheKey, result)
  return result
}
function selectedAt(node) {
  return node.selected === null ? null : series(node).variants[node.selected]
}
function ancestry(node, s = state()) {
  const a = []
  while (node) {
    a.unshift(node)
    node = s.steps[node.parent]
  }
  return a
}
function summarize(c) {
  return { style: c.v, layout: c.layout, title: c.title, reason: c.why }
}
function setActive(id) {
  const s = state()
  visitStep(s, id)
  navOpen = false
  hide()
  if (page !== 'study') route(pid())
  else study()
  scheduleSave()
}
const engineBtn = () =>
  btn(
    'engine',
    i('Cpu', 16) + '<span>' + esc(prefs.engine) + '</span>' + i('ChevronDown', 13),
    'soft connect',
    'aria-label="连接引擎"',
  )

const root = $('#root'),
  modal = $('#modal'),
  file = $('#attach')
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const i = (name, size = 18, cls = '') =>
  `<svg class="ico ${cls}" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><use href="#i-${name}"/></svg>`
const btn = (a, t, c = '', extra = '') =>
  `<button type="button" class="${c}" data-act="${esc(a)}" ${extra}>${t}</button>`
const tool = (a, img, label, c = '', size = 17, extra = '') =>
  btn(a, i(img, size), 'ico-btn ' + c, `aria-label="${esc(label)}" title="${esc(label)}" ${extra}`)

const mark = `<svg class="mark" width="32" height="32" viewBox="0 0 34 34" fill="none" aria-hidden="true"><path d="M3 9.5C3 8 4 6.9 5.2 6.4L16.3 1.8c1-.4 2.3-.4 3.4.1l10.1 4.7c1.6.7 1.6 2.7.1 3.4l-10.7 4.7c-.9.4-2.1.4-3 0L3 9.5Z" fill="#33c8a4"/><path d="M3 9.2v18.5c0 1.1.7 2 1.7 2.4l5.2 2.3c.9.4 1.8-.2 1.8-1.1V20.1l4.8 2.1c1 .4 2.1.4 3.1 0l9.1-4c1.5-.7 2.3-1.9 2.3-3.5V8.5c0 .7-.5 1.2-1.1 1.5L19 14.7c-.9.4-1.9.4-2.8 0L3 9.2Z" fill="#087b65"/><path d="m3 9.2 8.7 3.5v7.4l-8.7-4Z" fill="#075745"/><path d="M15.4 26.7c-.8-.4-.8-1.4.1-1.7l7.2-3.1c.9-.4 1.8-.4 2.8 0l3.4 1.4c.9.4.9 1.4 0 1.8l-7.4 3.2c-.8.3-1.8.3-2.6-.1Z" fill="#29bf9c"/></svg>`
const brand = `<span class="brand">${mark}<span>ProtoFlow <b>Studio</b></span></span>`
const avatar = `<span class="avatar" aria-hidden="true"><svg viewBox="0 0 40 40"><path fill="#f3e8c2" d="M0 0H40V40H0z"/><circle cx="27" cy="12" r="6" fill="#ecaa62"/><path d="M-1 24Q7 11 19 20T41 18V40H-1Z" fill="#78af92"/><path d="M-1 26Q8 31 22 22T45 24V43H-1Z" fill="#1c7767"/><path fill="#093f3a" d="M0 28Q10 22 23 32T40 29V40H0Z"/></svg></span>`
/** @type {import('./runtime').StudioProject[]} */
const projects = [
  {
    id: 'habit',
    title: '日常 · 习惯打卡',
    symbol: 'Sunrise',
    star: false,
    desc: '为上班族设计一个习惯打卡 App，每天可以轻松记录，也能看到自己的进步。',
  },
].filter((p) => collection[p.id])
const prefs = {
  filter: 'home',
  view: 'grid',
  sort: 0,
  search: '',
  draft: '',
  brand: false,
  img: '',
  fileName: '',
  engine: network ? '连接' : '离线预览',
}
// In-flight jobs belong to the project that launched them, even when the
// user is viewing another project's candidates. Never serialize request handles.
const projectJobs = new WeakMap()
function workFor(project = current) {
  if (!projectJobs.has(project)) projectJobs.set(project, { stream: null, redraw: null })
  return projectJobs.get(project)
}
/** @type {ReturnType<typeof setTimeout>|undefined} */
let idleTimer
/** @type {{label:string;run:()=>Promise<void>}|null} */
let pendingAfterConnect = null
const lastStepError = {}
const redrawProblems = new WeakMap()
function isStreamingHere(t = stepNow()) {
  const { stream } = workFor()
  return stream?.mode === 'generate' && stream.stepId === t.id
}
const hasNextRound = (t = stepNow()) => (t.round + 1) * 3 < series(t).variants.length
function isPrefetchingHere(t = stepNow()) {
  const { stream } = workFor()
  return stream?.mode === 'prefetch' && stream.stepId === t.id
}
function isRedrawingCard(c, t = stepNow()) {
  const { redraw } = workFor()
  return redraw?.stepId === t.id && redraw.index === c.index
}
function eligibleStyle(project, source, round) {
  if (!source.variants[round * 3]) return false
  if (!project.live && round === 0) return true // Bundled, non-generated example.
  if (project.brand && !source.reviewStates?.[round]) return true
  return (
    source.reviewStates?.[round] === 'done' &&
    passedReview(source.reviews[round], source.comparedScreens?.[round])
  )
}
function canSelect(step, index) {
  const source = originals(step),
    n = Math.floor(index / 3)
  if (step.id === 'style') return eligibleStyle(current, source, n)
  if (!source.reviewStates?.[n]) return true
  return source.reviewStates[n] === 'done' && passedReview(source.reviews[n], source.comparedScreens?.[n])
}
function stopIdleTimer() {
  clearTimeout(idleTimer)
  idleTimer = undefined
}
function finishRequest(owner, currentJob) {
  const s = states[owner.id]
  if (currentJob?.jobId && s.pending?.job === currentJob.jobId) {
    delete s.pending
    scheduleSave(owner.id)
  }
}
function retireConnection() {
  task++
  stopIdleTimer()
  for (const project of projects) {
    const work = projectJobs.get(project)
    if (!work) continue
    work.prefetch = false
    const s = states[project.id]
    if (work.stream) finishRequest(project, work.stream)
    for (const note of ensureNoteIds(s)) {
      if (note.status === 'generating') {
        note.status = 'cancelled'
        scheduleSave(project.id)
      }
    }
    if (s.pending) {
      delete s.pending
      scheduleSave(project.id)
    }
    work.stream = work.redraw = work.creating = null
  }
  if (modal.classList.contains('working')) hide()
}
function cancelActiveRequest(stateObj) {
  if (stateObj?.remoteId && stateObj?.jobId)
    return api('projects/' + stateObj.remoteId + '/jobs/' + stateObj.jobId + '/cancel', {}).catch(() => {})
  return Promise.resolve()
}
function cancelPrefetch() {
  stopIdleTimer()
  if (workFor().stream?.mode !== 'prefetch') return Promise.resolve()
  const old = workFor().stream
  workFor().stream = null
  const pending = cancelActiveRequest(old)
  if (page === 'study') refreshPrefetchControls()
  return pending
}
async function stopRunningJob() {
  const work = workFor()
  const projId = pid()
  if (work.stream) {
    const cur = work.stream
    work.stream = null
    if (cur.noteId) {
      const note = states[projId].notes.find((m) => m.id === cur.noteId)
      if (note && note.status === 'generating') note.status = 'cancelled'
    }
    finishRequest(current, cur)
    await cancelActiveRequest(cur)
  }
  if (work.redraw) {
    const cur = work.redraw
    work.redraw = null
    await cancelActiveRequest(cur)
  }
}
function ensureNoteIds(s) {
  if (!Array.isArray(s.notes)) s.notes = []
  s.notes.forEach((m, idx) => {
    if (!m.id) m.id = 'legacy-' + idx
  })
  return s.notes
}
function notesForStep(s, t = stepNow()) {
  return ensureNoteIds(s).filter((m) => m.stepId === t.id)
}
function friendlyStatus(text, fallback) {
  if (!text) return fallback
  if (
    /(-cli\b|diverge-|mobile-ui-|cleverless-|var\(--|data-action|正在生成\s*·|studio-compatible|visual-recipes|visual-replacement|visual-review|panorama-graph|panorama-review|interaction-review)/i.test(
      text,
    )
  )
    return fallback
  return text
}
const states = {}
for (const p of projects) states[p.id] = freshState()
let page = 'home',
  current = projects[0],
  navOpen = false,
  collapsed = false,
  viewing = 0,
  mode = 'screen',
  activeLane = 0,
  activeNode = '',
  focusBack,
  tipTimer
const pid = () => current.id,
  state = () => states[pid()],
  byId = (id) => projects.find((p) => p.id === id)
const info = () => (page === 'home' ? prefs : state())
const meta = (p) => (p.live ? '' : '内置示例 · ') + collection[p.id].variants.length + ' 种视觉风格'
const cmd = () => i('Command', 13) + 'K'
function flash(text) {
  let bar = $('.flash')
  ;(modal.open ? modal : document.body).append(bar)
  bar.textContent = text
  bar.classList.add('visible')
  clearTimeout(tipTimer)
  tipTimer = setTimeout(() => bar.classList.remove('visible'), 2700)
}
function hide() {
  if (modal.open && modal.classList.contains('engine-pane') && page === 'study')
    queueMicrotask(schedulePrefetch)
  if (modal.open && modal.classList.contains('working')) task++
  if (modal.open && modal.classList.contains('engine-pane') && !activeEngine && !verifying)
    pendingAfterConnect = null
  disposeEditor?.()
  disposeEditor = null
  if ($('.flash', modal)) document.body.append($('.flash', modal))
  if (modal.open) modal.close()
  document.body.classList.remove('dialog-open')
  modal.innerHTML = ''
  if (focusBack?.isConnected) focusBack.focus({ preventScroll: true })
  focusBack = null
}
function show(content, cls = '', focus = '') {
  disposeEditor?.()
  disposeEditor = null
  if ($('.flash', modal)) document.body.append($('.flash', modal))
  if (!modal.open) focusBack = document.activeElement
  modal.className = cls
  modal.innerHTML = content
  if (!modal.open) modal.showModal()
  document.body.classList.add('dialog-open')
  modal.scrollTop = 0
  const el = focus && $(focus, modal)
  if (el) el.focus({ preventScroll: true })
}
const modalTitle = (title, desc = '') =>
  `<div class="modal-head"><div><h2>${esc(title)}</h2>${desc ? '<p>' + esc(desc) + '</p>' : ''}</div>${tool('hide', 'X', '关闭', 'close', 20)}</div>`
const iconProject = (p) =>
  `<span class="projectico ${p.id}">${p.id === 'habit' ? i('ChartNoAxesColumn', 15) : i(p.symbol, 15)}</span>`
function panel() {
  const item = (act, name, icon) =>
    btn(
      'filter:' + act,
      i(icon, 18) + name,
      'nav-item ' + (prefs.filter === act ? 'active' : ''),
      prefs.filter === act ? 'aria-current="page"' : '',
    )
  return `<aside id="side" class="side ${navOpen ? 'open' : ''}"><div class="sidebrand">${brand}${tool('side', 'X', '收起导航', 'mobile')}</div>
 <nav>${item('home', '项目空间', 'LayoutGrid')}${item('star', '我的收藏', 'Star')}${item('trash', '回收站', 'Trash2')}</nav>
 <div class="recent"><h4>最近打开</h4>${[...projects]
   .filter((p) => !p.trash)
   .sort((a, b) => (b.last || 0) - (a.last || 0))
   .map((p) => btn('open:' + p.id, iconProject(p) + '<span >' + esc(p.title) + '</span>', 'nav-item mini'))
   .join('')}</div>
 <div class="sidefoot">${btn('engine', i('Settings2') + '引擎设置 <span class="online-dot"></span>', 'nav-item')}${btn('guide', i('CircleHelp') + '使用指南', 'nav-item')}</div><div class="user">${avatar}<div><b>本机工作区</b><small>${esc(buildInfo.display)}</small></div>${tool('account', 'ChevronsUpDown', '本机工作区信息')}</div></aside>`
}
function composer() {
  return `<div class="new-project"><div class="copyzone"><h1>今天想设计什么？</h1>
   <div class="promptbox" data-drop><textarea id="idea" aria-label="原型需求" placeholder="描述你的产品、使用场景和关键操作，或粘贴参考图…" maxlength="${inputLimits.brief}">${esc(prefs.draft)}</textarea><div class="file-preview"></div>
   <div class="promptbar">${btn('attach', i('Paperclip', 17) + '参考图', 'soft attach')}<span class="sep"></span>${btn('style', i(prefs.brand ? 'SwatchBook' : 'Shapes', 17) + '<span>' + (prefs.brand ? '沿用已有风格' : '自由探索') + '</span>' + i('ChevronDown', 14), 'soft stylepick')}<span class="grow"></span>${btn('start', '生成 3 版' + i('ArrowRight', 17), 'primary start', 'title="开始生成"')}</div>
   </div><div class="ideas"><span>试试</span>${[['habit', '习惯养成']]
     .filter(([id]) => collection[id])
     .map(([id, text]) => btn('fill:' + id, text, 'chip'))
     .join('')}</div>
  </div><div class="artwork">${$('#art').innerHTML}</div></div>`
}
function cover(p) {
  if (p.live)
    return (
      '<div class="cover ceramic">' +
      collection[p.id].variants
        .slice(0, 3)
        .map(
          (v, j) =>
            '<div class="slab clay-' + ['left', 'right', 'center'][j] + '">' + picture(v.id) + '</div>',
        )
        .join('') +
      '</div>'
    )
  return `<div class="cover habitcover"><div class="slab hab1">${picture('habit2')}</div><div class="slab hab2">${picture('habit1')}</div><div class="slab hab3">${picture('habit0')}</div></div>`
}
const editFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
function editLabel(p) {
  return Number.isSafeInteger(p.updatedAt) && p.updatedAt > 0 && p.updatedAt <= 8640000000000000
    ? editFormatter.format(p.updatedAt)
    : p.live
      ? '暂无编辑时间'
      : '可离线试选'
}
function markEdited(p = current) {
  p.updatedAt = Date.now()
  scheduleSave(p.id)
}
function drawCards() {
  let list = projects.filter(
    (p) =>
      (prefs.filter === 'trash' ? p.trash : !p.trash) &&
      (prefs.filter !== 'star' || p.star) &&
      p.title.toLowerCase().includes(prefs.search.trim().toLowerCase()),
  )
  list.sort((a, b) =>
    prefs.sort ? a.title.localeCompare(b.title, 'zh-CN') : (b.updatedAt || 0) - (a.updatedAt || 0),
  )

  const contents = list
    .map(
      (
        p,
      ) => `<article class="project-card"><button data-act="${p.trash ? 'restore' : 'open'}:${p.id}" class="project-link" aria-label="${p.trash ? '恢复' : '打开'} ${esc(p.title)}">
   ${cover(p)}
   <span class="p-info"><b>${esc(p.title)}</b><span>${p.trash ? '在回收站中' : meta(p) + '<span class="dotsep">·</span>' + editLabel(p)}</span></span></button>
   <div class="p-actions">${p.trash ? btn('restore:' + p.id, '恢复', 'soft') : tool('fav:' + p.id, 'Star', p.star ? '取消收藏' : '收藏', p.star ? 'starred' : '', 16, 'aria-pressed="' + p.star + '"') + tool('manage:' + p.id, 'Ellipsis', '项目操作', '', 19)}</div></article>`,
    )
    .join('')
  if (!$('#cards')) return
  $('#cards').className = 'projects ' + prefs.view
  $('#cards').innerHTML =
    contents ||
    `<div class="empty">${i(prefs.search ? 'Search' : prefs.filter === 'trash' ? 'Trash2' : 'Star', 28)}<b>${prefs.search ? '没有找到匹配的项目' : prefs.filter === 'trash' ? '回收站为空' : prefs.filter === 'home' ? '输入需求或添加参考图，新建第一个项目' : '还没有收藏项目'}</b>${btn(prefs.search ? 'clear' : 'filter:home', prefs.search ? '清除搜索' : '返回项目空间', 'soft')}</div>`
}
function home() {
  page = 'home'
  root.className = 'home'
  root.innerHTML = `${panel()}<div class="side-mask" data-act="side"></div>
 <section class="hub ${prefs.filter === 'home' ? 'fresh' : ''}">
 <div class="home-engine">${saveBadge()}${engineBtn()}</div><div class="mobnav">${tool('side', 'Menu', '打开菜单')}${brand}${engineBtn()}</div>
 <div class="inner">
 ${prefs.filter === 'home' ? composer() : ''}
 <div class="projects-area">
 <div class="section-title"><h2>${{ home: '我的项目', star: '我的收藏', trash: '回收站' }[prefs.filter]}</h2><span class="grow"></span>
 <label class="search">${i('Search', 16)}<input type="search" aria-label="搜索项目" value="${esc(prefs.search)}" placeholder="搜索项目"><kbd>${cmd()}</kbd></label>
 ${btn('sort', i('ArrowDownUp', 16) + '<span>' + (prefs.sort ? '按名称' : '最近编辑') + '</span>' + i('ChevronDown', 13), 'soft sort')}
 <div class="views">${['grid', 'list'].map((k, j) => tool('view:' + k, j ? 'List' : 'Grid2X2', j ? '列表视图' : '网格视图', prefs.view === k ? 'active' : '', 16, 'aria-pressed="' + (prefs.view === k) + '"')).join('')}</div>
 </div><div id="cards"></div>
 </div></div></section>`
  drawCards()
  showAttachment()
}

const numbered = (n) => String(n + 1).padStart(2, '0')
const letters = ['A', 'B', 'C']
const bundle = () => series()
const roundItems = () => bundle().variants.slice(stepNow().round * 3, stepNow().round * 3 + 3)
const choice = () => selectedAt(stepNow())
const selectedId = (idx) => stepNow().selected === idx
function topbar(isBoard = false) {
  const active = isBoard ? 'board' : 'study'
  const tab = (txt, name, ic) =>
    btn(
      name,
      i(ic, 16) + txt,
      'tab ' + (active === name ? 'active' : ''),
      'aria-pressed="' + (active === name) + '"',
    )
  const s = state()
  return `<div class="topbar"><div class="top-left">
 ${btn('home', brand, 'home-link', 'title="返回项目空间" aria-label="返回项目空间"')}<span class="sep"></span>${btn('projects', iconProject(current) + '<span>' + (current.live ? '' : '示例 · ') + esc(current.title) + '</span>' + i('ChevronDown', 14), 'soft pname', 'aria-label="切换项目"')}
 </div><div class="tabs">${tab('方案探索', 'study', 'PanelsTopLeft')}${tab('全景画板', 'board', 'Workflow')}</div>
 <div class="top-right">${saveBadge()}${engineBtn()}
 ${isBoard ? btn('checks', i('CircleCheck', 16) + '规范检查', 'soft engine') + btn('play', i('Play', 15) + '<span>交互预览</span>', 'outline play-tour', 'aria-label="交互预览"') + btn('export', i('Download', 16) + '导出', 'primary') : btn('createboard', i('Workflow', 16) + '生成全景图', 'primary full-action', s.steps.first.selected === null ? 'disabled title="选好首屏后生成全景图"' : '') + btn('gallery', i('GalleryHorizontalEnd', 16) + '<span>全部方案</span>', 'soft mobile-gallery', 'aria-label="全部方案"')}</div>
 </div>`
}
const rules = initialRules.map((r) => r.label)
function stageNav() {
  const s = state(),
    seen = new Set()
  const hasVariants = (node) =>
    Boolean(
      node &&
      (node.id === 'first'
        ? s.series.first?.variants?.length || s.steps.first.selected !== null
        : originals(node).variants?.length),
    )
  const hasProgress = (node) => {
    if (!node || seen.has(node.id)) return false
    seen.add(node.id)
    const hit = Boolean(
      selectedAt(node) ||
      hasVariants(node) ||
      s.at === node.id ||
      isStreamingHere(node) ||
      (node.children || []).some((id) => hasProgress(s.steps[id])),
    )
    seen.delete(node.id)
    return hit
  }
  const renderButton = (node, depth) => {
    const on = s.at === node.id
    const streaming = isStreamingHere(node)
    const done = Boolean(selectedAt(node))
    const ready = hasVariants(node)
    const enabled =
      depth === 0 ? true : depth === 1 ? Boolean(selectedAt(s.steps.style) || hasProgress(node)) : true
    const label = depth === 0 ? '选择风格' : depth === 1 ? '首屏设计' : node.name
    const statusText = streaming ? '生成中' : done ? '已选定' : ready ? '已生成，待选用' : '未生成，点击生成'
    const badge = streaming
      ? '<span class="step-badge pulse" aria-hidden="true"></span>'
      : done && (!on || depth >= 2)
        ? '<span class="step-badge">' + i('Check', 11) + '</span>'
        : depth <= 1
          ? '<span class="step-badge">' + (depth + 1) + '</span>'
          : '<span class="step-badge ' + (ready ? 'dot-ready' : 'dot-todo') + '" aria-hidden="true"></span>'
    const cls = [
      'step-node',
      depth >= 2 ? 'page-node' : '',
      on ? 'here' : done ? 'done' : ready ? 'ready' : 'todo',
      streaming ? 'streaming' : '',
    ]
      .filter(Boolean)
      .join(' ')
    const tip = enabled ? `切换到「${label}」（${statusText}）` : '请先选择风格'
    return btn(
      'visit:' + node.id,
      badge + '<span class="step-label">' + esc(label) + '</span>',
      cls,
      (enabled ? `title="${esc(tip)}"` : 'disabled title="请先选择风格"') +
        (on ? ' aria-current="step"' : ''),
    )
  }
  const renderNode = (node, depth, trail = new Set()) => {
    if (!node || trail.has(node.id)) return ''
    const nextTrail = new Set(trail)
    nextTrail.add(node.id)
    const head = renderButton(node, depth)
    if (depth === 0) {
      const first = s.steps.first
      return first
        ? `<div class="step-chain">${head}${i('ChevronRight', 13)}${renderNode(first, 1, nextTrail)}</div>`
        : head
    }
    const kids = (node.children || []).map((id) => s.steps[id]).filter((k) => k && !nextTrail.has(k.id))
    const expand = kids.length > 0 && (Boolean(selectedAt(node)) || kids.some((k) => hasProgress(k)))
    if (!expand) return head
    if (kids.length === 1) {
      return `<div class="step-chain">${head}${i('ChevronRight', 13)}${renderNode(kids[0], depth + 1, nextTrail)}</div>`
    }
    return `<div class="step-chain">${head}${i('ChevronRight', 13)}<div class="step-branches" role="group" aria-label="${esc(depth === 1 ? '首屏下级页面' : node.name + '下级页面')}">${kids
      .map((k) => `<div class="step-branch">${renderNode(k, depth + 1, nextTrail)}</div>`)
      .join('')}</div></div>`
  }
  return `<div class="steps step-tree" role="navigation" aria-label="页面层级导航">${renderNode(s.steps.style, 0)}</div>`
}
function optionsPanel(parent) {
  const s = state()
  return parent.children
    .map((k) => {
      const t = s.steps[k],
        v = selectedAt(t)
      return btn(
        'visit:' + k,
        i(v ? 'CircleCheckBig' : 'CircleDashed', 16) +
          '<span><b>' +
          esc(t.name) +
          '</b><small>' +
          esc(v ? (t.auto ? '推荐 · ' : '已选 · ') + v.title : '从「' + t.via + '」进入') +
          '</small></span>' +
          i('ChevronRight', 14),
        'branch-link ' + (s.at === k ? 'now' : '') + (v ? ' decided' : ''),
      )
    })
    .join('')
}
function showArchive() {
  const archived = state().archivedNotes || []
  show(
    modalTitle(
      '已归档要求',
      '旧分支已移除。这些内容仅保存在本机，复制到本页草稿后可修改，发送时才交给引擎。',
    ) +
      '<div class="branch-options">' +
      archived
        .map((m, j) =>
          btn(
            'import-note:' + j,
            '<span><b>' +
              esc(m.stepName || '旧版要求') +
              '</b><small>' +
              esc(m.text || '参考图') +
              '</small></span>' +
              (m.img ? '<img alt="归档参考图" width="48" src="' + esc(m.img) + '">' : '') +
              '<em>复制到草稿</em>',
            'branch-link choice-row',
          ),
        )
        .join('') +
      '</div>',
  )
}
function discussion() {
  const s = state(),
    t = stepNow(),
    parent = s.steps[t.parent]
  const foundation = selectedAt(s.steps.style)
  const intro =
    t.id === 'style'
      ? '先看色彩、字体和质感。这里的页面是风格样张，下一步再决定首屏怎么排。'
      : t.id === 'first'
        ? '沿用选定的风格，比较首屏的内容顺序和操作入口。选定一版后，继续设计从它进入的页面。'
        : '下面是从' +
          (parent.id === 'first' ? '首屏' : '「' + esc(parent.name) + '」') +
          '进入的页面。沿用首屏的色彩、字体和控件，每次换一换会给出三种新布局。'
  return `<div class="discuss"><div class="pane-heading"><h3>${i('MessageSquareText', 18)}设计对话</h3>${tool('collapse', 'PanelLeftClose', '收起设计对话')}</div>
 <div class="dialog-feed">
 ${t.id === 'style' ? '<div class="bubble">' + esc(s.brief || current.desc) + '</div>' : btn('visit:style', dots(foundation.v) + '<span>' + esc(caption(foundation)) + '</span>' + i('ChevronRight', 14), 'foundation')}
 <div class="ai-id">${mark}ProtoFlow</div>
 <div class="ai-note">${intro}</div>
 ${
   t.id !== 'style' && t.id !== 'first'
     ? '<div class="division">同级页面</div>' +
       optionsPanel(parent) +
       (t.children.length ? '<div class="division">下一级页面</div>' + optionsPanel(t) : '')
     : `<div class="rationales">${roundItems()
         .map(
           (d, j) =>
             `<div><span>${letters[j]}</span><div><b>${esc(t.id === 'style' ? d.v.name : d.title)}</b><p>${esc(t.id === 'style' ? d.styleSummary || d.v.treatment : d.layout)}</p></div></div>`,
         )
         .join('')}</div>`
 }
 ${s.archivedNotes?.length ? btn('archive', '查看已归档要求（' + s.archivedNotes.length + '）', 'soft') : ''}
 <div class="extra-notes">${notesForStep(s, t)
   .map((m) => {
     let metaHtml = ''
     if (m.status === 'generating') {
       metaHtml = `<span class="note-status running"><span class="pulse-dot"></span>正在按此要求重画「${esc(t.name)}」…</span>`
     } else if (m.status === 'applied') {
       metaHtml =
         `<span class="note-status applied">${i('Check', 12)}已按此要求生成 3 版方案</span>` +
         (Number.isInteger(m.round) && m.round !== t.round
           ? btn('round:' + m.round, '查看第 ' + (m.round + 1) + ' 轮', 'note-act')
           : '') +
         btn('retry-note:' + m.id, '重新生成', 'note-act')
     } else if (m.status === 'waiting-engine') {
       metaHtml =
         '<span class="note-status warn">等待连接引擎后自动重画</span>' +
         btn('retry-note:' + m.id, '连接并重画', 'note-act primary-link')
     } else if (m.status === 'interrupted') {
       metaHtml =
         '<span class="note-status warn">上次生成中断，未重新发送</span>' +
         btn('retry-note:' + m.id, '重试', 'note-act primary-link')
     } else if (m.status === 'cancelled') {
       metaHtml =
         '<span class="note-status">已停止生成</span>' +
         btn('retry-note:' + m.id, '重试', 'note-act primary-link')
     } else if (m.status === 'error') {
       metaHtml =
         `<span class="note-status err" title="${esc(m.error || '')}">${esc((m.error || '生成失败').slice(0, 42))}</span>` +
         btn('retry-note:' + m.id, '重试', 'note-act primary-link')
     } else if (m.status === 'offline') {
       metaHtml = '<span class="note-status">离线预览无法调用模型，请在桌面端重试</span>'
     } else {
       metaHtml =
         '<span class="note-status warn">尚未应用到当前方案</span>' +
         btn('retry-note:' + m.id, '按此要求重画', 'note-act primary-link')
     }
     if (m.trimmed)
       metaHtml += '<span class="note-status">已保留本条要求，较早的补充要求超出长度上限，未发送。</span>'
     return `<div class="note-item"><div class="bubble">${tool('remove-note:' + m.id, 'X', '移除此条要求', 'note-del', 13)}${esc(m.text)}${m.img ? '<img alt="补充参考" src="' + esc(m.img) + '">' : ''}</div><div class="note-meta">${metaHtml}</div></div>`
   })
   .join('')}</div></div>
 <div class="compose-mini">
 ${btn('rules', i('ShieldCheck', 16) + '项目规则<span class="rule-count">' + s.rules.filter(Boolean).length + '</span><span class="grow"></span>' + i('Settings2', 15), 'soft rules')}
 <div class="small-prompt" data-drop><textarea id="note" aria-label="补充需求" placeholder="描述要调整的布局、控件或交互" maxlength="${inputLimits.note}">${esc(s.draft)}</textarea><div class="file-preview"></div><div class="promptbar">${tool('attach', 'Paperclip', '添加参考图')}<span class="send-hint">Enter 发送并重画</span><span class="grow"></span>${tool('send', 'ArrowUp', '发送并按此要求重画「' + esc(t.name) + '」', 'send', 18, s.draft.trim() || s.img ? '' : 'disabled')}</div></div>
 </div></div>`
}
function dots(v) {
  return (
    '<span class="dots">' +
    [v.canvas, v.ink, v.primary, v.accent].map((c) => '<span style="background:' + c + '"></span>').join('') +
    '</span>'
  )
}
const caption = (c) => c.v.name.replace(/风$/, '')
const actionLabel = (t) => (t.id === 'style' ? '选用并设计首屏' : t.id === 'first' ? '选为首屏' : '选用此版')
// Read the actual inert preview after layout, including local sample pages.
// Do not infer button position from markup order or CSS declarations.
document.addEventListener(
  'load',
  (event) => {
    const iframe = event.target
    if (
      !(iframe instanceof HTMLIFrameElement) ||
      !iframe.matches('article.variant .mini-phone iframe.screen-doc')
    )
      return
    const article = iframe.closest('article.variant')
    const row = article?.querySelector('[data-action-place]')
    const doc = iframe.contentDocument
    if (!row || !doc?.body) return
    const entries = Array.from(doc.querySelectorAll('button[data-action]')).flatMap((button) => {
      const rect = button.getBoundingClientRect()
      const label = (button.getAttribute('aria-label') || button.textContent || '')
        .trim()
        .replace(/\s+/g, ' ')
      if (!label || !rect.height || !rect.width || /^(返回|后退|返回上一页|返回上一级|关闭)$/.test(label))
        return []
      const hint = row.getAttribute('title') || ''
      const rank = hint.includes(label) ? 1 : 0
      return [{ label, rect, rank }]
    })
    const best = entries.sort(
      (a, b) => b.rank - a.rank || b.rect.width * b.rect.height - a.rect.width * a.rect.height,
    )[0]
    if (!best || !doc.documentElement.clientHeight) return
    const { rect, label } = best
    const y = (rect.top + rect.height / 2) / doc.documentElement.clientHeight
    const location = y < 1 / 3 ? '上部' : y < 2 / 3 ? '中部' : '下部'
    const value = location + ' · ' + label
    row.textContent = value
    row.setAttribute('title', value)
  },
  true,
)

const trimLine = (s = '', max = 44) => {
  const clean = String(s)
    .replace(/\s+/g, ' ')
    .replace(/[。；]+$/, '')
    .trim()
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean
}
function cardComparison(c, t) {
  const v = c.v || {}
  const b = bundle()
  const round = Math.floor(c.index / 3)
  const screen = c.screen
  const visualFocus = trimLine(
    screen?.focus || c.styleSummary || v.treatment || (/[一-鿿]/.test(v.motif) ? v.motif : '') || c.title,
    48,
  )
  const nonBackActions = (c.actions || []).filter(
    (a) =>
      a.kind !== 'back' &&
      a.actionId !== 'pf-back' &&
      !/^(?:返回|后退|返回上一页|返回上一级|关闭|取消)$/.test((a.label || '').trim()),
  )
  const actionNames = nonBackActions
    .map((a) => (a.label || a.suggestedTargetTitle || '').trim())
    .filter(Boolean)
    .slice(0, 2)
  const mainAction = trimLine(
    [screen?.action || (actionNames.length ? '「' + actionNames.join('」「') + '」' : '')]
      .filter(Boolean)
      .join(' · '),
    38,
  )
  const routeTargets = [
    ...new Set(
      nonBackActions
        .filter((a) => a.kind !== 'inline-state')
        .map((a) => (a.suggestedTargetTitle || a.label || '').trim())
        .filter(Boolean),
    ),
  ]
  const inlineTargets = nonBackActions
    .filter((a) => a.kind === 'inline-state')
    .map((a) => (a.label || a.stateDesc || '').trim())
    .filter(Boolean)
  const layoutText = /[\u4e00-\u9fff]/.test(c.layout || '')
    ? trimLine(c.layout, 24)
    : /[\u4e00-\u9fff]/.test(c.recipe?.layoutSkeleton || '')
      ? trimLine(c.recipe.layoutSkeleton, 20)
      : ''
  const routeSummary = routeTargets.length
    ? '通往 ' + routeTargets.slice(0, 2).join(' / ') + (routeTargets.length > 2 ? ' 等' : '')
    : inlineTargets.length
      ? '页内 ' + trimLine(inlineTargets[0], 14)
      : ''
  const pathLine = trimLine([routeSummary, layoutText].filter(Boolean).join(' · '), 40)
  const latestReview = b.reviews?.[round]?.at(-1)
  const pairHit =
    c.key && latestReview?.checks?.find((chk) => chk.pair?.split('/').includes(c.key) && chk.evidence?.trim())
  const peers = b.variants.slice(round * 3, round * 3 + 3).filter((x) => x && x.id !== c.id)
  const fontMap = { serif: '衬线标题', sans: '无衬线', mono: '等宽数字', rounded: '圆体标题' }
  const cornerMap = { square: '直角', small: '小圆角', large: '大圆角', pill: '胶囊圆角' }
  let diff = ''
  if (pairHit && !c.why && !v.treatment) {
    diff = trimLine(pairHit.evidence.replaceAll('；', '，').replaceAll('：', '，'), 40)
  } else if (t.id === 'style' && v.display) {
    const uniqueFont = peers.every((p) => p.v?.display !== v.display) ? fontMap[v.display] : ''
    const uniqueCorner = peers.every((p) => p.v?.corners !== v.corners) ? cornerMap[v.corners] : ''
    diff = trimLine(
      [uniqueFont, uniqueCorner, trimLine(v.treatment || c.why || '', 26)].filter(Boolean).join(' · '),
      40,
    )
  } else {
    diff = trimLine(
      c.why && c.why !== c.layout
        ? c.why
        : /[\u4e00-\u9fff]/.test(c.recipe?.interactionModel || '')
          ? c.recipe.interactionModel
          : screen?.evidence || '',
      40,
    )
  }
  const summaryRows = [
    ['主视觉', visualFocus],
    ['主操作', mainAction],
    ['布局/路径', pathLine],
    ['本版差异', diff],
  ].filter(([, val]) => val)
  if (!summaryRows.length) return ''
  const extra = []
  if (screen?.focus) extra.push(['画面重点', screen.focus])
  if (screen?.action) extra.push(['操作说明', screen.action])
  if (pairHit) extra.push(['两版对比', pairHit.evidence])
  if (layoutText && c.layout !== c.why) extra.push(['布局', c.layout || layoutText])
  if (c.why && trimLine(c.why, 40) !== diff) extra.push(['设计思路', c.why])
  if (t.id === 'style' && v.treatment && !diff.includes(trimLine(v.treatment, 18)))
    extra.push(['视觉处理', v.treatment])
  if (screen?.evidence && trimLine(screen.evidence, 40) !== diff) extra.push(['实图验收', screen.evidence])
  if (routeTargets.length) extra.push(['全部去向', routeTargets.join('、')])
  const listHtml = `<dl class="v-compare" aria-label="方案对比要点">${summaryRows
    .map(
      ([k, val]) =>
        `<div class="vc-row"><dt>${esc(k)}</dt><dd ${k === '主操作' ? 'data-action-place' : ''} title="${esc(val)}">${esc(val)}</dd></div>`,
    )
    .join('')}</dl>`
  if (!extra.length) return `<div class="v-brief">${listHtml}</div>`
  return `<details class="v-brief"><summary class="v-brief-toggle">${listHtml}<span class="vc-more"><span>展开细节</span>${i('ChevronDown', 13)}</span></summary><div class="vc-detail">${extra
    .map(([k, val]) => `<p><b>${esc(k)}</b> ${esc(val)}</p>`)
    .join('')}</div></details>`
}
function studyCard(c) {
  const v = c.v,
    j = c.index % 3,
    on = selectedId(c.index),
    t = stepNow()
  if (isRedrawingCard(c, t)) {
    return `<article class="variant skeleton redrawing-slot ${(t.mobileChoice || 0) === j ? 'phone-visible ' : ''}">
  <div class="v-name"><span class="varnum">${letters[j]}</span><h3 title="正在重画 ${letters[j]} 版">正在重画 ${letters[j]} 版…</h3><span class="grow"></span>${btn('stop-stream', '停止', 'soft stop-inline')}</div>
  <div class="colors"><span class="skel-dot"></span><span>${esc(workFor().redraw.statusText || '单独重新构思这一版')}</span></div>
  <div class="mini-phone skel-phone"><div class="skel-shimmer"></div></div>
  <div class="v-actions"><span class="skel-btn">重新绘制中…</span></div>
 </article>`
  }
  const eligible = canSelect(t, c.index)
  return `<article class="variant ${(t.mobileChoice || 0) === j ? 'phone-visible ' : ''}${on ? 'picked' : ''}">
  <div class="v-name"><span class="varnum">${letters[j]}</span><h3 title="${esc(c.title)}">${esc(t.id === 'style' ? caption(c) : c.title)}</h3><span class="grow"></span>${network && eligible && c.ref ? tool('redraw:' + c.index, 'RefreshCw', '只换 ' + letters[j] + ' 版', 'redraw-btn', 15, workFor().redraw || isStreamingHere(t) ? 'disabled' : '') : ''}${tool('enlarge:' + c.index, 'Maximize2', '放大' + letters[j] + '版', '', 16)}</div>
  ${btn('palette:' + c.index, dots(v) + '<span>' + (t.id === 'first' ? esc(caption(c)) : { serif: '衬线标题', sans: '无衬线', mono: '等宽数字', rounded: '圆体标题' }[v.display] + ' · ' + { square: '直角', small: '小圆角', large: '大圆角', pill: '胶囊' }[v.corners]) + '</span>' + i('ChevronRight', 12), 'colors', 'aria-label="查看' + letters[j] + '版视觉规范"')}
  ${cardComparison(c, t)}
  ${btn('enlarge:' + c.index, picture(c.id, c.title), 'mini-phone', 'aria-label="查看' + letters[j] + '版 ' + esc(c.title) + '"')}
  <div class="v-actions">${btn('pick:' + c.index, (on ? i('Check', 16) + '已选用，继续' : actionLabel(t)) + i('ArrowRight', 15), on ? 'primary choose' : 'outline choose', eligible && !workFor().redraw ? '' : 'disabled')}</div>
 </article>`
}
function streamSlot(key, j, t) {
  const ready = workFor().stream?.cards?.[key]
  if (ready) {
    const v = ready.visual
    const sig = 'ready:' + ready.card.htmlFragment.length + ':' + ready.card.title
    const screenHtml = '<span class="screen">' + frame(ready.card.htmlFragment, ready.card.title) + '</span>'
    return `<article class="variant streamed ${(t.mobileChoice || 0) === j ? 'phone-visible ' : ''}" data-slot="${key}" data-sig="${esc(sig)}">
  <div class="v-name"><span class="varnum">${letters[j]}</span><h3 title="${esc(ready.card.title)}">${esc(t.id === 'style' ? (v?.name || '').replace(/风$/, '') || ready.card.title : ready.card.title)}</h3><span class="grow"></span><span class="ready-tag">已就绪</span>${tool('enlarge-stream:' + key, 'Maximize2', '放大' + letters[j] + '版', '', 16)}</div>
  ${v ? `<div class="colors">${dots(v)}<span>${esc(t.id === 'style' ? v.name : { serif: '衬线标题', sans: '无衬线', mono: '等宽数字', rounded: '圆体标题' }[v.display] + ' · ' + { square: '直角', small: '小圆角', large: '大圆角', pill: '胶囊' }[v.corners])}</span></div>` : ''}
  ${cardComparison({ ...ready.card, index: j, key, v: v || {}, why: ready.card.designRationale }, t)}
  ${btn('enlarge-stream:' + key, screenHtml, 'mini-phone', 'aria-label="放大查看 ' + key + ' 版"')}
  <div class="v-actions"><span class="skel-btn done">等待其余方案就绪…</span></div>
 </article>`
  }
  const preview = workFor().stream?.previews?.[key]
  const sig = preview ? 'plan:' + preview.title + ':' + preview.label : 'wait'
  return `<article class="variant skeleton ${(t.mobileChoice || 0) === j ? 'phone-visible ' : ''}" data-slot="${key}" data-sig="${esc(sig)}">
  <div class="v-name"><span class="varnum">${letters[j]}</span><h3 title="${esc(preview?.title || '构思中…')}">${esc(preview?.title || '正在构思方案 ' + key + '…')}</h3><span class="grow"></span><span class="skel-badge">绘制中</span></div>
  <div class="colors">${preview?.visual ? dots(preview.visual) : '<span class="skel-dot"></span>'}<span>${esc(preview?.label || '等待规划方向')}</span></div>
  <div class="mini-phone skel-phone"><div class="skel-shimmer"></div></div>
  <div class="v-actions"><span class="skel-btn">生成完成后即可选用</span></div>
 </article>`
}
function streamBarHtml(t = stepNow()) {
  if (!isStreamingHere(t)) return ''
  return `<div class="stream-bar" role="status" aria-live="polite"><span class="pulse-dot"></span><b>${esc(workFor().stream.taskName || '正在生成三版')}</b><span class="stream-text">${esc(workFor().stream.statusText || '准备中…')}</span><span class="grow"></span><span class="stream-count">${workFor().stream.doneCount || 0}/3</span>${btn('stop-stream', '停止', 'soft stop-inline')}</div>`
}
function prefetchControl(t) {
  if (!workFor().prefetch || isStreamingHere(t)) return ''
  return btn(
    'toggle-prefetch',
    isPrefetchingHere(t) ? '预备中 · 停止' : '已开预备 · 关闭',
    'soft',
    'title="本项目在本次连接期间预备下一轮，可能消耗额外额度"',
  )
}
function nextBtnHtml(t = stepNow()) {
  return (
    '<span class="prefetch-state" aria-live="polite">' +
    prefetchControl(t) +
    '</span>' +
    btn('next', i('Shuffle', 16) + '换一换', 'outline next', isStreamingHere(t) ? 'disabled' : '')
  )
}
function refreshPrefetchControls() {
  const t = stepNow()
  const nx = $('.actions .next')
  if (nx) nx.disabled = isStreamingHere(t)
  const hint = $('.prefetch-state')
  if (hint && hint.innerHTML !== prefetchControl(t)) hint.innerHTML = prefetchControl(t)
}
function refreshStreamDom() {
  if (page !== 'study') return
  const t = stepNow()
  const bar = $('.stream-bar')
  if (bar && isStreamingHere(t)) {
    const textEl = $('.stream-text', bar)
    const countEl = $('.stream-count', bar)
    const titleEl = $('b', bar)
    if (titleEl) titleEl.textContent = workFor().stream.taskName || '正在生成三版'
    if (textEl) textEl.textContent = workFor().stream.statusText || '准备中…'
    if (countEl) countEl.textContent = (workFor().stream.doneCount || 0) + '/3'
  } else if (!bar && isStreamingHere(t)) {
    $('.study-heading')?.insertAdjacentHTML('afterend', streamBarHtml(t))
  }
  const grid = $('.study')
  if (grid && isStreamingHere(t)) {
    const existing = letters.map((k) => $(`[data-slot="${k}"]`, grid))
    if (existing.every(Boolean)) {
      letters.forEach((k, j) => {
        const ready = workFor().stream?.cards?.[k]
        const preview = workFor().stream?.previews?.[k]
        const nextSig = ready
          ? 'ready:' + ready.card.htmlFragment.length + ':' + ready.card.title
          : preview
            ? 'plan:' + preview.title + ':' + preview.label
            : 'wait'
        if (existing[j].dataset.sig !== nextSig) existing[j].outerHTML = streamSlot(k, j, t)
      })
    } else {
      grid.innerHTML = letters.map((k, j) => streamSlot(k, j, t)).join('')
    }
  } else if (
    grid &&
    workFor().redraw &&
    workFor().redraw.projectId === pid() &&
    workFor().redraw.stepId === t.id
  ) {
    grid.innerHTML = roundItems().map(studyCard).join('')
  }
  refreshPrefetchControls()
}
function reviewLink(reviews, blocked) {
  if (!reviews?.length) return ''
  const latest = reviews.at(-1)
  const changes = reviews.slice(0, -1).flatMap((r) => r.redraw)
  const updated = [...new Set(changes)].join('、')
  const status = blocked ? '比对未通过' : latest.checks.length + ' 对通过'
  const note = updated ? '已重画 ' + updated : ''
  const label = esc(['查看画面比对记录', status, note].filter(Boolean).join('，'))
  return btn(
    'review',
    i('ScanEye', 15) +
      (blocked ? status : '查看比对 · ' + status) +
      (note ? '<span>· ' + esc(note) + '</span>' : '') +
      i('ChevronRight', 13, 'review-arrow'),
    'review-link' + (blocked ? ' unresolved' : ''),
    'title="' + label + '" aria-label="' + label + '"',
  )
}
function study() {
  page = 'study'
  if (desktop) state().lastView = page
  const s = state(),
    t = stepNow(),
    r = t.round,
    b = bundle(),
    reviews = b.reviews[r],
    blocked = b.variants.length > 0 && !canSelect(t, r * 3),
    total = b.variants.length,
    streaming = isStreamingHere(t)
  const parent = s.steps[t.parent]
  root.className = 'editor exploring ' + (collapsed ? 'slim ' : '') + (navOpen ? 'side-active' : '')
  const missing = pages(s).filter((n) => !selectedAt(n))
  const cardsHtml = streaming
    ? letters.map((k, j) => streamSlot(k, j, t)).join('')
    : roundItems().map(studyCard).join('')
  const stepErr =
    lastStepError[pid() + ':' + t.id] ||
    (t.retryBatch === true ? '上次生成未完成，已保留之前的方案。' : '') ||
    (blocked ? '这轮未通过看图复核，保留预览。请重新生成后再选用。' : '')
  const rejected = redrawProblems.get(t)
  const showRejection =
    rejected &&
    !streaming &&
    !stepErr &&
    r === rejected.round &&
    originals(t).variants[rejected.index] === rejected.card
  const emptyStageHtml =
    !streaming && !roundItems().length
      ? `<div class="empty-stage">
  <div class="empty-stage-ico">${i(stepErr ? 'CircleAlert' : 'Sparkles', 24)}</div>
  <h3>${stepErr ? '「' + esc(t.name) + '」生成未完成' : '「' + esc(t.name) + '」尚未生成方案'}</h3>
  <p${stepErr ? ' class="problem"' : ''}>${esc(stepErr || '点击下方按钮，使用当前引擎为这一页生成三套不同布局方案。')}</p>
  <div class="empty-stage-actions">${btn('more', i('Sparkles', 16) + (stepErr ? '重新生成 3 版' : '立即生成 3 版'), 'primary')}${parent ? btn('visit:' + parent.id, i('ArrowLeft', 15) + '返回上一级', 'outline') : ''}</div>
 </div>`
      : ''
  const delegateBtn =
    s.steps.style.selected !== null
      ? btn(
          'delegate',
          i(missing.length ? 'Sparkles' : 'ListTree', 15) +
            (missing.length ? delegateLabel() : '查看全部选择'),
          'outline delegate',
        )
      : ''
  root.innerHTML =
    topbar() +
    `<section class="workspace">${discussion()}<div class="side-mask" data-act="collapse"></div><div class="stage">
 <div class="study-heading unified"><div class="titles">${tool('collapse', 'PanelLeftOpen', '展开设计对话', 'reveal-side')}${stageNav()}
 ${streaming ? '' : reviewLink(reviews, blocked)}</div>
 <div class="actions">${btn('gallery', i('GalleryHorizontalEnd', 16) + '全部 ' + total + ' 版', 'soft all')}<span class="sep"></span>${nextBtnHtml(t)}${delegateBtn}</div></div>
 ${streamBarHtml(t)}
 ${showRejection ? `<div class="redraw-problem" role="alert">${i('CircleAlert', 16)}<span>${esc(rejected.message)}</span></div>` : ''}
 ${stepErr && !streaming && roundItems().length ? `<div class="stream-bar problem" role="alert">${esc(stepErr)}<span class="grow"></span>${btn('more', '重新生成', 'soft')}</div>` : ''}
 <div class="mobile-tabs">${letters.map((l, j) => btn('switch:' + j, '方案 ' + l + (t.selected === r * 3 + j ? i('Check', 14) : ''), 'switchtab ' + ((t.mobileChoice || 0) === j ? 'on' : ''), 'aria-pressed="' + ((t.mobileChoice || 0) === j) + '"')).join('')}</div>
 ${emptyStageHtml || '<div class="study">' + cardsHtml + '</div>'}
 </div></section>`
  const path = $('.steps', root)
  const here = $('.here', path)
  if (here && path.scrollWidth > path.clientWidth) {
    const viewport = path.getBoundingClientRect()
    const item = here.getBoundingClientRect()
    if (item.right > viewport.right || item.left < viewport.left)
      path.scrollLeft += item.left - viewport.left - (viewport.width - item.width) / 2
  }
  showAttachment()
  if (notesForStep(s, t).length) $('.dialog-feed').scrollTop = $('.dialog-feed').scrollHeight
  schedulePrefetch()
}

function gallery() {
  page = 'gallery'
  if (desktop) state().lastView = page
  root.className = 'editor'
  const b = bundle(),
    ls = b.variants
  root.innerHTML =
    topbar() +
    `<section class="allview"><div class="gallery-body">
 <div class="heading-row">${tool('study', 'ArrowLeft', '返回当前页面', 'back')}<h2>全部方案</h2><span class="turn">${ls.length} 版</span><span class="grow"></span>${btn('study', '回到第 ' + (stepNow().round + 1) + ' 轮', 'outline')}</div>
 <div class="wall">${b.variants.map((c, index) => `<div class="tallcard ${selectedId(index) ? 'chosen' : ''}">${btn('enlarge:' + index, '<span class="row-title"><b>' + numbered(index) + '</b>' + esc(stepNow().id === 'style' ? caption(c) : c.title) + '</span>' + picture(c.id, c.title), 'gallery-img')}<div>${dots(c.v)}${btn('goto:' + index, '第 ' + (1 + Math.floor(index / 3)) + ' 轮' + i('ArrowUpRight', 14), 'soft')}</div></div>`).join('')}</div></div></section>`
}
function showAttachment() {
  const div = $('.file-preview')
  if (!div) return
  const s = info()
  div.innerHTML = s.img
    ? `<div class="file-pill"><img alt="参考图" src="${esc(s.img)}"><span>${esc(s.fileName || '参考图')}</span>${tool('discard', 'X', '移除参考图', '', 15)}</div>`
    : ''
  if ($('#note')) $('.send').disabled = !s.img && !s.draft.trim()
}

function locate() {
  cancelPrefetch()
  scheduleSave()
  if (page !== 'home') remember()
  clearTimeout(tipTimer)
  $('.flash').classList.remove('visible')
  activeNode = ''
  hand = false
  navOpen = false
  const [id, view] = location.hash.slice(1).split('/')
  const next = byId(id)
  if (id === 'home' || !next || next.trash) {
    home()
    return
  }
  current = next
  scheduleSave()
  if (view === 'board' && activeGraph()) {
    activeLane = state().viewport?.lane || 0
    hand = !!state().viewport?.hand
    drawBoard()
    const saved = state().editorDraft
    if (desktop && saved && nodeFor(saved.id)) inspectNode(saved.id, saved)
    else if (desktop && state().preview?.open) play()
    return
  }
  if (view === 'gallery') {
    gallery()
    return
  }
  study()
}
function route(hash) {
  hide()
  if (location.hash === '#' + hash) locate()
  else location.hash = hash
}
window.addEventListener('hashchange', () => {
  hide()
  locate()
})

let z = 0.7,
  hand = false,
  locks = new Set()
const nodeFor = (id) => board.boxes.find((b) => b.id === id)
const laneBoxes = (l) => board.boxes.filter((b) => b.lane === l.id).sort((a, b) => a.y - b.y || a.x - b.x)
function treeBoxes(l) {
  return laneBoxes(l)
}
const lanePos = (id) => board.lanes.findIndex((l) => l.id === id)
function tree() {
  return `<div class="pane-heading"><h3>${i('Layers', 18)}画板目录</h3>${tool('collapse', 'PanelLeftClose', '收起画板目录')}</div><div class="tree-sub">${board.lanes.length} 条链路<span>·</span>${board.boxes.length} 个页面</div>
 <div class="lanes">${board.lanes
   .map(
     (
       l,
       j,
     ) => `<div class="lane ${j === activeLane ? 'current' : ''}">${btn('lane:' + j, i(j === activeLane ? 'ChevronDown' : 'ChevronRight', 14) + '<span class="code">' + esc(l.code) + '</span><span>' + esc(l.title) + '</span><span class="grow"></span>' + (locks.has(l.id) ? i('Lock', 13) : ''), 'lane-link')}
 ${
   j === activeLane
     ? '<div class="tree">' +
       treeBoxes(l)
         .map((b) =>
           btn(
             'node:' + b.id,
             (b.branch
               ? i('CornerDownRight', 13) + '<small>' + esc(b.code) + '</small>'
               : i('Smartphone', 15)) + esc(b.title),
             'tree-item ' + (activeNode === b.id ? 'active ' : '') + (b.branch ? 'branch' : ''),
           ),
         )
         .join('') +
       '</div>'
     : ''
 }</div>`,
   )
   .join('')}</div>
 <div class="tree-end">${btn('version', i('History', 16) + '版本记录 <span class="grow"></span><span>V' + (state().snapshots.length + 1) + '</span>' + i('ChevronRight', 14), 'soft')}</div>`
}
const routeColor = { main: '#15876f', branch: '#537ecf', lane: '#86958f' }
function paths() {
  const edges = board.routes
    .map((r) => {
      const c = routeColor[r.kind],
        x = r.labelX,
        y = r.labelY,
        w = r.labelWidth + 6
      const mark = r.kind === 'main' ? 'endmain' : r.kind === 'branch' ? 'endbranch' : 'endlane'
      return `<g data-pair="${esc(r.edge.fromNodeId)} ${esc(r.edge.toNodeId)}" stroke="${c}" stroke-width="2.35" fill="none" stroke-linejoin="round"><path d="${r.d}" marker-end="url(#${mark})" ${r.kind === 'lane' ? 'stroke-dasharray="6 5"' : ''}/><circle cx="${r.points[0][0]}" cy="${r.points[0][1]}" r="4.3" stroke="#fff" stroke-width="1.3" fill="${c}"/><rect x="${x - w / 2}" y="${y - 13}" width="${w}" height="26" fill="#ffffff" stroke-width="1" stroke-opacity=".46" rx="7"/><text x="${x}" y="${y + 5.6}" text-anchor="middle" fill="${c}" stroke="none" font-size="15.5" font-weight="550">${esc(r.label)}</text></g>`
    })
    .join('')
  return `<svg class="paths" width="${board.width}" height="${board.height}" viewBox="0 0 ${board.width} ${board.height}" xmlns="http://www.w3.org/2000/svg"><defs>${Object.entries(
    routeColor,
  )
    .map(
      ([k, c]) =>
        `<marker id="end${k}" markerWidth="7" markerHeight="7" refY="3" refX="5" orient="auto" viewBox="0 0 7 6"><path d="M.6 .6L5 3L.6 5.4Z" fill="${c}" stroke="${c}" stroke-linejoin="round"/></marker>`,
    )
    .join('')}</defs>${edges}</svg>`
}
function laneHeading(l) {
  return `<span class="lane-id">${esc(l.code)}</span>${esc(l.title)}<small>${laneBoxes(l).length} 个页面</small><span class="grow"></span>${btn('lock:' + l.id, i(locks.has(l.id) ? 'Lock' : 'LockOpen', 21) + (locks.has(l.id) ? '已锁定' : '锁定链路'), 'soft lock')}`
}
function drawBoard() {
  board = asBoard(activeGraph())
  if (activeLane >= board.lanes.length) activeLane = 0
  locks = new Set(state().locked)
  for (const n of activeGraph().nodes) fragments['edit-' + n.id] = frameHtml(n)
  page = 'board'
  if (desktop) state().lastView = page
  root.className = 'editor board ' + (collapsed ? 'slim ' : '') + (navOpen ? 'side-active' : '')
  const pages = board.boxes
    .map(
      (b) =>
        `<button data-act="node:${esc(b.id)}" style="top:${b.y}px;left:${b.x}px" class="node" data-node="${esc(b.id)}" aria-label="查看${esc(b.title)}"><span class="page-tag"><b>${esc(b.code)}</b>${esc(b.title)}</span>${picture('edit-' + b.id, b.title)}</button>`,
    )
    .join('')
  root.innerHTML =
    topbar(true) +
    `<section class="workspace"><aside class="outline-tree">${tree()}</aside><div class="side-mask" data-act="collapse"></div><div class="boardview">
 <div class="pan" tabindex="0" aria-label="全景画板，无限画布，可拖动或滚动查看"><div class="papersize"><div class="paper" style="width:${board.width}px;height:${board.height}px">
 ${board.lanes.map((l) => `<div class="lanehead" id="${esc(l.id)}" style="top:${l.top + 17}px">${laneHeading(l)}</div>`).join('')}
 ${pages}${paths()}</div></div></div>
 ${tool('collapse', 'PanelLeftOpen', '展开画板目录', 'reveal-side')}
 <div class="zoomdock">${tool('hand', 'Hand', '拖动画布', 'hand', 17, 'aria-pressed="' + hand + '"')}<span class="sep"></span>${tool('zoomout', 'Minus', '缩小')}${btn('fit', '100%', 'pct', 'title="适应宽度"')}${tool('zoomin', 'Plus', '放大')}<span class="sep"></span>${tool('fitlane', 'Scan', '查看整条链路', '', 18)}${tool('fitall', 'Maximize', '适应全部页面', '', 17)}</div>
 </div></section>`
  installPan()
  for (const el of $$('.node iframe')) {
    el.onload = () => {
      if (!el.isConnected || !el.contentDocument) return
      const id = el.closest('.node').dataset.node
      const record = state().consistency
      const plan = !record?.stale && record?.interaction?.plan
      const body = el.contentDocument.body
      if (plan) {
        const nodes = activeGraph().nodes
        const i = nodes.findIndex((n) => n.id === id)
        bindPage(
          body,
          i,
          nodes[i].actions.map((a) => a.actionId),
          plan,
          session(plan, state().preview?.runtime),
        )()
      } else if (!state().edits[id]) fitDetails(body)
      measureActions(id, el.contentDocument)
      refreshPaths()
    }
  }
}
function activeGraph() {
  return state().graph || null
}
function asBoard(graph) {
  const { boxes, ...other } = layout(graph)
  return {
    ...other,
    boxes: boxes.map(({ x, y, n }) => ({
      x,
      y,
      id: n.id,
      title: n.title,
      code: n.code,
      lane: n.laneId,
      branch: n.placement === 'sub-row',
    })),
  }
}
function createBoard() {
  if (selectedAt(state().steps.style)) reviewChoices()
  else if (activeGraph()) route(pid() + '/board')
  else flash('先选择风格，再设计首屏')
}
let pendingBoard
function frameHtml(n) {
  return state().edits[n.id] || n.htmlFragment || fragments[n.id]
}
async function compose() {
  const s = state()
  requireFreshChoices(s)
  if (s.locked.length) return flash('请先在画板中解锁链路')
  const steps = pages(s)
  if (steps.some((t) => !selectedAt(t))) return reviewChoices()
  const selections = steps.map((step) => {
    const c = selectedAt(step)
    const id = 'frame-' + c.id
    const old = activeGraph()?.nodes.find(
      (n) =>
        n.id === id &&
        n.parentNodeId ===
          (!step.parent || step.id === 'first' ? null : 'frame-' + selectedAt(s.steps[step.parent]).id),
    )
    const actions = c.actions.map((a) => {
      const edited = old?.actions.find((prev) => prev.actionId === a.actionId)
      return edited ? { ...a, label: edited.label } : a
    })
    return {
      step,
      id,
      recipe: c.recipe,
      actions,
      htmlFragment: s.edits[id] || old?.htmlFragment || fragments[c.id],
    }
  })
  if (!selectedAt(s.steps.style) || !canSelect(s.steps.style, s.steps.style.selected))
    throw Error('请先选择已通过复核的基础风格')
  const visual = selectedAt(s.steps.style).v
  const inspect = network && $('#inspect-copy')?.checked
  const graph = assemble(
    current.title,
    selections,
    (activeGraph()?.version || 0) + 1,
    !current.live,
    projectRules(s.rules),
  )
  const draft = {
    graph,
    visual,
    state: s,
    reviewed: false,
    changes: /** @type {import('../shared/contracts').Output<'panorama-review'>['changes']} */ ([]),
    interactive: network && $('#link-actions')?.checked,
  }
  if (!network || (!current.live && !activeEngine)) return finishBoard(draft)
  const token = ++task
  progress(
    inspect ? '正在校对全景原型' : '正在构建全景原型',
    inspect
      ? '已统一页面样式，正在对照首屏和各条路径的实际截图，核对人物、数量和业务状态。'
      : '正在核对页面入口和跳转关系。',
  )
  try {
    const result = await api('studio/panorama', {
      graph,
      inspect,
      rules: s.rules,
      texts: inspect ? reviewCopy(graph, s.edits) : [],
    })
    if (token !== task || state() !== s) return
    draft.reviewed = inspect
    draft.changes = result.changes
    if (!draft.changes.length) return await finishBoard(draft)
    pendingBoard = draft
    show(
      modalTitle(
        '核对跨页内容',
        '以首屏为准，发现 ' + draft.changes.length + ' 处建议。只应用你勾选的文字，原始方案会保留。',
      ) +
        '<div class="corrections">' +
        draft.changes
          .map((item, k) => {
            const page = graph.nodes[Number(item.page.slice(1)) - 1]
            const reason = item.reason.replace(/\bP(\d+)\b/g, (old, j) => graph.nodes[+j - 1]?.title || old)
            return `<label><input type="checkbox" checked value="${k}"><span><b>${esc(page.title)}</b><small>${esc(reason)}</small>
        <del>${esc(item.before)}</del><ins>${esc(item.after)}</ins></span></label>`
          })
          .join('') +
        '</div><div class="end">' +
        btn('delegate', '返回选择', 'soft') +
        btn('approve-board', i('Check', 16) + '确认生成', 'primary') +
        '</div>',
      'decision-modal',
    )
  } catch (err) {
    if (token !== task || s !== state()) return
    reviewChoices('未生成新版本。' + err.message + (inspect ? ' 可重试或取消勾选看图校对。' : ''))
  }
}
async function finishBoard(draft, changes = []) {
  const s = state()
  if (!draft || s !== draft.state || s.locked.length) return
  const graph = withChanges(draft.graph, changes)
  const acceptance = ++task
  progress('正在检查全景样式', '逐页检查字体、语义色、主按钮和分组层次。')
  try {
    await inspectTheme(graph, draft.visual)
  } catch (error) {
    if (acceptance === task && state() === s) reviewChoices('已保留旧画板。' + error.message)
    return
  }
  if (acceptance !== task || state() !== s || s.locked.length) return
  let interaction
  if (draft.interactive) {
    const token = ++task
    progress(
      '正在联动原型并实测',
      '正在建立各页面共享的数据，并用浏览器点击验证。若页面结果不符，将根据实测反馈重新生成联动规则。',
    )
    try {
      interaction = await api('studio/interactions', {
        graph,
        primary: draft.visual.primary,
        rules: s.rules,
        brief: current.desc,
        inspect: draft.reviewed,
      })
    } catch (err) {
      if (token === task && state() === s) reviewChoices('未替换已有版本。联动验收未通过。' + err.message)
      return
    }
    if (token !== task || state() !== s || s.locked.length) return
  }
  if (activeGraph()) snapshot('生成新画板')
  s.graph = graph
  s.designChanged = false
  s.consistency = { visual: draft.visual, reviewed: draft.reviewed, changes: changes.length, interaction }
  s.locked = []
  delete s.viewport
  delete s.preview
  activeLane = 0
  pendingBoard = null
  route(pid() + '/board')
  markEdited()
}

function snapshot(reason) {
  const s = state()
  s.snapshots.unshift({
    reason,
    consistency: s.consistency,
    preview: s.preview,
    viewport: s.viewport && { ...s.viewport },
    edits: { ...s.edits },
    graph: structuredClone(activeGraph()),
    locked: [...s.locked],
  })
  s.snapshots.length = Math.min(25, s.snapshots.length)
}
function restore(index) {
  const s = state(),
    prev = s.snapshots[index]
  if (!prev) return
  if (s.locked.length) return flash('请先解锁链路再还原')
  snapshot('还原前的画板')
  Object.assign(s, {
    edits: { ...prev.edits },
    graph: structuredClone(prev.graph),
    locked: [...prev.locked],
    consistency: prev.consistency,
    preview: prev.preview,
    viewport: prev.viewport,
  })
  hide()
  activeNode = ''
  activeLane = 0
  drawBoard()
  markEdited()
  flash('已还原，原画板也已保留')
}
function versions() {
  const s = state()
  show(
    modalTitle('版本记录', '当前预览会在修改前保留最近 25 份画板快照。') +
      '<div class="select-list"><div class="option on">' +
      i('History') +
      '<span><b>当前画板</b><small>' +
      board.lanes.length +
      ' 条链路 · ' +
      board.boxes.length +
      ' 个页面</small></span>' +
      i('Check') +
      '</div>' +
      s.snapshots
        .map((p, j) =>
          btn(
            'restore-edit:' + j,
            i('RotateCcw', 17) +
              '<span><b>' +
              esc(p.reason) +
              '</b><small>第 ' +
              (s.snapshots.length - j) +
              ' 次变更前 · ' +
              p.graph.nodes.length +
              ' 页</small></span>还原',
            'option',
          ),
        )
        .join('') +
      '</div>',
  )
}
function installPan() {
  const pan = $('.pan'),
    paper = $('.paper')
  camera = select(pan)
  panBehavior = d3Zoom()
    .scaleExtent([0.045, 3.8])
    .clickDistance(4)
    .filter(
      (e) =>
        e.type === 'wheel' ||
        e.type.startsWith('touch') ||
        e.button === 1 ||
        (e.button === 0 && (!e.target.closest('button') || hand)),
    )
    .on('zoom', ({ transform }) => {
      z = transform.k
      if (desktop) {
        state().viewport = { x: transform.x, y: transform.y, k: z, lane: activeLane, hand }
        scheduleSave()
      }
      paper.style.transform = 'translate(' + transform.x + 'px,' + transform.y + 'px) scale(' + z + ')'
      pan.style.backgroundPosition = transform.x + 'px ' + transform.y + 'px'
      pan.style.backgroundSize = 18 * Math.max(0.45, z) + 'px ' + 18 * Math.max(0.45, z) + 'px'
      $('.pct').textContent = Math.round(z * 100) + '%'
    })
  camera.call(panBehavior).on('dblclick.zoom', null)
  // Trackpads: two-finger scroll pans, pinch zooms. Mouse wheels zoom at the cursor.
  pan.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey && (e.deltaX || Math.abs(e.deltaY) < 45 || e.shiftKey)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        camera.call(
          panBehavior.translateBy,
          -(e.shiftKey ? e.deltaY : e.deltaX) / z,
          e.shiftKey ? 0 : -e.deltaY / z,
        )
      }
    },
    { passive: false, capture: true },
  )
  pan.classList.toggle('hand', hand)
  const view = state().viewport
  if (desktop && view && [view.x, view.y, view.k].every(Number.isFinite) && view.k > 0)
    camera.call(panBehavior.transform, zoomIdentity.translate(view.x, view.y).scale(view.k))
  else zoom('width')
}
function zoom(target) {
  const el = $('.pan')
  if (!el || !camera) return
  if (typeof target === 'number') {
    camera.call(panBehavior.scaleTo, Math.max(0.05, target))
    return
  }
  const l = board.lanes[activeLane] || board.lanes[0]
  const w = el.clientWidth,
    h = el.clientHeight
  const full = target === 'all'
  const fit = Math.min((w - 20) / board.width, 1.15)
  const k = Math.max(
    0.045,
    full
      ? Math.min(fit, (h - 70) / (board.height - 80))
      : target === 'lane'
        ? Math.min(fit, (h - 66) / l.height)
        : Math.max(0.39, fit),
  )
  const top = full ? board.lanes[0].top : l.top
  const x = target === 'width' ? Math.max(0, (w - board.width * k) / 2) : (w - board.width * k) / 2
  camera.call(panBehavior.transform, zoomIdentity.translate(x, 8 - top * k).scale(k))
}
function focusLane(j) {
  activeLane = j
  $('.outline-tree').innerHTML = tree()
  zoom('lane')
}
function measureActions(id, doc) {
  const n = activeGraph().nodes.find((n) => n.id === id)
  const actions = Array.from(doc.querySelectorAll('[data-action]'))
  for (const a of n.actions) {
    const el =
      actions.find((b) => b.dataset.action === a.actionId) ||
      actions.find((b) => b.textContent.includes(a.label))
    if (el) {
      const r = el.getBoundingClientRect()
      a.anchorYRatio = Math.max(0.02, Math.min(0.98, (r.y + r.height / 2) / 706))
    }
  }
}
function refreshPaths() {
  board = asBoard(activeGraph())
  for (const n of board.boxes) {
    const el = $$('.node').find((el) => el.dataset.node === n.id)
    if (el) {
      el.style.left = n.x + 'px'
      el.style.top = n.y + 'px'
    }
  }
  $('.paths').outerHTML = paths()
}
function checkGraph() {
  const graph = activeGraph(),
    ids = new Set(graph.nodes.map((n) => n.id))
  const issues = lint(
    {
      ...graph,
      nodes: graph.nodes.map((n) => ({ ...n, htmlFragment: frameHtml(n) })),
    },
    projectRules(state().rules),
  )
  const reachable = new Set([graph.nodes[0].id])
  for (const _ of graph.nodes)
    for (const e of graph.edges) if (reachable.has(e.fromNodeId)) reachable.add(e.toNodeId)
  const incoming = graph.nodes.map((n) => graph.edges.filter((e) => e.toNodeId === n.id).length)
  const record = state().consistency
  const docs = $$('.node iframe').map((e) => e.contentDocument)
  const visualChecks = []
  if (record) {
    if (record.interaction) {
      const { plan, verified } = record.interaction
      visualChecks.push([
        !record.stale,
        '联动动作 ' +
          plan.events.length +
          ' 个' +
          (record.stale ? ' · 编辑后请重新生成以复测' : ' · 浏览器实测 ' + verified.length + ' 条路径'),
      ])
      if (!record.stale) for (const test of verified) visualChecks.push([true, test])
    }
    const base = record.visual
    if (docs.length === graph.nodes.length && docs.every((doc) => doc?.body?.firstElementChild)) {
      const issuesByPage = themeIssues(docs.map((doc) => measureTheme(doc, base)))
      for (const [idx, issues] of issuesByPage.entries()) {
        visualChecks.push([
          !issues.length,
          graph.nodes[idx].title +
            ' · ' +
            (issues.length ? issues.join('、') + '需调整' : '字体、用色、主按钮与分组检查通过'),
        ])
      }
    } else visualChecks.push([false, '页面仍在载入，请稍后重试'])
  }
  const result = [
    [
      graph.edges.every((e) => ids.has(e.toNodeId) && ids.has(e.fromNodeId)),
      graph.edges.length + ' 条连线的起点和终点',
    ],
    [incoming.every((n) => n <= 1), '下级页面入口唯一'],
    [incoming.filter((n) => !n).length === 1 && reachable.size === ids.size, '从主入口到达所有页面'],
    ...visualChecks,
    ...issues.map((it) => [false, graph.nodes.find((n) => n.id === it.nodeId).title + ' · ' + it.message]),
  ]
  sheet(
    '画板检查',
    '<p class="text">' +
      esc(current.title) +
      ' · ' +
      ids.size +
      ' 个页面</p><div class="checks">' +
      result
        .map(
          ([ok, msg]) =>
            '<div>' +
            i(ok ? 'CircleCheck' : 'CircleAlert', 17) +
            esc(msg) +
            (ok ? ' · 通过' : ' · 待检查') +
            '</div>',
        )
        .join('') +
      '</div>' +
      (record
        ? '<p class="muted">' +
          (record.reviewed
            ? '生成时已完成看图校对，采纳 ' + record.changes + ' 处修改。'
            : '生成时未使用 AI 看图校对。') +
          '</p>' +
          (record.interaction && network
            ? '<details class="fix-flow"><summary>反馈联动问题</summary><label>哪些操作后，哪个页面应该怎样变化？<textarea id="flow-issue" maxlength="1200" rows="3"></textarea></label>' +
              '<small>将页面、已有联动和反馈交给当前引擎。' +
              (record.interaction.inspected ? '会核对操作前后的截图。' : '') +
              '实测通过后保留上一版快照。</small><div class="end">' +
              btn('repair-flow', '修复并复测', 'primary') +
              '</div></details>'
            : '')
        : ''),
  )
}
async function repairFlow() {
  const s = state()
  const record = s.consistency
  const issue = $('#flow-issue')?.value.trim()
  if (!issue) return flash('请描述实际操作和期望的变化')
  if (s.locked.length) return flash('请先解锁链路，再修复联动')
  if (!record?.interaction) return
  const graph = activeGraph()
  const token = ++task
  progress('正在修复联动', '正在按反馈更新联动，并在浏览器中重新走查。页面设计保持不变。')
  const currentRequest = () => token === task && state() === s && record === s.consistency && !s.locked.length
  try {
    const interaction = await api('studio/interactions', {
      graph: { ...graph, nodes: graph.nodes.map((n) => ({ ...n, htmlFragment: frameHtml(n) })) },
      primary: record.visual.primary,
      rules: s.rules,
      brief: current.desc,
      inspect: record.interaction.inspected,
      revision: { plan: record.interaction.plan, issue },
    })
    if (!currentRequest()) return
    snapshot('修复联动前')
    s.consistency = { ...record, interaction, stale: false }
    delete s.preview
    // Reload the clean documents so a previous binding cannot leave a
    // removed label, hidden control or selection on the live canvas.
    for (const el of $$('.node iframe')) {
      const n = graph.nodes.find((n) => n.id === el.closest('.node').dataset.node)
      if (n) el.srcdoc = frameDoc(frameHtml(n))
    }
    checkGraph()
    markEdited()
    flash('联动已修复并复测，可打开交互预览')
  } catch (err) {
    if (!currentRequest()) return
    checkGraph()
    $('#flow-issue').closest('details').open = true
    $('#flow-issue').value = issue
    flash('保留上一版。' + err.message)
  }
}
function previewNodes(includeDoc) {
  const record = state().consistency
  return activeGraph().nodes.map((n, index) => ({
    behavior: index === 0 && !record?.stale ? record?.interaction?.plan : undefined,
    id: n.id,
    title: n.title,
    parentNodeId: n.parentNodeId,
    actions: n.actions,
    doc: includeDoc ? frameDoc(frameHtml(n)) : undefined,
  }))
}
function play() {
  const project = state(),
    id = pid()
  const options = desktop
    ? {
        saved: project.preview,
        onChange(progress) {
          project.preview = progress
          scheduleSave(id)
          if (!progress.open && state() === project && page === 'board') drawBoard()
        },
      }
    : undefined
  window.playPanorama(previewNodes(true), 0, options)
}
function exportBoard() {
  const doc = document.implementation.createHTMLDocument(current.title)
  doc.documentElement.lang = 'zh-CN'
  doc.head.insertAdjacentHTML(
    'afterbegin',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
  )
  const css = doc.createElement('style')
  css.textContent =
    (document.querySelector('style')?.textContent || '') +
    'body{overflow:auto;background:#f5f7f6}.lock{display:none}.paper{margin:0 auto}.node:hover:after{content:"交互预览"}'
  doc.head.append(css)
  const paper = $('.paper').cloneNode(true)
  paper.style.transform = 'none'
  const start = doc.createElement('button')
  start.className = 'start-tour primary'
  start.textContent = '交互预览'
  const store = doc.createElement('script')
  store.id = 'play-data'
  store.type = 'application/json'
  store.textContent = JSON.stringify(previewNodes(false)).replaceAll('<', '\\u003c')
  const surface = doc.createElement('main')
  surface.style.cssText = 'max-width:100%;height:100dvh;overflow:auto'
  surface.append(paper)
  doc.body.append(surface, start, store, $('#prototype-player').cloneNode(true))
  const url = URL.createObjectURL(
    new Blob(['<!doctype html>' + doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = current.title + '-全景图.html'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function inspectNode(id, draft) {
  const b = nodeFor(id)
  if (!b) return
  activeNode = id
  activeLane = lanePos(b.lane)
  $('.outline-tree').innerHTML = tree()
  const el = $('.pan'),
    k = Math.min(1.05, (el.clientHeight - 85) / 706, (el.clientWidth - 65) / 375)
  if (!draft)
    camera.call(
      panBehavior.transform,
      zoomIdentity
        .translate(el.clientWidth / 2 - (b.x + 187.5) * k, el.clientHeight / 2 - (b.y + 353) * k)
        .scale(k),
    )
  $$('.node').forEach((el) => el.classList.toggle('active', el.dataset.node === id))
  const links = board.routes
    .filter((r) => [r.edge.fromNodeId, r.edge.toNodeId].includes(id))
    .map((r) => {
      const out = r.edge.fromNodeId === id,
        other = nodeFor(out ? r.edge.toNodeId : r.edge.fromNodeId)
      return btn(
        'node:' + other.id,
        i(out ? 'ArrowRight' : 'ArrowLeft', 15) +
          esc(other.title) +
          '<span class="grow"></span><small>' +
          esc(r.edge.label) +
          '</small>',
        'connection',
      )
    })
    .join('')
  const locked = locks.has(b.lane)
  const content = frameHtml(activeGraph().nodes.find((n) => n.id === id))
  const record = state().consistency
  const plan = !record?.stale && record?.interaction?.plan
  const compare = plan
    ? '<div class="editor-mode" role="group" aria-label="页面状态"><button type="button" aria-pressed="false">当前画板 · 只读</button><button type="button" aria-pressed="true">' +
      (locked ? '原始模板' : '编辑模板') +
      '</button></div>'
    : ''
  show(
    `<div class="edit-top"><div><small>${esc(b.code)}</small><b>${esc(b.title)}</b></div><span class="grow"></span>${tool('edit-undo', 'Undo2', '撤销修改', '', 17, 'disabled')}${tool('edit-redo', 'Redo2', '重做修改', '', 17, 'disabled')}<span class="sep"></span>${locked ? btn('hide', i('Lock', 15) + '已锁定', 'outline') : btn('save-edit', i('Check', 16) + '保存修改', 'primary')}${tool('hide', 'X', '关闭编辑器')}</div>
 <div class="edit-body"><aside class="layers"><h3>${i('Layers', 17)}${plan ? '模板组件' : '页面组件'} <small id="layer-count"></small></h3><div id="layers"></div></aside>
 <div class="edit-stage">${compare}<div class="edit-phone">${frame(content, b.title)}<div class="editor-hit" tabindex="0" aria-label="点击组件后拖动，或用方向键移动"><div class="selection"></div></div></div><small>${locked ? '此链路已锁定，仅供查看' : '拖动组件移动位置，方向键微调，按住 Shift 每次移动 10 px'}</small></div>
 <aside class="properties"><h3>${i('SlidersHorizontal', 16)}组件属性</h3><div id="props"></div>${links ? '<div class="connections"><h3>关联页面</h3>' + links + '</div>' : ''}</aside>
 </div>`,
    'page-editor',
  )
  const iframe = $('.edit-phone iframe'),
    surface = $('.editor-hit')
  iframe.onload = () => {
    mountInspector(b, iframe.contentDocument, surface, locked, draft)
    if (!plan || !surface.isConnected) return
    const buttons = $$('.editor-mode button', modal)
    const hint = $('.edit-stage > small', modal)
    const editHint = hint.textContent
    const stage = $('.edit-stage', modal)
    const props = $('#props', modal)
    const save = $('[data-act="save-edit"]', modal)
    const preview = document.createElement('iframe')
    preview.className = 'screen-doc editor-preview'
    preview.title = b.title + ' · 当前画板'
    preview.setAttribute('sandbox', 'allow-same-origin')
    preview.tabIndex = -1
    preview.hidden = true
    let ready = false,
      viewing = !draft
    function switchMode(usePreview) {
      viewing = usePreview
      buttons.forEach((button, j) => button.setAttribute('aria-pressed', String(usePreview === (j === 0))))
      stage.classList.toggle('viewing', usePreview)
      hint.textContent = usePreview ? '显示已保存的演示状态。选择组件即可查看模板。' : editHint
      for (const control of $$('[data-act="edit-undo"],[data-act="edit-redo"]', modal))
        control.inert = usePreview
      props.inert = usePreview
      if (save) save.disabled = usePreview
      preview.hidden = !usePreview || !ready
    }
    preview.onload = () => {
      if (!preview.isConnected || !preview.contentDocument?.body.firstElementChild) return
      const nodes = activeGraph().nodes
      const pageIndex = nodes.findIndex((n) => n.id === b.id)
      if (pageIndex < 0) return
      bindPage(
        preview.contentDocument.body,
        pageIndex,
        nodes[pageIndex].actions.map((a) => a.actionId),
        plan,
        session(plan, state().preview?.runtime),
      )()
      ready = true
      switchMode(viewing)
    }
    preview.srcdoc = frameDoc(content)
    iframe.after(preview)
    buttons.forEach((button, j) => (button.onclick = () => switchMode(j === 0)))
    $('#layers').addEventListener('click', () => switchMode(false))
    switchMode(!draft)
  }
}
function mountInspector(b, doc, surface, locked, draft) {
  if (!surface.isConnected || !doc?.body?.firstElementChild) return
  const actionNames = () =>
    new Map(
      Array.from(doc.querySelectorAll('[data-action]'), (el) => [el.dataset.action, el.textContent.trim()]),
    )
  const originalNames = actionNames()
  // The editor never adds or removes elements. Slot positions stay stable for
  // layout/paint edits. A manual change to live text needs a fresh binding.
  const pageIndex = activeGraph().nodes.findIndex((n) => n.id === b.id)
  const { texts } = slots(doc.body, 'p' + (pageIndex + 1))
  const dynamicText = new Map()
  for (const binding of state().consistency?.interaction?.plan?.bindings || []) {
    const text = texts.get(binding.target)
    if (text && ['text', 'fraction'].includes(binding.property)) dynamicText.set(text, text.data)
  }
  const direct = (e) => Array.from(e.childNodes).filter((k) => k.nodeType === 3 && k.nodeValue.trim())
  const editable = (el) =>
    el instanceof doc.defaultView.HTMLElement && !['BR', 'HR', 'SCRIPT', 'STYLE'].includes(el.tagName)
  const items = Array.from(doc.body.querySelectorAll('*')).filter((el) => {
    if (!editable(el)) return false
    const r = el.getBoundingClientRect()
    return r.width >= 5 && r.height >= 5 && r.y < 706 && r.bottom > 0 && r.x < 375 && r.right > 0
  })
  if (!items.length) return
  const types = items.map((e) =>
    e.hasAttribute('data-action') || e.tagName === 'BUTTON'
      ? ['SquareMousePointer', '按钮']
      : direct(e).length
        ? ['Type', '文本']
        : e.textContent.trim()
          ? ['Box', '容器']
          : ['Shapes', '图形'],
  )
  function name(el, n) {
    const label = (direct(el)[0]?.nodeValue || el.textContent).trim()
    if (types[n][1] !== '容器') return (label || types[n][1] + ' ' + (n + 1)).slice(0, 22)
    const r = el.getBoundingClientRect()
    const count = el.querySelectorAll('[data-action]').length
    if (el.parentElement === doc.body) return '页面 · ' + b.title
    if (r.y < 40 && r.width > 265 && r.height < 118) return count ? '顶部导航' : '页眉'
    if (r.bottom > 660 && r.width > 260 && r.height < 115) return '底部操作区'
    if (count >= 3 && r.height < 80) return '选项栏 · ' + count + ' 项'
    if (r.height > 505 && r.width > 290) return '主内容区 · ' + el.children.length + ' 组'
    const first = label.split(/[\s\n]/)[0].slice(0, 7)
    return (count ? '操作区' : r.width > 250 ? '内容区' : '组合') + ' ' + (n + 1) + ' · ' + first
  }
  const tip = (el) => el.getBoundingClientRect()
  const factor = () => surface.getBoundingClientRect().width / 375
  let idx = Math.max(
      0,
      items.findIndex(
        (el) => el.hasAttribute('data-action') && el.getBoundingClientRect().width > 90 && direct(el).length,
      ),
    ),
    current = items[idx],
    undo = [],
    redo = [],
    origin,
    dx,
    dy
  const css = () => doc.defaultView.getComputedStyle(current)
  const offset = () => current.style.translate.split(' ').map((n) => parseFloat(n) || 0)
  const snapshotLayer = () => ({
    idx,
    style: current.style.cssText,
    text: direct(current).map((e) => e.nodeValue),
  })
  const control = (name, disabled) => ($('[data-act="' + name + '"]', modal).disabled = disabled)
  function stack() {
    control('edit-undo', !undo.length)
    control('edit-redo', !redo.length)
  }
  function push() {
    if (locked) return
    undo.push(snapshotLayer())
    redo = []
    stack()
  }
  function rollback(source, dest) {
    const before = source.pop()
    if (!before) return
    idx = before.idx
    current = items[idx]
    dest.push(snapshotLayer())
    current.style.cssText = before.style
    direct(current).forEach((el, j) => (el.nodeValue = before.text[j]))
    selectLayer(idx)
    stack()
    // The last undo/redo disables its button before the document click
    // listener runs. Keyboard shortcuts don't dispatch a click at all.
    scheduleSave()
  }
  function paint() {
    const r = tip(current)
    $('.selection', surface).style.cssText =
      `left:${(r.x / 375) * 100}%;top:${(r.y / 706) * 100}%;width:${(r.width / 375) * 100}%;height:${(r.height / 706) * 100}%`
    for (const [k, v] of [
      ['x', r.x],
      ['y', r.y],
    ])
      if ($('#' + k) && document.activeElement !== $('#' + k)) $('#' + k).value = Math.round(v)
  }
  function move(x, y) {
    if (locked) return
    const r = tip(current),
      [left = 0, top = 0] = offset()
    const bound = (v, a, b) => Math.max(Math.min(0, a), Math.min(Math.max(0, b), v))
    current.style.translate = `${Math.round(left + bound(x, -r.left, 375 - r.right))}px ${Math.round(top + bound(y, -r.top, 706 - r.bottom))}px`
    paint()
    scheduleSave()
  }
  const hex = (str) =>
    '#' +
    (str.match(/\d+/g) || [0, 0, 0])
      .slice(0, 3)
      .map((n) => (+n).toString(16).padStart(2, '0'))
      .join('')
  function selectLayer(index, scroll = true) {
    idx = index
    current = items[idx]
    $('#layer-count').textContent = items.length
    $('#layers').innerHTML = items
      .map((e, j) => {
        const level = Math.min(4, Math.max(0, depth(e) - 3))
        return btn(
          'layer:' + j,
          i(types[j][0], 14) + '<span>' + esc(name(e, j)) + '</span>',
          'layer ' + (idx === j ? 'on' : ''),
          'style="padding-left:' +
            (10 + level * 11) +
            'px" title="' +
            esc(types[j][1] + ' · ' + name(e, j)) +
            '"',
        )
      })
      .join('')
    if (scroll) {
      const left = $('.layers')
      const y = $('.layer.on').getBoundingClientRect().top - left.getBoundingClientRect().top
      if (y < 0 || y + 34 > left.clientHeight) left.scrollTop += y - left.clientHeight / 2
    }
    const st = css(),
      text = direct(current)
    const number = (id, label, v, min = 0, max = 706) =>
      `<label>${label}<input type="number" id="${id}" aria-label="${label}" min="${min}" max="${max}" value="${Math.round(v)}"></label>`
    const color = (id, label, c) => {
      const blank =
        id === 'backgroundColor' && st.backgroundImage !== 'none'
          ? '渐变或图片'
          : c === 'rgba(0, 0, 0, 0)'
            ? '透明'
            : c.startsWith('rgba(')
              ? '半透明'
              : ''
      const value = hex(c).toUpperCase()
      return `<div class="cprop"><input type="color" id="${id}" value="${value}"><label for="${id}">${label}</label><input type="text" data-paint="${id}" aria-label="${label}色值" title="输入六位十六进制色值，替换为纯色" placeholder="${blank}" spellcheck="false" value="${blank ? '' : value}"></div>`
    }
    $('#props').innerHTML =
      `<div class="type-title">${i(types[idx][0], 16)}${types[idx][1]}<span class="grow"></span>${items.includes(current.parentElement) ? btn('layer:' + items.indexOf(current.parentElement), '选父级', 'soft') : ''}</div><fieldset ${locked ? 'disabled' : ''}>
    ${text.map((n, j) => '<label class="text-field">文字内容<textarea data-text="' + j + '" aria-label="文字内容" maxlength="160">' + esc(n.nodeValue.trim()) + '</textarea></label>').join('')}
    <h4>位置</h4><div class="pair">${number('x', 'X', 0)}${number('y', 'Y', 0)}</div>
    <h4>外观</h4><div class="pair">${number('fontSize', '字号', parseFloat(st.fontSize) || 14, 0, 400)}${number('borderRadius', '圆角', parseFloat(st.borderRadius) || 0, 0, 9999)}</div>
    ${color('color', '文字', st.color)}${color('backgroundColor', '填充', st.backgroundColor)}
   </fieldset>`
    const texts = direct(current)
    for (const el of $$('#props input,#props textarea')) {
      let started = false
      el.onblur = () => (started = false)
      el.oninput = () => {
        if (locked) return
        const paintId = el.dataset.paint || (el.type === 'color' && el.id)
        if (paintId) {
          el.setCustomValidity(solidHex(el.value) ? '' : '请输入六位十六进制色值，例如 #2277BA')
          if (!el.validity.valid) return
        }
        if (!started) {
          push()
          started = true
        }
        if (el.dataset.text !== undefined) {
          if (!el.value.trim() || /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(el.value)) {
            el.setCustomValidity('请输入非空文字，不含表情符号')
            return
          }
          el.setCustomValidity('')
          texts[+el.dataset.text].nodeValue = el.value
          $('.layer.on span').textContent = name(current, idx)
        } else if (el.id === 'x' || el.id === 'y') {
          if (el.value !== '')
            move(
              el.id === 'x' ? +el.value - tip(current).x : 0,
              el.id === 'y' ? +el.value - tip(current).y : 0,
            )
        } else if (paintId) {
          const value = solidHex(el.value)
          if (!value) return
          paintLayer(current.style, paintId, value)
          const field = $('#props [data-paint="' + paintId + '"]')
          field.setCustomValidity('')
          if (el !== field) field.value = value
          else $('#' + paintId).value = value
        } else if (el.value !== '')
          current.style[el.id] = Math.max(+el.min, Math.min(+el.max, +el.value)) + 'px'
        paint()
      }
    }
    paint()
  }
  function depth(e) {
    return e.parentElement ? 1 + depth(e.parentElement) : 0
  }
  function down(e) {
    const b = surface.getBoundingClientRect()
    const el = doc.elementFromPoint((e.clientX - b.left) / factor(), (e.clientY - b.top) / factor())
    const found = items.indexOf(el?.closest('button[data-action]') || el?.closest('i[data-icon]') || el)
    if (found >= 0 && found !== idx) selectLayer(found)
    surface.focus()
  }
  surface.onpointerdown = down
  surface.onkeydown = (e) => {
    const step = e.shiftKey ? 10 : 1
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[
      e.key
    ]
    if (!delta || locked) return
    e.preventDefault()
    push()
    move(...delta)
  }
  const dragger = interact(surface)
  if (!locked)
    dragger.draggable({
      inertia: false,
      listeners: {
        start() {
          push()
          origin = tip(current)
          dx = dy = 0
        },
        move(event) {
          dx += event.dx / factor()
          dy += event.dy / factor()
          move(origin.x + dx - tip(current).x, origin.y + dy - tip(current).y)
        },
      },
    })
  function editorKeys(e) {
    if (surface.closest('.edit-stage.viewing')) return
    if (e.isComposing || e.target.matches('input,textarea')) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) rollback(redo, undo)
      else rollback(undo, redo)
    }
  }
  modal.addEventListener('keydown', editorKeys)
  function editAction(e) {
    const action = e.target.closest('button')?.dataset.act || ''
    if (action.startsWith('layer:')) selectLayer(+action.split(':')[1], false)
    if (action === 'edit-undo') rollback(undo, redo)
    if (action === 'edit-redo') rollback(redo, undo)
    if (action === 'save-edit' && !locked) {
      if ($('#props :invalid')) {
        flash($('#props [data-paint]:invalid')?.validationMessage || '请输入有效文字或数值')
        return
      }
      snapshot('修改「' + b.title + '」')
      const s = state(),
        id = b.id
      if (!s.graph) s.graph = structuredClone(activeGraph())
      const n = s.graph.nodes.find((n) => n.id === id)
      for (const [key, label] of actionNames()) {
        if (!label || originalNames.get(key) === label) continue
        const a = n.actions.find((a) => a.actionId === key)
        if (a) a.label = label
        for (const edge of s.graph.edges)
          if (edge.fromNodeId === id && edge.fromActionId === key) edge.label = label
      }
      s.graph.version++
      measureActions(id, doc)
      // Keep the entire document inert, including generated icon paths.
      s.edits[id] = doc.body.innerHTML
      markEdited()
      if ([...dynamicText].some(([text, original]) => text.data !== original))
        s.consistency = { ...s.consistency, stale: true }
      const node = $$('.node').find((n) => n.dataset.node === id)
      node.querySelector('iframe').srcdoc = frameDoc(s.edits[id])
      $('.outline-tree').innerHTML = tree()
      refreshPaths()
      hide()
      clearFocus()
      flash(s.consistency?.stale ? '已更改联动文字，请在检查中修复联动' : '已保存修改，可在版本记录中还原')
    }
  }
  modal.addEventListener('click', editAction)
  const project = state()
  function layerState(el, idx) {
    return { idx, style: el.style.cssText, text: direct(el).map((t) => t.nodeValue) }
  }
  const baseline = desktop ? items.map((el, j) => JSON.stringify(layerState(el, j))) : []
  if (desktop && draft && !locked && items[draft.idx]) {
    for (const layer of draft.layers) {
      const el = items[layer.idx]
      if (!el) continue
      el.style.cssText = layer.style
      direct(el).forEach((t, j) => {
        if (typeof layer.text[j] === 'string') t.nodeValue = layer.text[j]
      })
    }
    idx = draft.idx
    undo = draft.undo
    redo = draft.redo
    stack()
  }
  if (desktop)
    captureEditor = () => {
      project.editorDraft = {
        id: b.id,
        idx,
        undo,
        redo,
        layers: items.map(layerState).filter((layer, j) => JSON.stringify(layer) !== baseline[j]),
      }
    }
  disposeEditor = () => {
    captureEditor = null
    delete project.editorDraft
    scheduleSave()
    dragger.unset()
    modal.removeEventListener('keydown', editorKeys)
    modal.removeEventListener('click', editAction)
  }
  selectLayer(idx)
}

const recentErrors = {}
/** @type {{id:string;started:number}|null} */
let verifying = null
const names = {
  'agy-cli': 'agy CLI',
  'codex-cli': 'Codex',
  'claude-cli': 'Claude Code',
  'opencode-cli': 'OpenCode',
  'kimi-cli': 'Kimi Code',
  'pi-cli': 'Pi CLI',
  compatible: '自定义 API',
}
const engineIcons = {
  'agy-cli': 'Sparkles',
  'codex-cli': 'CodeXml',
  'claude-cli': 'Orbit',
  'opencode-cli': 'SquareTerminal',
  'kimi-cli': 'Shapes',
  'pi-cli': 'Command',
}
function designStatus(design) {
  if (!design) return ''
  const rules = [design, design.supplement].filter(Boolean)
  return `<div class="design-skill" title="${rules.map((r) => esc(r.name) + ' · ' + esc(r.hash.slice(0, 8))).join('&#10;')}">
      ${i('PenTool', 17)}<span><b>原型设计规范</b><small>${rules.map((r) => esc(r.name)).join(' + ')}</small></span>
      <span class="connected">${i('CircleCheck', 15)}已加载</span></div>`
}
function requireEngineFor(label, runFn) {
  if (!network || activeEngine) return true
  const owner = current,
    location = page,
    step = stepNow()
  pendingAfterConnect = {
    label,
    run: async () => {
      if (owner === current && page === location && stepNow() === step) await runFn()
    },
  }
  if (modal.open && !modal.classList.contains('engine-pane')) hide()
  scan(true)
  return false
}
function updateEngine(id, session = connectionId) {
  const changed = connectionId && (!id || connectionId !== session)
  if (changed) retireConnection()
  connectionId = id ? session : undefined
  activeEngine = id || null
  prefs.engine = verifying ? names[verifying.id] + ' 验证中' : names[id] || '连接'
  if (changed && page === 'study') study()
  document.body.classList.toggle('has-engine', !!id)
  $$('.connect span').forEach((el) => (el.textContent = prefs.engine))
}
function engineView(tab = 'agents', loading = false, error = '') {
  const current = engines?.settings.defaultAdapter
  const rules = designStatus(!loading && engines?.design)
  const count = Object.keys(engineIcons).filter((id) => engines?.engines[id]?.available).length
  const hint =
    !loading && count > 1 && !current && !verifying
      ? '检测到 ' + count + ' 个本地 Agent，请选择一个验证并连接'
      : '这台电脑'
  const items = Object.entries(names)
    .filter(([id]) => id !== 'compatible')
    .map(([id, name]) => {
      const d = engines?.engines[id],
        active = d?.authenticated && id === current
      return `<div class="adapter"><div class="agent-mark n-${id}">${i(engineIcons[id], 18)}</div>
       <span><b>${name}</b><small>${loading ? '检查中…' : !network ? '离线文件' : d?.authenticated ? '已验证' : d?.available ? esc(recentErrors[id] || '已安装，待验证') : esc(d?.detail || '未扫描')}</small></span><span class="grow"></span>
       ${active ? btn('disconnect', '断开连接', 'outline') : btn('connect:' + id, loading ? '扫描中' : d?.available ? (recentErrors[id] ? '重试连接' : '验证并连接') : '未检测到', 'outline', !d?.available || loading ? 'disabled' : '')}</div>`
    })
    .join('')
  const body =
    tab === 'agents'
      ? `<div class="scan-info">${i('Monitor', 16)}${hint}<span class="grow"></span>${btn('scan', i('RefreshCw', 15) + (loading ? '扫描中' : '重新扫描'), 'soft', loading ? 'disabled' : '')}</div>
  <div class="adapters">${items}</div><p class="muted">连接时发送一次简短测试。设计时会向所选服务发送本项目的需求、页面和渲染截图，需支持读图，可能消耗额度。</p>`
      : `<form id="provider" autocomplete="off"><p class="muted">请使用可读图的 OpenAI Chat Completions 服务。设计时会发送本项目的需求、页面和渲染截图。密钥仅存本机内存，断开或重启后清除。</p>
  ${engines?.engines.compatible?.authenticated ? '<div class="taste">' + esc(engines.engines.compatible.detail) + '<span class="grow"></span>' + btn('disconnect', '断开', 'soft') + '</div>' : ''}
  <label class="field">Base URL<input name="baseUrl" type="url" required placeholder="https://api.example.com/v1"></label>
  <label class="field">API Key<input name="apiKey" type="password" maxlength="2048" required autocomplete="new-password" placeholder="输入密钥"></label>
  <label class="field">模型 ID<input name="model" required maxlength="160" placeholder="填写服务商提供的模型 ID"></label>
  <div class="end"><button type="submit" class="primary" ${network ? '' : 'disabled'}>${i('PlugZap', 16)}验证并连接</button></div></form>`
  const connectNote = pendingAfterConnect
    ? `<div class="connect-context">${i('Sparkles', 15)}<span><strong>${esc(pendingAfterConnect.label)}</strong> 需要先连接引擎，连接成功后将自动继续。</span></div>`
    : ''
  show(
    modalTitle('连接引擎') +
      connectNote +
      `<div class="tabs engine-tabs">${btn('engine', i('Monitor', 16) + '本地 Agent', 'tab ' + (tab === 'agents' ? 'active' : ''))}${btn('custom', i('KeyRound', 16) + '自定义 API', 'tab ' + (tab === 'api' ? 'active' : ''))}</div>${body}
 ${rules}${network && current && page === 'study' && !loading ? `<label class="prefetch-opt"><input type="checkbox" id="prefetch-opt" ${workFor().prefetch ? 'checked' : ''}><span>仅本项目本次连接，允许空闲时向${esc(engines.engines[current]?.detail || names[current])} 发送设计内容和渲染截图，预备下一轮。可能额外计费，不附带历史对话或参考图。</span></label>` : ''}<div class="error" role="status">${esc(error || (!network ? '当前为离线文件，请打开本机预览连接。' : engines?.browser === false ? '缺少专用截图组件，请重新安装客户端。源码用户请运行 npm run setup:renderer。' : ''))}</div>`,
    'engine-pane',
  )
  if ($('#prefetch-opt'))
    $('#prefetch-opt').onchange = (e) => {
      workFor().prefetch = e.target.checked
      if (!workFor().prefetch) cancelPrefetch()
      refreshPrefetchControls()
    }
  if ($('#provider'))
    $('#provider').onsubmit = (e) => {
      e.preventDefault()
      const config = Object.fromEntries(new FormData(e.target))
      e.target.elements.apiKey.value = ''
      connect('compatible', config)
    }
}
function showVerification() {
  if (!verifying || !modal.open || !modal.classList.contains('engine-pane')) return
  const { id, started } = verifying
  for (const button of $$('.engine-pane button:enabled:not([data-act="hide"])')) {
    button.disabled = true
    button.dataset.waiting = 'true'
  }
  const action = $('.engine-pane [data-act="connect:' + id + '"]')
  const elapsed = Math.floor((Date.now() - started) / 1000)
  if (action) {
    action.textContent = '验证中'
    $('small', action.closest('.adapter')).textContent = '等待本机响应 · ' + elapsed + ' 秒'
  }
  const status = $('.engine-pane .error')
  status.classList.add('pending')
  status.textContent = '正在验证 ' + names[id] + '，可以关闭面板继续设计。'
}
async function scan(auto = false) {
  if (verifying) {
    engineView(verifying.id === 'compatible' ? 'api' : 'agents')
    showVerification()
    return
  }
  engineView('agents', network)
  if (!network) return
  const marker = $('.adapters')
  try {
    const scanned = await api('studio/scan')
    if (!marker?.isConnected || verifying) return
    engines = scanned
    updateEngine(engines.settings.defaultAdapter, engines.connectionId)
    const lastFailed = Object.entries(recentErrors).find(([id, msg]) => msg && engines.engines[id]?.available)
    engineView(
      activeEngine === 'compatible' ? 'api' : 'agents',
      false,
      !activeEngine && lastFailed
        ? names[lastFailed[0]] + ' 上次连接未通过（' + lastFailed[1] + '），请点击「重试连接」手动验证。'
        : '',
    )
    if (auto && !activeEngine) {
      const available = Object.keys(engineIcons).filter((id) => engines.engines[id]?.available)
      const choice = engines.preferred
        ? available.find((id) => id === engines.preferred)
        : available.length === 1
          ? available[0]
          : null
      if (choice && choice !== 'agy-cli' && !lastFailed) await connect(choice)
    }
  } catch (err) {
    if (marker?.isConnected) engineView('agents', false, '扫描失败，请检查本机服务。')
  }
}
async function connect(id, config) {
  if (verifying || !$('.engine-pane .error')) return
  verifying = { id, started: Date.now() }
  updateEngine(activeEngine)
  showVerification()
  const tick = setInterval(showVerification, 1000)
  try {
    const connected = await api('studio/connect', { id, config })
    delete recentErrors[id]
    updateEngine(id, connected.connectionId)
    engines = null
    const pending = pendingAfterConnect
    pendingAfterConnect = null
    if (modal.open && modal.classList.contains('engine-pane')) hide()
    flash('已验证并切换到 ' + names[id])
    if (pending)
      setTimeout(() => {
        if (connectionId === connected.connectionId) pending.run().catch(fail)
      }, 0)
  } catch (err) {
    if (id !== 'compatible')
      recentErrors[id] = err.message.includes('403')
        ? '服务拒绝访问（403）'
        : err.message.includes('繁忙')
          ? '模型繁忙，请稍后手动重试'
          : err.message.includes('429') || err.message.includes('受限')
            ? '额度不足或请求受限'
            : err.message.includes('超时')
              ? '连接验证超时，可手动重试'
              : err.message.includes('update') || err.message.includes('参数')
                ? 'CLI 版本需更新'
                : err.message.includes('网络') || err.message.includes('无法连接')
                  ? '网络连接失败，可手动重试'
                  : err.message.includes('登录') ||
                      err.message.includes('agy login') ||
                      err.message.includes('授权')
                    ? '请先在本机完成 CLI 登录'
                    : '验证未通过，可手动重试'
    if (modal.open && modal.classList.contains('engine-pane')) {
      const row = $('.engine-pane [data-act="connect:' + id + '"]')
      if (row && recentErrors[id]) {
        $('small', row.closest('.adapter')).textContent = recentErrors[id]
        row.textContent = '重试连接'
      }
      const status = $('.engine-pane .error')
      status.classList.remove('pending')
      status.textContent =
        err.message + (id !== 'compatible' ? '（未自动重试或切换引擎，请排查后点击「重试连接」）' : '')
      for (const button of $$('.engine-pane button[data-waiting]')) {
        button.disabled = false
        delete button.dataset.waiting
      }
    } else flash(names[id] + ' 连接失败，' + err.message + '（请打开连接面板手动重试）')
  } finally {
    clearInterval(tick)
    verifying = null
    updateEngine(activeEngine)
  }
}

function browse(t = stepNow()) {
  const s = state(),
    pending = nearest(s, t)
  if (t.children.length) {
    show(
      modalTitle(
        t.id === 'first' ? '从首屏继续设计' : '选择下一级页面',
        '每个入口有三版方案。选过的页面可以随时回来调整。',
      ) +
        `<div class="branch-options">${optionsPanel(t)}</div>
   <div class="end">${btn('hide', '留在本页', 'soft')}${btn('delegate', i('Sparkles', 16) + (pending ? delegateLabel() : '查看全部选择'), 'primary')}</div>`,
    )
  } else {
    const up = s.steps[t.parent]
    show(
      modalTitle(
        '这条分支已到末页',
        '「' +
          t.name +
          '」已选好，没有下一级页面。' +
          (pending ? '可以返回上一级，或直接去设计尚未完成的页面。' : '所有页面都已选好。'),
      ) +
        (pending
          ? '<div class="branch-options">' +
            btn(
              'visit:' + pending.id,
              i('CornerDownRight', 17) +
                '<span><b>继续设计「' +
                esc(pending.name) +
                '」</b><small>来自' +
                esc(s.steps[pending.parent || 'style'].name) +
                '</small></span>' +
                i('ArrowRight', 16),
              'branch-link',
            ) +
            '</div>'
          : '') +
        '<div class="end">' +
        btn('visit:' + up.id, i('ArrowLeft', 16) + '返回上一级', 'outline') +
        btn('delegate', pending ? delegateLabel() : '查看全部选择', 'primary') +
        '</div>',
    )
  }
}
async function visit(id) {
  const t = state().steps[id]
  if (!t) return
  if (id !== 'style' && !selectedAt(state().steps.style)) {
    setActive('style')
    throw Error('请先选择已通过复核的基础风格')
  }
  if (id !== state().at) cancelPrefetch()
  if (!series(t).variants.length) {
    if (!network) {
      flash('这份离线稿没有该页的样张，请打开本机预览生成。')
      return
    }
    if (!requireEngineFor('生成「' + t.name + '」', () => visit(id))) return
    await generate(t)
    return
  }
  setActive(id)
}
function describeBranches(plan) {
  return [
    plan.kept.length && '保留「' + plan.kept.join('」「') + '」',
    plan.added.length && '新增「' + plan.added.join('」「') + '」',
    plan.removed.length &&
      '移除「' + plan.removed.map((p) => p.name).join('」「') + '」及其下级，相关要求归档',
  ]
    .filter(Boolean)
    .join('。')
}
function invalidateChoice(s) {
  s.summary = ''
  if (s.graph) s.designChanged = true
  s.themed?.clear()
}
function choiceOutdated(t, s) {
  if (t.selected === null) return false
  if (t.selectedRevision && t.selectedRevision !== originals(t).variants[t.selected]?.id) return true
  if (!current.live || t.id === 'style') return false
  return branchPlan(
    s,
    t,
    liveBranches(
      t,
      selectedAt(t),
      ancestry(t, s).map((n) => n.name),
    ),
  ).changed
}
function requireFreshChoices(s) {
  if (workFor().redraw || workFor().stream?.mode === 'generate') throw Error('请等待本次设计完成或先停止生成')
  const stale = [s.steps.style, ...pages(s)].find((t) => choiceOutdated(t, s))
  if (stale) throw Error('「' + stale.name + '」已换版，请重新选择并确认页面入口')
}
async function pick(n, confirmed = false) {
  const s = state(),
    t = stepNow(),
    v = series().variants[n]
  if (!v) return
  if (workFor().redraw || !canSelect(t, n)) throw Error('复核通过后才能选用，请等待或重新生成。')
  if (workFor().stream?.mode === 'generate') throw Error('请等待本次设计完成或先停止生成')
  const revision = originals(t).variants[n].id
  const changed = t.selected !== n || choiceOutdated(t, s)
  if (changed && !confirmed && t.selected !== null && t.id === 'style' && s.series.first?.variants.length) {
    show(
      modalTitle(
        '更换基础风格',
        '保留上一版全景图和组件修改。将归档首屏及下级页面的要求，并按新风格重新设计。',
      ) +
        '<div class="end">' +
        btn('hide', '取消', 'soft') +
        btn('confirm:' + n, '更换风格', 'primary') +
        '</div>',
    )
    return
  }
  const links =
    current.live && t.id !== 'style'
      ? liveBranches(
          t,
          v,
          ancestry(t).map((x) => x.name),
        )
      : []
  if (current.live && t.id === 'first' && links.length < 2)
    throw Error('本版首屏缺少两个独立的页面入口。请换一版，或换一批重新设计。')
  if (current.live && changed && t.selected !== null && t.children.length && !confirmed) {
    show(
      modalTitle('更新页面入口', describeBranches(branchPlan(s, t, links))) +
        '<div class="end">' +
        btn('hide', '取消', 'soft') +
        btn('confirm:' + n, '确认更新', 'primary') +
        '</div>',
    )
    return
  }
  t.selected = n
  t.selectedRevision = revision
  t.round = Math.floor(n / 3)
  t.mobileChoice = n % 3
  t.auto = false
  markEdited()
  t.reason = ''
  if (changed) {
    cancelPrefetch()
    invalidateChoice(s)
  }
  if (t.id === 'style') {
    if (changed) {
      resetPages(s)
      if (!current.live) setBranches(s, s.steps.first, stories[pid()])
    }
    await visit('first')
    return
  }
  if (changed && current.live) {
    setBranches(s, t, links)
  }
  setActive(t.id)
  browse(t)
}
const delegateLabel = () => (current.live || activeEngine ? '剩下交给 AI' : '离线试选其余页面')
function reviewChoices(message = '') {
  const online = network && (current.live || activeEngine)
  const s = state(),
    all = pages(s),
    pending = all.filter((t) => !selectedAt(t)),
    v = selectedAt(s.steps.style)
  if (!v) {
    flash('请先选定视觉风格')
    return
  }
  const chosen = all.filter((t) => selectedAt(t) && !t.auto)

  const body = all
    .map((t) => {
      const c = selectedAt(t)
      return btn(
        'visit:' + t.id,
        '<span class="depth">' +
          (t.id === 'first' ? i('Smartphone', 16) : i('CornerDownRight', 15)) +
          '</span><span><b>' +
          esc(t.id === 'first' ? '首屏' : t.name) +
          '</b><small>' +
          esc(c ? t.reason || c.title : '待选择') +
          '</small></span><em class="' +
          (c && !t.auto ? 'me' : '') +
          '">' +
          (c ? (t.auto ? t.auto : '我选的') : '未选') +
          '</em>' +
          i('ChevronRight', 14),
        'branch-link choice-row',
      )
    })
    .join('')
  const lead = pending.length
    ? '保留已选的 ' + chosen.length + ' 个页面，用它们和基础风格决定其余 ' + pending.length + ' 个页面。'
    : '保留已选布局，按首屏统一控件和视觉，逐个核对按钮与页面去向。'
  show(
    modalTitle(
      pending.length ? delegateLabel() : '确认全景图',
      (s.designChanged ? '当前画板为旧版，生成后才更新。' : '') + lead,
    ) +
      `<div class="taste">${dots(v.v)}<b>${esc(caption(v))}</b><span>基础风格</span></div>
 ${s.summary ? '<p class="reason">' + esc(s.summary) + '</p>' : ''}<div class="branch-options choices">${body}</div>
 ${message ? '<p class="problem">' + esc(message) + '</p>' : ''}
 ${
   pending.length
     ? '<p class="muted">' +
       (online
         ? 'AI 会使用当前引擎分析选择和候选设计。未生成的页面会先生成三版。'
         : '离线预览按已选色彩、字体和形状的接近程度试选。') +
       '</p>'
     : online
       ? '<label class="inspect-copy"><input type="checkbox" id="inspect-copy" checked><span>用 ' +
         esc(prefs.engine) +
         ' 看图校对跨页内容<small>发送所选页面截图和文字，修改建议由你确认。</small></span></label>' +
         '<label class="inspect-copy"><input type="checkbox" id="link-actions" checked><span>生成跨页联动并实测<small>用所选页面与需求生成演示数据。启用看图时会一并核对操作前后截图。' +
         (desktop ? '演示进度保存在本机。' : '关闭预览后重置。') +
         '</small></span></label>'
       : '<p class="muted">离线模式只统一样式并检查跳转，不调用 AI 校对内容。</p>'
 }
 <div class="end">${pending.length && online && !current.live ? btn('offline', '离线试选', 'soft') : ''}${btn('hide', '返回', 'soft')}
 ${pending.length ? btn(online ? 'auto' : 'offline', i('Sparkles', 16) + (online ? 'AI 自动选择' : '离线试选'), 'primary') : btn('compose', i('Workflow', 16) + '生成全景图', 'primary')}</div>`,
    'decision-modal',
  )
}
async function autoSelect(online) {
  const s = state(),
    v = selectedAt(s.steps.style),
    manual = pages(s).filter((t) => selectedAt(t) && !t.auto)
  if (!v || !canSelect(s.steps.style, s.steps.style.selected)) throw Error('请先选择已通过复核的基础风格')
  requireFreshChoices(s)
  const preference = [v, ...manual.map(selectedAt)]
  const previous = structuredClone(s.steps)
  const token = ++task
  try {
    for (let depth = 0; depth < 4; depth++) {
      const pending = pages(s).filter((t) => !selectedAt(t))
      if (!pending.length) break
      const missing = pending.filter((t) => !series(t).variants.length)
      if (!online && missing.length) throw Error('缺少候选页面，需连接本机服务生成。')
      for (const t of missing) {
        await generate(t, token, { blocking: true })
        if (token !== task || state() !== s) return
      }
      const options = pending.map((t) => ({
        page: t.id,
        name: t.name,
        candidates: series(t).variants.map(summarize),
      }))
      progress(
        '正在为 ' + pending.length + ' 个页面选择方案',
        '保留你的选择，比较候选页面的布局、配色和操作方式。',
      )
      const result = online
        ? await api('studio/decide', {
            preferences: preference.map(summarize),
            rules: s.rules,
            options,
            notes: s.notes
              .filter((m) => Object.hasOwn(s.steps, m.stepId) && m.status === 'applied')
              .map((m) => (m.text ? (m.stepName ? '[' + m.stepName + '] ' + m.text : m.text) : ''))
              .filter(Boolean),
          })
        : {
            summary: '本地试选依据基础风格和亲自选过的页面，比较色彩、字体和控件形状。未调用模型。',
            choices: pending.map((t) => ({
              page: t.id,
              index: matchStyle(
                preference.map((c) => c.v),
                series(t).variants.map((c) => c.sourceVisual || c.v),
              ),
              reason: '与已选风格接近',
            })),
          }
      if (token !== task || state() !== s) return
      for (const c of result.choices) {
        const t = s.steps[c.page]
        if (t.selected !== null || !pending.includes(t) || !series(t).variants[c.index])
          throw Error('返回的选择与候选页面不符')
        t.selected = c.index
        t.selectedRevision = originals(t).variants[c.index].id
        t.round = Math.floor(c.index / 3)
        t.mobileChoice = c.index % 3
        t.auto = online ? 'AI 推荐' : '试选'
        t.reason = c.reason
        if (current.live) {
          const links = liveBranches(
            t,
            selectedAt(t),
            ancestry(t).map((x) => x.name),
          )
          if (t.id === 'first' && links.length < 2) throw Error('首屏缺少两个独立入口，请重新选择首屏。')
          setBranches(s, t, links)
        }
      }
      s.summary = result.summary
    }
    markEdited()
    study()
    reviewChoices()
  } catch (err) {
    if (token !== task || state() !== s) return
    s.steps = previous
    reviewChoices(err.message)
  }
}
function progress(title, desc) {
  show(
    modalTitle(title, desc) +
      '<div class="loading"></div><div class="end">' +
      btn('canceljob', '退出等待', 'outline') +
      '</div>',
    'working',
  )
}
function buildExplorePayload(t, prefetch = false, noteId = '') {
  const s = state(),
    first = t.id === 'first',
    style = t.id === 'style'
  const target = originals(t),
    base = selectedAt(s.steps.style),
    parent = s.steps[t.parent]
  const prev = parent && selectedAt(parent)
  const pageNotes = prefetch ? [] : notesForStep(s, t)
  const { userRequest, referenceImages, trimmed } = requestFor(pageNotes, noteId)
  if (noteId) pageNotes.find((m) => m.id === noteId).trimmed = trimmed
  if (trimmed) flash('已优先保留本次输入，较早的要求超出长度上限，未发送。')
  const brandStyle = style && current.brand
  const taskName = brandStyle ? '统一风格首屏' : style ? '视觉方向' : first ? '首屏' : t.name
  const instructions =
    style || first
      ? '设计本产品首屏，每版至少有 2 个独立的下级页面，必须用不同的 navigate 动作，给出明确的 suggestedTargetTitle。'
      : '只设计从「' +
        parent.name +
        '」点击「' +
        t.via +
        '」进入的「' +
        t.name +
        '」。按业务需要设计下一级，如果任务已闭环，用 inline-state 完成，不要为了延长流程添加页面。不要重复之前的页面。上级操作 ' +
        (prev?.title || '')
  const plan = {
    name: (current.title + ' · ' + taskName).slice(0, 55),
    brief:
      current.desc +
      '\n' +
      instructions +
      (first || style
        ? ''
        : '\n路径 ' +
          ancestry(t)
            .map((x) => x.name)
            .join(' > ')),
    brand: brandStyle,
  }
  const parentRef = !style && !first && current.live ? prev?.ref : ''
  const requiredPages = current.live || style ? [] : t.children.map((id) => s.steps[id].name)
  const prompt =
    (userRequest ? '【用户对「' + t.name + '」的最新明确要求（最高优先级）】\n' + userRequest + '\n\n' : '') +
    instructions +
    (style ? '' : '\n每个目标页只能有一个跳转按钮，列表行用 inline-state 切换选中项，共用唯一的详情入口。') +
    (requiredPages.length
      ? '\n每版必须保留已有下级入口，为 requiredPages 每项绘制独立可见的按钮并用 navigate 指向该页，suggestedTargetTitle 逐字使用对应标题。'
      : '') +
    (base && !style
      ? '\n三版沿用 visual 的整套规范，只探索排版、信息组织和操作方式。保持同一业务对象、数量、文案与状态。' +
        (first
          ? ''
          : '\n首屏控件规范 ' +
            JSON.stringify(visualGuide(base.v, fragments[selectedAt(s.steps.first).id])) +
            '\n上级按钮 ' +
            (t.actionId || t.via) +
            '\n上级实稿 ' +
            fragments[prev.id]) +
        '\n避免已有布局 ' +
        target.variants.map((c) => c.title).join('、')
      : '')
  return {
    s,
    first,
    style,
    target,
    base,
    parent,
    prev,
    brandStyle,
    taskName,
    plan,
    parentRef,
    requiredPages,
    prompt,
    userRequest,
    referenceImages,
  }
}
// Only active local projects take part. The loopback service resolves IDs.
function visualPeers(owner) {
  if (!owner.live) return
  return projects
    .filter(
      (p) =>
        p.live &&
        p.source &&
        p.source !== owner.source &&
        !p.trash &&
        !p.brand &&
        collection[p.id]?.variants.length,
    )
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 3)
    .map((p) => p.source)
}
async function ensureProjectId(project, plan) {
  if (project.source) return project.source
  const work = workFor(project)
  const sessionId = connectionId
  work.creating ??= api(project.live ? 'projects' : 'studio/replay', { ...plan, sample: project.id })
    .then(({ id }) => {
      project.source = id
      scheduleSave(project.id)
      return id
    })
    .finally(() => {
      if (connectionId === sessionId) delete work.creating
    })
  return work.creating
}
function applyRoundProgress(streamObj, r) {
  if (!r) return
  streamObj.roundId = r.id
  if (r.visuals) {
    for (const k of letters) {
      const v = r.visuals[k]
      const d = r.directions?.[k]
      if (v)
        streamObj.previews[k] = {
          title: d?.layout || v.name,
          visual: v,
          label: d?.style || v.name,
        }
    }
  }
  const cards = r.cards || []
  streamObj.cards = {}
  streamObj.doneCount = cards.length
  for (const c of cards) {
    streamObj.cards[c.variantKey] = {
      card: c,
      visual: r.visuals?.[c.variantKey],
    }
  }
}
async function applyChatNote(noteId, stepId) {
  const owner = current
  const s = state()
  const note = ensureNoteIds(s).find((m) => m.id === noteId)
  const t = s.steps[stepId]
  if (!note || !t || note.stepId !== t.id) return
  if (!network) {
    note.status = 'offline'
    scheduleSave()
    study()
    flash('离线预览无法调用模型，请在桌面端连接引擎后重试')
    return
  }
  if (!activeEngine) {
    note.status = 'waiting-engine'
    scheduleSave()
    study()
    requireEngineFor('按新要求重画「' + t.name + '」', () => applyChatNote(note.id, t.id))
    return
  }
  const sessionId = connectionId
  await stopRunningJob()
  if (sessionId !== connectionId || state() !== s || s.steps[t.id] !== t) return
  note.status = 'generating'
  delete note.error
  scheduleSave()
  if (s.at !== t.id) setActive(t.id)
  else study()
  const runId = crypto.randomUUID()
  note.runId = runId
  try {
    await generate(t, ++task, { noteId: note.id, freshPrompt: true })
  } catch (err) {
    if (note.runId === runId && note.status === 'generating') {
      note.status = 'error'
      note.error = err.message || '发送失败，可重试'
    }
    throw err
  } finally {
    if (note.runId === runId) {
      delete note.runId
      if (note.status === 'generating') note.status = 'interrupted'
      scheduleSave(owner.id)
      if (current === owner && page === 'study' && stepNow() === t && !workFor(owner).stream) study()
    }
  }
}
async function generate(t, token = ++task, opts = {}) {
  const owner = current,
    work = workFor(owner)
  const sessionId = connectionId
  const blocking = opts.blocking === true
  const prefetch = opts.prefetch === true
  const freshPrompt = opts.freshPrompt === true
  const noteId = opts.noteId || ''
  if (desktop && !activeEngine) throw Error('已保留进度，请先点击右上角「连接」后继续生成。')
  if (!blocking && !prefetch && !freshPrompt && isPrefetchingHere(t)) {
    work.stream.mode = 'generate'
    delete t.retryBatch
    delete lastStepError[owner.id + ':' + t.id]
    if (desktop && work.stream.jobId) {
      state().pending = { job: work.stream.jobId, step: t.id }
      scheduleSave(owner.id)
    }
    work.stream.taskName =
      t.id === 'style' && !current.brand ? '视觉方向' : t.id === 'first' ? '首屏' : t.name
    setActive(t.id)
    refreshStreamDom()
    return
  }
  if (!prefetch) await cancelPrefetch()
  if (sessionId !== connectionId || current !== owner || state().steps[t.id] !== t) return
  if (work.stream || work.redraw) {
    if (prefetch) return
    if (!blocking && isStreamingHere(t)) return setActive(t.id)
    throw Error('请先等待当前项目的任务完成或点击停止')
  }
  const {
    s,
    style,
    target,
    brandStyle,
    taskName,
    plan,
    parentRef,
    requiredPages,
    prompt,
    userRequest,
    referenceImages,
  } = buildExplorePayload(t, prefetch, noteId)
  const linkedNote = noteId ? ensureNoteIds(s).find((m) => m.id === noteId) : null
  const projId = owner.id
  const visualFrom = !style && !parentRef ? selectedAt(s.steps.style)?.ref : undefined
  const validTarget = () =>
    connectionId === sessionId &&
    s.steps[t.id] === t &&
    states[projId] === s &&
    originals(t, owner).variants === target.variants
  if (!prefetch) {
    delete t.retryBatch
    delete lastStepError[projId + ':' + t.id]
    redrawProblems.delete(t)
  }
  if (blocking) {
    progress(
      '正在生成三版' + taskName,
      brandStyle
        ? '沿用已有风格探索三种布局，逐页看图检查视觉重心和主操作。'
        : style
          ? '逐页看图检查视觉重心和主操作，再比对本轮与历史方案。'
          : '逐页看图检查视觉重心和主操作，核对页面入口与可用性。',
    )
  }
  const remoteId = await ensureProjectId(owner, plan)
  if (work.stream || work.redraw || !validTarget() || (prefetch && (current !== owner || !work.prefetch)))
    return
  t.remote = remoteId
  if (blocking && (token !== task || current !== owner)) throw Error('已退出')
  const streamObj = !blocking
    ? {
        projectId: projId,
        stepId: t.id,
        remoteId,
        jobId: '',
        noteId,
        mode: prefetch ? 'prefetch' : 'generate',
        roundId: '',
        taskName,
        statusText: prefetch
          ? '后台预备下一轮…'
          : noteId
            ? '正在按你的要求构思三版方案…'
            : '正在构思三版方向…',
        cards: {},
        previews: {},
        doneCount: 0,
      }
    : null
  const background = () => streamObj?.mode === 'prefetch'
  let jobId = ''
  if (streamObj) {
    work.stream = streamObj
    if (!prefetch && current === owner) {
      setActive(t.id)
      refreshStreamDom()
    } else if (current === owner) refreshPrefetchControls()
  }
  try {
    const start = await api('projects/' + remoteId + '/explore/generate', {
      peerIds: style && !plan.brand ? visualPeers(owner) : undefined,
      parentNodeId: parentRef || '',
      stepId: t.id,
      revision: !!noteId,
      requireBranches: t.id === 'first',
      requiredPages: style ? undefined : requiredPages,
      fresh: style && !plan.brand,
      visualFrom,
      prefetch,
      prompt,
      userRequest,
      rules: s.rules,
      referenceImages,
    })
    jobId = start.id
    if (streamObj) {
      if (work.stream !== streamObj) {
        cancelActiveRequest({ remoteId, jobId: start.id })
        return
      }
      streamObj.jobId = start.id
    }
    if (desktop && !background()) {
      s.pending = { job: start.id, step: t.id, noteId }
      scheduleSave(projId)
    }
    let p
    do {
      await new Promise((resolve) => setTimeout(resolve, blocking ? 1200 : 800))
      if (blocking && (token !== task || current !== owner)) throw Error('已退出')
      if (streamObj && work.stream !== streamObj) return
      p = await api('projects/' + remoteId)
      if (!validTarget() || (streamObj && work.stream !== streamObj)) return
      if (p.job?.id !== start.id) {
        if (background()) return
        throw Error('该轮次已变更，请重试')
      }
      const noteText = friendlyStatus(
        p.job?.steps.at(-1),
        background() ? '后台预备下一轮…' : '正在生成设计方案…',
      )
      if (blocking) {
        const note = $('.working .modal-head p')
        if (note) note.textContent = noteText
      } else if (streamObj) {
        streamObj.statusText = noteText
        const rNow = p.rounds.find((x) => x.id === p.job?.roundId) || p.rounds.at(-1)
        if (rNow && (!streamObj.roundId || rNow.id === streamObj.roundId)) applyRoundProgress(streamObj, rNow)
        if (streamObj.mode === 'generate' && page === 'study' && pid() === projId && stepNow().id === t.id)
          refreshStreamDom()
        else if (streamObj.mode === 'prefetch') refreshPrefetchControls()
      }
    } while (['queued', 'running'].includes(p.job?.status))
    if (streamObj && work.stream !== streamObj) return
    if (p.job?.status === 'cancelled') {
      if (linkedNote) {
        linkedNote.status = 'cancelled'
        scheduleSave(projId)
        if (page === 'study' && pid() === projId && stepNow().id === t.id) study()
      }
      if (!background()) flash('已停止生成')
      return
    }
    if (p.job?.status === 'error') {
      throw Error(p.job.steps.at(-1))
    }
    const r = p.rounds.find((x) => x.id === p.job?.roundId) || p.rounds.at(-1)
    if (!r || !acceptedRound(r)) {
      throw Error('未生成完整的三版，请重试')
    }
    if (!validTarget() || owner.source !== remoteId) return
    if (!background()) delete s.pending
    const next = appendRound(target, r)
    delete t.retryBatch
    delete lastStepError[projId + ':' + t.id]
    if (style) collection[projId] = next
    else s.series[t.id] = next
    const wasPrefetch = streamObj?.mode === 'prefetch'
    if (streamObj) work.stream = null
    if (!wasPrefetch) {
      t.round = next.variants.length / 3 - 1
      t.mobileChoice = 0
      if (linkedNote) {
        linkedNote.status = 'applied'
        linkedNote.round = t.round
        delete linkedNote.error
      }
    }
    if (wasPrefetch) scheduleSave(projId)
    else markEdited(owner)
    if (blocking) {
      if (modal.open) modal.classList.remove('working')
      hide()
    } else if (page === 'study' && pid() === projId && stepNow().id === t.id) {
      study()
    }
  } catch (err) {
    if (connectionId !== sessionId || (streamObj && work.stream !== streamObj)) return
    work.prefetch = false
    if (background()) {
      if (owner === current) flash('预备失败，已停止自动预备。可手动换一换。')
      return
    }
    if (linkedNote) {
      linkedNote.status = 'error'
      linkedNote.error = err.message || '生成失败，请重试'
      scheduleSave(projId)
    }
    if (!noteId && validTarget()) {
      t.retryBatch = true
      scheduleSave(owner.id)
    }
    lastStepError[projId + ':' + t.id] = err.message || '生成失败，请重试'
    if (streamObj && work.stream === streamObj) {
      work.stream = null
      if (page === 'study' && pid() === projId && stepNow().id === t.id) study()
    } else if (!blocking && !background() && page === 'study' && pid() === projId && stepNow().id === t.id) {
      study()
    }
    if (!background() && (blocking || current === owner)) throw err
  } finally {
    finishRequest(owner, { jobId })
    if (streamObj && work.stream === streamObj) {
      work.stream = null
      if (page === 'study' && current === owner && stepNow() === t) {
        if (background()) refreshPrefetchControls()
        else study()
      }
    }
  }
}
async function startRedraw(index, confirmed = false) {
  const sessionId = connectionId
  if (network && !activeEngine) return scan(false)
  const owner = current,
    work = workFor(owner)
  const s = state(),
    t = stepNow(),
    style = t.id === 'style',
    first = t.id === 'first'
  const rawList = originals(t)
  const origCard = rawList.variants[index]
  if (!origCard || !canSelect(t, index) || work.redraw || isStreamingHere(t)) return
  if (!confirmed && t.selected === index && (style ? s.series.first?.variants.length : t.children.length)) {
    show(
      modalTitle(
        '重画方案 ' + letters[index % 3] + ' · ' + (style ? caption(origCard) : origCard.title),
        style
          ? '通过复核后只替换这一稿，其他风格和原画板保留。\n\n首屏及下级页面需要按新风格重新设计，原有要求和附图会归档。'
          : '通过复核后只替换这一稿，原画板和未变的入口保留。\n\n变更或移除的分支及其下级需要重新设计，相关要求和附图会归档。',
      ) +
        '<div class="end">' +
        btn('hide', '取消', 'soft') +
        btn('confirm-redraw:' + index, '确认重画', 'primary') +
        '</div>',
      'confirm-redraw',
    )
    return
  }
  await cancelPrefetch()
  if (connectionId !== sessionId || owner !== current || s.steps[t.id] !== t || work.redraw || work.stream)
    return
  const projId = pid()
  const [roundId, variantKey] = (origCard.ref || '').split(':')
  if (!roundId || !variantKey) {
    flash('该样张不支持单独重画，请点「换一换」生成新方案')
    return
  }
  const { plan, requiredPages, userRequest, referenceImages } = buildExplorePayload(t)
  const visualFrom = !style && owner.live ? selectedAt(s.steps.style)?.ref : undefined
  const remoteId = await ensureProjectId(owner, plan)
  if (connectionId !== sessionId || s.steps[t.id] !== t || work.redraw || work.stream) return
  const detached = !owner.live && first
  const jobState = {
    projectId: projId,
    stepId: t.id,
    remoteId,
    index,
    key: variantKey,
    jobId: '',
    statusText: '单独重新构思 ' + variantKey + ' 版…',
  }
  work.redraw = jobState
  redrawProblems.delete(t)
  $('.redraw-problem')?.remove()
  refreshStreamDom()
  try {
    const start = await api('projects/' + remoteId + '/explore/redraw', {
      peerIds: style && !plan.brand ? visualPeers(owner) : undefined,
      roundId,
      variantKey,
      prompt: userRequest,
      userRequest,
      rules: s.rules,
      referenceImages,
      requireBranches: first,
      requiredPages: style ? undefined : requiredPages,
      visualFrom,
      detached,
    })
    if (work.redraw !== jobState) {
      cancelActiveRequest({ remoteId, jobId: start.id })
      return
    }
    jobState.jobId = start.id
    let p
    do {
      await new Promise((resolve) => setTimeout(resolve, 800))
      if (work.redraw !== jobState) return
      p = await api('projects/' + remoteId)
      if (p.job?.id !== start.id) throw Error('任务已变更，请重试')
      jobState.statusText = friendlyStatus(p.job?.steps.at(-1), '正在重新设计该版…')
      if (page === 'study' && pid() === projId && stepNow().id === t.id) refreshStreamDom()
    } while (['queued', 'running'].includes(p.job?.status))
    if (work.redraw !== jobState) return
    if (p.job?.status === 'cancelled') {
      flash('已停止单卡重画')
      return
    }
    if (p.job?.status === 'error') {
      redrawProblems.set(t, {
        index,
        round: Math.floor(index / 3),
        card: origCard,
        message: variantKey + ' 版未替换。' + redrawProblem(p.job, rawList.variants),
      })
      return
    }
    let updatedCard, updatedVisual, updatedDir, checkedRound
    if (detached && p.job?.redrawnCard) {
      updatedCard = p.job.redrawnCard.card
      updatedVisual = p.job.redrawnCard.visual
      updatedDir = p.job.redrawnCard.direction
    } else {
      const round = p.rounds.find((x) => x.id === roundId)
      updatedCard = round?.cards.find((c) => c.variantKey === variantKey)
      updatedVisual = round?.visuals?.[variantKey]
      updatedDir = round?.directions?.[variantKey]
      if (!round || !acceptedRound(round)) throw Error('重画未通过看图复核，已保留原方案')
      checkedRound = round
    }
    if (!updatedCard) throw Error('未收到重画结果')
    const uid = roundId + '-' + variantKey + '-' + crypto.randomUUID()
    const bucket = originals(t, owner)
    if (s.steps[t.id] !== t || bucket !== rawList || bucket.variants[index] !== origCard) return
    const oldItem = bucket.variants[index]
    const selected = t.selected === index
    const links =
      selected && owner.live && !style
        ? liveBranches(
            t,
            updatedCard,
            ancestry(t, s).map((n) => n.name),
          )
        : null
    if (first && links && links.length < 2) throw Error('新版首屏缺少两个独立入口，请重试')
    fragments[uid] = updatedCard.htmlFragment
    bucket.variants[index] = {
      ...oldItem,
      id: uid,
      v: updatedVisual || oldItem.v,
      styleSummary: updatedDir?.style || oldItem.styleSummary,
      recipe: updatedCard.recipe,
      layout: updatedDir?.layout || updatedCard.designRationale.split(/[。；]/)[0],
      title: updatedCard.title,
      actions: updatedCard.actions,
      screen: checkedRound?.screens?.findLast((s) => s.key === updatedCard.variantKey),
      why: updatedCard.designRationale,
    }
    if (checkedRound?.reviewState) {
      const number = Math.floor(index / 3)
      bucket.reviewStates ??= []
      bucket.comparedScreens ??= []
      bucket.reviewStates[number] = checkedRound.reviewState
      bucket.comparedScreens[number] = checkedRound.comparedScreens
      bucket.reviews[number] = checkedRound.reviews || []
    }
    s.themed?.clear()
    let detail = ''
    if (selected) {
      t.selectedRevision = uid
      t.auto = false
      t.reason = ''
      invalidateChoice(s)
      if (style) {
        resetPages(s)
        if (!owner.live) setBranches(s, s.steps.first, stories[owner.id])
        detail = '请重新设计首屏'
      } else if (links) detail = describeBranches(setBranches(s, t, links))
    }
    markEdited(owner)
    if (owner === current) flash('方案 ' + letters[index % 3] + ' 已更新' + (detail ? '。' + detail : ''))
  } finally {
    if (work.redraw === jobState) work.redraw = null
    if (page === 'study' && current === owner) study()
  }
}
function schedulePrefetch() {
  stopIdleTimer()
  if (
    !network ||
    !activeEngine ||
    !workFor().prefetch ||
    page !== 'study' ||
    modal.open ||
    workFor().stream ||
    workFor().redraw ||
    !(current.live || current.source)
  )
    return
  const t = stepNow()
  if (!series(t).variants.length || hasNextRound(t)) return
  const snapProject = pid(),
    snapStep = t.id
  idleTimer = setTimeout(() => {
    if (
      !network ||
      !activeEngine ||
      !workFor().prefetch ||
      page !== 'study' ||
      modal.open ||
      workFor().stream ||
      workFor().redraw ||
      pid() !== snapProject ||
      stepNow().id !== snapStep ||
      hasNextRound(stepNow())
    )
      return
    generate(stepNow(), task, { prefetch: true }).catch(() => {})
  }, 5000)
}
function appendRound(target, r) {
  const variants = [...target.variants]
  for (const d of r.cards) {
    const index = variants.length,
      key = d.variantKey,
      ref = r.id + ':' + key,
      uid = r.id + '-' + key
    fragments[uid] = d.htmlFragment
    variants.push({
      index,
      key,
      id: uid,
      ref,
      v: r.visuals[key],
      styleSummary: r.directions?.[key]?.style,
      recipe: d.recipe,
      layout: r.directions?.[key]?.layout || d.designRationale.split(/[。；]/)[0],
      title: d.title,
      actions: d.actions,
      screen: r.screens?.findLast((s) => s.key === key),
      why: d.designRationale,
    })
  }
  const reviewStates = [...(target.reviewStates || [])]
  if (r.reviewState) reviewStates[variants.length / 3 - 1] = r.reviewState
  return {
    variants,
    reviews: [...target.reviews, r.reviews || []],
    comparedScreens: [...(target.comparedScreens || target.reviews.map(() => null)), r.comparedScreens],
    ...(reviewStates.length ? { reviewStates } : {}),
  }
}
let creating = false
async function liveStart() {
  if (creating || pendingImage()) return
  const img = prefs.img
  const desc = prefs.draft.trim() || (img ? '依据参考图探索原型' : '')
  if (!desc) return
  const session = connectionId
  const title = projectTitle(desc)
  const brand = prefs.brand
  let source
  creating = true
  try {
    const result = await api('projects', { name: title, brief: desc, brand })
    source = result.id
  } finally {
    creating = false
  }
  let n = Date.now()
  while (byId('live' + n)) n++
  const id = 'live' + n
  const p = { id, title, source, updatedAt: Date.now(), symbol: 'FolderClosed', live: true, brand, desc }
  projects.unshift(p)
  const s = (states[id] = freshState())
  collection[id] = { variants: [], reviews: [] }
  const noteId = 'note-' + crypto.randomUUID()
  if (img)
    s.notes.push({
      id: noteId,
      stepId: 'style',
      stepName: s.steps.style.name,
      text: '',
      img,
      status: 'pending',
      at: Date.now(),
    })
  if (session !== connectionId || page !== 'home') {
    if (img) s.notes[0].status = 'interrupted'
    scheduleSave(id)
    return
  }
  if (prefs.img === img) Object.assign(prefs, { img: '', fileName: '' })
  current = p
  scheduleSave(id)
  if (img) {
    setActive('style')
    await applyChatNote(noteId, 'style')
  } else await visit('style')
}
function fail(err) {
  if (modal.classList.contains('working') && !modal.open) return
  if (modal.classList.contains('working')) hide()
  flash(err.message)
}

function rows(title, items, desc = '') {
  show(
    modalTitle(title, desc) +
      '<div class="select-list">' +
      items
        .map(([a, label, sub, icon, on]) =>
          btn(
            a,
            (icon ? i(icon, 19) : '') +
              '<span><b>' +
              esc(label) +
              '</b>' +
              (sub ? '<small>' + esc(sub) + '</small>' : '') +
              '</span>' +
              i(on ? 'Check' : 'ChevronRight', 16),
            'option ' + (on ? 'on' : ''),
          ),
        )
        .join('') +
      '</div>',
  )
}
function detail(n, kind = 'screen') {
  const vs = bundle().variants,
    d = vs[n]
  if (!d) return
  // show() replaces the dialog body. Keep the same logical control alive
  // for keyboard users, including after advancing to the end of the pager.
  const previousFocus = modal.open && modal.querySelector(':focus')
  const showNotes = kind === 'palette' || (modal.open && n === viewing && $('.detailtabs', modal))
  let focus = ''
  if (previousFocus) {
    if (previousFocus.closest('.pager')) {
      const next = previousFocus.matches('[data-act="advance"]')
      focus = next && n < vs.length - 1 ? '.pager [data-act="advance"]' : '.pager button:enabled'
    } else if (previousFocus.closest('.choosebar') && canSelect(stepNow(), n) && !workFor().redraw)
      focus = '.choosebar button'
    else if (previousFocus.closest('.modal-head')) focus = '.modal-head .close'
    else focus = '.detailtabs .on'
  }
  viewing = n
  mode = kind
  const spec = [
    ['画布', 'canvas'],
    ['内容底色', 'surface'],
    ['主要文字', 'ink'],
    ['主色', 'primary'],
    ['按钮文字', 'onPrimary'],
    ['点缀色', 'accent'],
  ]
  const desc = esc(d.why).replaceAll('；', '，').replaceAll('：', '，')
  const notes =
    `<h3>${esc(d.title)}</h3><p>${desc}</p><h4>排版思路</h4><p>${esc(d.layout)}</p>` +
    (d.screen ? '<h4>实图走查</h4><p>' + esc(d.screen.evidence) + '</p>' : '')
  const palette = `<div class="palette">${spec.map(([t, key]) => `<div><span style="background:${d.v[key]}"></span><div>${t}<small>${d.v[key]}</small></div></div>`).join('')}</div>
 <p>${esc(d.v.treatment)}</p>`

  show(
    modalTitle(caption(d), '第 ' + (1 + Math.floor(n / 3)) + ' 轮　·　方案 ' + d.key) +
      `<div class="inspect"><div class="phone-full">${picture(d.id, caption(d) + ' 首屏')}</div>
 <div class="inspect-side"><div class="detailtabs">${btn('enlarge:' + n, '设计思路', kind === 'screen' ? 'on' : '', 'aria-pressed="' + (kind === 'screen') + '"')}${btn('palette:' + n, '视觉规范', kind !== 'screen' ? 'on' : '', 'aria-pressed="' + (kind !== 'screen') + '"')}</div><div class="why">${kind === 'screen' ? notes : palette}</div>
 <div class="detail-footer">
 <div class="choosebar">${btn('pick:' + n, selectedId(n) ? i('Check', 16) + '已选用，继续' : actionLabel(stepNow()), 'primary', canSelect(stepNow(), n) && !workFor().redraw ? '' : 'disabled')}</div>
 <div class="pager">${tool('prev', 'ChevronLeft', '上一版', '', 18, n > 0 ? '' : 'disabled')}<span>${n + 1} / ${vs.length}</span>${tool('advance', 'ChevronRight', '下一版', '', 18, n < vs.length - 1 ? '' : 'disabled')}</div></div></div></div>`,
    'large-modal detail',
    focus,
  )
  const content = $('.inspect', modal)
  if (showNotes && content.scrollHeight > content.clientHeight) {
    // On a phone the tabs are below the artwork. Keep the chosen panel in
    // view instead of resetting to the top of the illustration on every tap.
    content.scrollTop =
      $('.detailtabs', content).getBoundingClientRect().top - content.getBoundingClientRect().top
  }
}
function reviews() {
  const list = bundle().reviews[stepNow().round]
  const redrawn = [...new Set(list.slice(0, -1).flatMap((r) => r.redraw))].join('、')
  const history = list.some((r) => r.checks.some((c) => c.pair.includes('/H')))
  const last = list.at(-1)
  const reused = Object.keys(last?.reused || {}).length
  const intro = [
    stepNow().id !== 'style' || current.brand ? '沿用选定风格，核对排版与操作位置。' : '',
    redrawn ? '已重画 ' + redrawn + '，以下先列最新复查结果。' : '',
    'A、B、C 是本轮方案。',
    history ? 'H 代表本项目的历史方案。' : '',
    reused ? '其中 ' + reused + ' 对画面未变，沿用原图结论。' : '',
    last?.replacement ? '另已比对重画前后的两版。' : '',
  ].join('')
  const body = list
    .map((r, j) => {
      const hits = [
        ...(r.local?.hits || []).map((c) => ({ ...c, local: true })),
        ...r.checks.filter((c) => c.similarLayout || c.similarStyle),
      ]
      const workspace = r.local?.workspaceScreens
      const summary = hits.length
        ? (j < list.length - 1 ? '已重画 ' : '未通过 · ') + r.redraw.map(esc).join('、')
        : r.checks.length + ' 对通过'
      const findings = hits.length ? hits : r.replacement ? [r.replacement, ...r.checks] : r.checks
      const rows = []
      for (const [pair, results] of Map.groupBy(findings, (c) => c.pair)) {
        const details = results.map((c) => {
          const reason = [c.similarLayout && '构图', c.similarStyle && '风格'].filter(Boolean).join('和')
          const original = r.reused?.[c.pair]
          const label = reason
            ? (c.local ? '本机' : '看图') + ' · ' + reason + '相似　'
            : c === r.replacement
              ? esc(c.pair.split('/')[1]) + ' 为重画前的原稿　'
              : original
                ? '沿用原图 ' + esc(original).replace('/', ' 与 ') + '　'
                : ''
          return `<p>${label}${esc(c.evidence).replaceAll('；', '，').replaceAll('：', '，')}</p>`
        })
        rows.push(
          `<div class="record"><span>${esc(pair).replace('/', ' 与 ')}</span>${details.join('')}</div>`,
        )
      }
      return `<section class="audit"><div class="audit-head${hits.length ? ' unresolved' : ''}"><b>${j ? '复查 ' + j : '首次比对'}</b><span>${summary}</span></div>${workspace ? '<p class="muted">另在本机与其他项目的 ' + esc(workspace) + ' 版对照。W 代表本机样张，未发送给模型。</p>' : ''}${rows.join('')}</section>`
    })
    .reverse()
    .join('')
  show(
    modalTitle('画面比对记录', intro) +
      '<div class="audit-log" role="region" aria-label="逐对比对详情" tabindex="0">' +
      body +
      '</div>',
    'report visual-report',
  )
}

function start() {
  if (pendingImage()) return
  if (!prefs.draft.trim() && !prefs.img) {
    $('#idea').focus()
    flash('先描述产品或添加参考图，也可以选择下方示例')
    return
  }
  const rowsData = projects
    .filter((p) => !p.trash)
    .map((p) => ['open:' + p.id, p.title, meta(p), p.symbol, false])
  if (network)
    rowsData.unshift([
      'live',
      prefs.brand ? '新建项目并沿用已有风格' : '新建项目并生成三种风格',
      prefs.img ? '首次生成会将需求和参考图发给所选引擎' : '使用当前需求创建独立项目',
      'WandSparkles',
      false,
    ])
  if (!rowsData.length) return flash('请在桌面端新建设计，或先恢复一个已有项目')
  rows(
    '开始探索',
    rowsData,
    network
      ? rowsData.length > 1
        ? '也可以从列表继续已有项目。'
        : '新项目保存在这台电脑上。'
      : '离线预览可打开已有项目。请在桌面端连接引擎后生成新设计。',
  )
}
function rulesPanel() {
  const s = state()
  show(
    modalTitle('项目规则', '用于后续生成、重画与全景检查。入口和按钮完整性始终检查。') +
      '<div id="design-status"></div>' +
      `<div class="checks">${rules.map((t, j) => `<label><span>${t}</span><input type="checkbox" ${initialRules[j].id !== 'no-emoji' ? 'disabled' : ''} ${s.rules[j] ? 'checked' : ''}></label>`).join('')}</div><div class="end">${btn('hide', '取消', 'soft')}${btn('applyrules', '应用规则', 'primary')}</div>`,
  )
  const status = $('#design-status')
  if (network) {
    const renderStatus = ({ design }) => {
      if (status?.isConnected && design)
        status.innerHTML =
          designStatus(design) +
          '<p class="muted">适用于' +
          design.roles.map(esc).join('、') +
          '。优先遵循你的需求和已选风格。</p>'
    }
    if (engines?.design) renderStatus(engines)
    else
      api('studio/status')
        .then(renderStatus)
        .catch(() => {})
  }
}
function forHome(which) {
  prefs.filter = which
  prefs.search = ''
  navOpen = false
  hide()
  if (page === 'home') home()
  else route('home')
}
function subnav() {
  navOpen = false
  root.classList.remove('side-active')
  $('#side')?.classList.remove('open')
}
/** @param {number|null} [desired] */
function changeRound(n, desired = null) {
  const s = stepNow()
  s.round = n
  s.mobileChoice =
    desired !== null ? desired : s.selected !== null && Math.floor(s.selected / 3) === n ? s.selected % 3 : 0
  hide()
  if (page !== 'study') route(pid())
  else study()
}
function sheet(sub, section) {
  show(modalTitle(sub) + section)
}
function clearFocus() {
  if (activeNode && page === 'board') {
    activeNode = ''
    $$('.node.active,.tree-item.active').forEach((el) => el.classList.remove('active'))
    $$('g.quiet').forEach((el) => el.classList.remove('quiet'))
  }
}
async function command(a) {
  const [x, t] = a.split(/:(.*)/s),
    s = state(),
    p = byId(t)
  if (
    network &&
    !activeEngine &&
    !(x === 'compose' && !current.live) &&
    ['live', 'auto', 'more', 'redraw', 'compose', 'repair-flow'].includes(x)
  ) {
    const labelMap = {
      live: '从新需求生成三种风格',
      auto: 'AI 自动选择剩余页面',
      more: '生成「' + stepNow().name + '」新方案',
      redraw: '单独重画当前方案',
      compose: '生成全景原型图',
      'repair-flow': '修复跨页联动',
    }
    requireEngineFor(labelMap[x] || '继续当前操作', () => command(a))
    return
  }
  switch (x) {
    case 'save-now':
      scheduleSave()
      recorder?.flush()
      break
    case 'hide':
      hide()
      clearFocus()
      break
    case 'filter':
      forHome(t)
      break
    case 'home':
      forHome('home')
      break
    case 'side':
      navOpen = !navOpen
      $('#side')?.classList.toggle('open', navOpen)
      break
    case 'open':
    case 'demo':
    case 'resume':
      if (!p) return
      if (p.trash) return flash('请先从回收站恢复项目')
      if (x === 'open') p.last = Date.now()
      if (p.live && !collection[t].variants.length && !states[t].notes.length) {
        if (workFor(p).stream) return route(p.id)
        current = p
        await visit('style')
        break
      }
      if (desktop && x === 'open' && ['board', 'gallery'].includes(states[t].lastView))
        route(t + '/' + states[t].lastView)
      else route(t)
      break
    case 'projects':
      rows(
        '切换项目',
        projects
          .filter((pr) => !pr.trash)
          .map((pr) => [
            'open:' + pr.id,
            pr.title,
            meta(pr),
            pr.id === 'habit' ? 'ChartNoAxesColumn' : pr.symbol,
            pr.id === pid(),
          ])
          .concat([['home', '返回项目空间', '', 'LayoutGrid']]),
      )
      break
    case 'fav':
      if (!p) return
      p.star = !p.star
      scheduleSave(p.id)
      drawCards()
      flash(p.star ? '已加入我的收藏' : '已取消收藏')
      break
    case 'manage':
      if (!p) return
      rows(p.title, [
        ['resume:' + p.id, '探索视觉和页面', collection[p.id].variants.length + ' 版', 'PanelsTopLeft'],
        ['trash:' + p.id, '移到回收站', '可从回收站恢复', 'Trash2'],
      ])
      break
    case 'trash':
    case 'restore':
      if (!p) return
      p.trash = x === 'trash'
      scheduleSave(p.id)
      hide()
      home()
      flash(p.trash ? '已移到回收站' : '已恢复至项目空间')
      break
    case 'view':
      prefs.view = t
      $$('.views button').forEach((el) => {
        let on = el.dataset.act === a
        el.classList.toggle('active', on)
        el.setAttribute('aria-pressed', String(on))
      })
      drawCards()
      break
    case 'clear':
      prefs.search = ''
      $('.search input').value = ''
      drawCards()
      break
    case 'sort':
      rows('排序方式', [
        ['order:0', '最近编辑', '按项目的实际修改时间排列', 'Clock3', !prefs.sort],
        ['order:1', '按名称', '按项目名称排序', 'ArrowDownUp', !!prefs.sort],
      ])
      break
    case 'order':
      prefs.sort = +t
      hide()
      home()
      break
    case 'fill':
      if (!p) return
      prefs.draft = p.desc
      $('#idea').value = p.desc
      $('#idea').focus()
      break
    case 'start':
      start()
      break
    case 'engine':
    case 'scan':
      await scan(x === 'engine')
      break
    case 'connect':
      await connect(t)
      break
    case 'custom':
      engineView('api')
      break
    case 'disconnect':
      await api('studio/disconnect', {})
      updateEngine(null)
      await scan()
      break
    case 'live':
      await liveStart()
      break
    case 'canceljob':
      hide()
      flash('已退出等待，已发出的模型请求可能仍在处理')
      break
    case 'visit':
      await visit(t)
      break
    case 'browse':
      browse(s.steps.first)
      break
    case 'siblings':
      browse(s.steps[stepNow().parent])
      break
    case 'delegate':
      reviewChoices()
      break
    case 'auto':
    case 'offline':
      await autoSelect(x === 'auto')
      break
    case 'compose':
      await compose()
      break
    case 'approve-board':
      await finishBoard(
        pendingBoard,
        $$('.corrections input:checked').map((el) => pendingBoard.changes[+el.value]),
      )
      break
    case 'fitall':
      zoom('all')
      break
    case 'restore-edit':
      restore(+t)
      break
    case 'account':
      sheet(
        '本机工作区',
        '<div class="account">' +
          avatar +
          '<b id="build-version">ProtoFlow Studio ' +
          esc(buildInfo.display) +
          '</b></div><p class="text">' +
          (desktop
            ? '项目、画板和预览进度保存在这台设备上。无需账号，没有云端同步。'
            : '本地预览仅在当前窗口保留编辑进度。关闭前可从画板导出 HTML。') +
          '</p>',
      )
      break
    case 'guide':
      rows(
        '体验 ProtoFlow Studio',
        [
          [
            'demo:habit',
            '体验内置打卡示例',
            '先选风格，再设计首屏，离线试选下级页面。',
            'GalleryHorizontalEnd',
          ],
          ['engine', '连接引擎', '使用这台电脑上的 Agent 或自定义 API', 'Monitor'],
        ],
        '已有样张可离线体验。在线生成、验证和 AI 选择会调用当前引擎。原始示例保持不变。',
      )
      break
    case 'style':
      rows('视觉方向', [
        ['stylemode:0', '自由探索', '同时比较三种不同的构图和视觉语言。', 'Shapes', !prefs.brand],
        [
          'stylemode:1',
          '沿用已有风格',
          '通过品牌描述或参考图约束视觉，比较布局。',
          'SwatchBook',
          prefs.brand,
        ],
      ])
      break
    case 'stylemode':
      prefs.brand = !!+t
      hide()
      $('.stylepick').innerHTML =
        i(prefs.brand ? 'SwatchBook' : 'Shapes', 17) +
        '<span>' +
        (prefs.brand ? '沿用已有风格' : '自由探索') +
        '</span>' +
        i('ChevronDown', 14)
      $('#idea').placeholder = prefs.brand
        ? '写下产品需求和品牌规范，或粘贴参考图…'
        : '描述你的产品、使用场景和关键操作，或粘贴参考图…'
      break
    case 'attach':
      file.value = ''
      file.click()
      break
    case 'discard':
      imageReads.delete(info())
      Object.assign(info(), { img: '', fileName: '' })
      showAttachment()
      if (info() !== prefs) markEdited()
      else scheduleSave()
      break
    case 'collapse':
      if (innerWidth <= 1000) {
        navOpen = !navOpen
        root.classList.toggle('side-active', navOpen)
      } else {
        collapsed = !collapsed
        root.classList.toggle('slim', collapsed)
        if (page === 'board') zoom('width')
      }
      break
    case 'study':
      hide()
      route(pid())
      break
    case 'board':
    case 'createboard':
      if (x === 'board' && activeGraph() && (s.graph || !selectedAt(s.steps.first))) route(pid() + '/board')
      else createBoard()
      break
    case 'next': {
      const t = stepNow()
      if ((t.round + 1) * 3 < series(t).variants.length) changeRound(t.round + 1)
      else if (!network) {
        command('rounds')
        flash('已看完这组样张，可以回看前面的轮次')
      } else if (isPrefetchingHere(t)) {
        await generate(t)
      } else if (activeEngine) {
        await generate(t)
      } else {
        requireEngineFor('生成「' + t.name + '」新方案', () => command('next'))
      }
      break
    }
    case 'more':
      hide()
      if (!requireEngineFor('重新生成「' + stepNow().name + '」方案', () => command('more'))) return
      await generate(stepNow())
      break
    case 'archive':
      showArchive()
      break
    case 'import-note': {
      const source = s.archivedNotes?.[+t]
      if (!source) return
      if (s.draft.trim() || s.img) return flash('请先处理本页草稿')
      s.draft = source.text || ''
      s.img = source.img || ''
      s.fileName = ''
      hide()
      study()
      markEdited()
      break
    }
    case 'confirm-redraw':
      hide()
      await startRedraw(+t, true)
      break
    case 'redraw':
      await startRedraw(+t)
      break
    case 'stop-stream': {
      if (isStreamingHere()) {
        const cur = workFor().stream
        workFor().stream = null
        if (cur.noteId) {
          const note = ensureNoteIds(s).find((m) => m.id === cur.noteId)
          if (note && note.status === 'generating') note.status = 'cancelled'
          scheduleSave()
        }
        workFor().prefetch = false
        finishRequest(current, cur)
        cancelActiveRequest(cur)
        study()
        flash('已停止生成')
      } else if (workFor().redraw) {
        const cur = workFor().redraw
        workFor().redraw = null
        cancelActiveRequest(cur)
        study()
        flash('已停止单卡重画')
      }
      break
    }
    case 'toggle-prefetch':
      if (!workFor().prefetch) return
      workFor().prefetch = false
      cancelPrefetch()
      refreshPrefetchControls()
      flash('已关闭自动预备')
      break
    case 'gallery':
      route(pid() + '/gallery')
      break
    case 'goto':
      changeRound(Math.floor(+t / 3), +t % 3)
      break
    case 'switch':
      stepNow().mobileChoice = +t
      study()
      break
    case 'rounds':
      rows(
        '探索轮次',
        bundle()
          .variants.filter((d, n) => n % 3 === 0)
          .map((d, n) => [
            'round:' + n,
            '第 ' + (n + 1) + ' 轮',
            bundle()
              .variants.slice(n * 3, n * 3 + 3)
              .map((c) => caption(c))
              .join(' · '),
            'Layers',
            stepNow().round === n,
          ]),
      )
      break
    case 'round':
      changeRound(+t)
      break
    case 'review':
      reviews()
      break
    case 'palette':
    case 'enlarge':
      detail(+t, x === 'palette' ? 'palette' : 'screen')
      break
    case 'enlarge-stream': {
      const ready = workFor().stream?.cards?.[t]
      if (!ready) break
      const c = ready.card
      const v = ready.visual
      const spec = v
        ? [
            ['画布', 'canvas'],
            ['内容底色', 'surface'],
            ['主要文字', 'ink'],
            ['主色', 'primary'],
            ['按钮文字', 'onPrimary'],
            ['点缀色', 'accent'],
          ]
            .map(
              ([label, key]) =>
                `<div><span style="background:${v[key]}"></span><div>${label}<small>${v[key]}</small></div></div>`,
            )
            .join('')
        : ''
      show(
        modalTitle(v?.name ? v.name.replace(/风$/, '') : c.title, '方案 ' + t + '　·　已就绪预览') +
          `<div class="inspect"><div class="phone-full"><span class="screen">${frame(c.htmlFragment, c.title)}</span></div>
 <div class="inspect-side"><div class="why"><h3>${esc(c.title)}</h3><p>${esc(c.designRationale || '')
   .replaceAll('；', '，')
   .replaceAll('：', '，')}</p>${spec ? '<div class="palette">' + spec + '</div>' : ''}</div>
 <div class="choosebar">${btn('hide', '关闭预览', 'outline')}</div></div></div>`,
        'large-modal detail',
      )
      break
    }
    case 'prev':
      detail(viewing - 1, mode)
      break
    case 'advance':
      detail(viewing + 1, mode)
      break
    case 'pick':
    case 'confirm':
      await pick(+t, x === 'confirm')
      break
    case 'rules':
      rulesPanel()
      break
    case 'applyrules':
      const flags = projectRules($$('.checks input', modal).map((c) => c.checked)).map((r) => r.enabled)
      if (flags.some((v, i) => v !== s.rules[i])) {
        cancelPrefetch()
        s.rules = flags
        markEdited()
      }
      hide()
      $('.rule-count').textContent = s.rules.filter(Boolean).length
      flash('已应用项目规则')
      break
    case 'send':
      if (pendingImage()) return
      if (s.draft.trim() || s.img) {
        const target = stepNow()
        const note = {
          id: 'note-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          stepId: target.id,
          stepName: target.name,
          text: s.draft.trim(),
          img: s.img,
          status: network ? 'pending' : 'offline',
          at: Date.now(),
        }
        ensureNoteIds(s).push(note)
        s.draft = ''
        s.img = ''
        s.fileName = ''
        cancelPrefetch()
        markEdited()
        await applyChatNote(note.id, target.id)
        $('#note')?.focus()
      }
      break
    case 'retry-note':
      await applyChatNote(t, stepNow().id)
      break
    case 'remove-note':
      if (workFor().stream?.noteId === t) await stopRunningJob()
      if (s !== state()) return
      s.notes = ensureNoteIds(s).filter((m) => m.id !== t)
      cancelPrefetch()
      markEdited()
      study()
      flash('已移除该条要求')
      break

    case 'node':
      subnav()
      inspectNode(t)
      break
    case 'lane':
      subnav()
      focusLane(+t)
      break
    case 'zoomout':
      zoom(z - 0.1)
      break
    case 'zoomin':
      zoom(z + 0.1)
      break
    case 'fit':
      zoom('width')
      break
    case 'fitlane':
      zoom('lane')
      break
    case 'hand':
      hand = !hand
      if (s.viewport) s.viewport.hand = hand
      $('.pan').classList.toggle('hand', hand)
      $('.zoomdock .hand').setAttribute('aria-pressed', String(hand))
      break
    case 'lock':
      if (locks.has(t)) locks.delete(t)
      else locks.add(t)
      s.locked = Array.from(locks)
      markEdited()
      const element = document.getElementById(t)
      if (element) element.innerHTML = laneHeading(board.lanes[lanePos(t)])
      $('.outline-tree').innerHTML = tree()
      flash(locks.has(t) ? '已锁定本条链路，不能修改单页' : '已解锁这条链路')
      break
    case 'version':
      versions()
      break
    case 'checks':
      checkGraph()
      break
    case 'repair-flow':
      await repairFlow()
      break
    case 'play':
      play()
      break
    case 'export':
      if (state().consistency?.stale) flash('页面已修改，本次只导出跳转。重新生成并实测后可导出联动。')
      exportBoard()
      break
  }
}
const imageReads = new WeakMap()
function pendingImage() {
  if (!imageReads.has(info())) return false
  flash('正在读取参考图，请稍后重试')
  return true
}
async function attach(f) {
  if (!f) return
  const obj = info(),
    step = obj.at,
    request = Symbol()
  imageReads.set(obj, request)
  const active = () => imageReads.get(obj) === request && obj === info() && obj.at === step
  try {
    if (!network || !f.size || f.size > inputLimits.imageBytes) {
      flash(network ? imageLimitText : '请在桌面端添加参考图')
      return
    }
    const bytes = new Uint8Array(await f.arrayBuffer())
    if (!active()) return
    const issue = imageProblem(bytes, f.type)
    if (issue) return flash(issue)
    const decoded = await createImageBitmap(f)
    const tooLarge =
      decoded.width * decoded.height > inputLimits.pixels ||
      Math.max(decoded.width, decoded.height) > inputLimits.side
    decoded.close()
    if (tooLarge) {
      if (active()) flash(imageLimitText)
      return
    }
    const src = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error())
      reader.readAsDataURL(f)
    })
    if (!active()) return
    obj.img = src
    obj.fileName = f.name
    showAttachment()
    if (obj !== prefs) markEdited()
    else scheduleSave()
  } catch {
    if (active()) flash(invalidImage)
  } finally {
    if (imageReads.get(obj) === request) imageReads.delete(obj)
  }
}
file.onchange = () => attach(file.files[0])
root.oninput = (e) => {
  const el = e.target
  if (el.id === 'idea' || el.id === 'note') {
    info().draft = el.value
    if (el.id === 'note') markEdited()
    if (el.id === 'note') $('.send').disabled = !el.value.trim() && !info().img
  }
  if (el.type === 'search') {
    prefs.search = el.value
    drawCards()
  }
}
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return
  if (modal.open) {
    if (modal.querySelector('.detailtabs') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      detail(viewing + (e.key === 'ArrowRight' ? 1 : -1), mode)
    }
    return
  }
  if (e.key === 'Escape') {
    subnav()
    clearFocus()
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && $('.search input')) {
    e.preventDefault()
    $('.search input').focus()
  }
  if (!(e.target instanceof HTMLElement)) return
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.id === 'idea') start()
  if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'note') {
    e.preventDefault()
    command('send')
  }
})
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return
  const hit = e.target.closest('[data-act]')
  if (hit instanceof HTMLElement && !hit.matches(':disabled') && hit.dataset.act)
    command(hit.dataset.act)
      .catch(fail)
      .finally(() => scheduleSave())
})
document.addEventListener('paste', (e) => {
  if (modal.open || !$('[data-drop]')) return
  if (e.clipboardData?.files.length) {
    e.preventDefault()
    attach(e.clipboardData.files[0])
  }
})
root.addEventListener('dragover', (e) => {
  if ($('[data-drop]') && e.dataTransfer.types.includes('Files')) {
    e.preventDefault()
    $('[data-drop]').classList.add('drag')
  }
})
root.addEventListener('dragleave', (e) => $('[data-drop]')?.classList.remove('drag'))
root.addEventListener('drop', (e) => {
  e.preventDefault()
  if ($('[data-drop]')) {
    $('[data-drop]').classList.remove('drag')
    attach(e.dataTransfer?.files[0])
  }
})
modal.oncancel = (e) => {
  e.preventDefault()
  hide()
  clearFocus()
}
modal.addEventListener('click', (e) => {
  if (e.target !== modal) return
  const b = modal.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) {
    hide()
    clearFocus()
  }
})
let resize
window.addEventListener('resize', () => {
  cancelAnimationFrame(resize)
  resize = requestAnimationFrame(() => {
    if (page === 'board' && !desktop) zoom('width')
  })
})
// Resume an interrupted review in the same tab. Keep engine credentials, the
// prompt drafts and reference files out of the browser cache.
function remember() {
  if (desktop) return
  const s = state()
  if (!s || current.live || !network) return
  const { steps, at, graph, edits, locked, snapshots, summary, consistency } = s
  if (Object.values(steps).some((t) => t.remote)) return
  const save = { steps, at, graph, edits, locked, snapshots, summary, consistency }
  try {
    sessionStorage.setItem('studio:v2:' + pid(), JSON.stringify(save))
  } catch {
    try {
      sessionStorage.setItem('studio:v2:' + pid(), JSON.stringify({ ...save, snapshots: [] }))
    } catch {}
  }
}
function resume() {
  if (!network) return
  for (const p of projects)
    try {
      const saved = JSON.parse(sessionStorage.getItem('studio:v2:' + p.id) || 'null')
      if (!saved || !saved.steps?.[saved.at]) continue
      const src = collection[p.id]
      const max = collection[p.id + '-locked']?.variants.length || src.variants.length
      if (
        Object.values(saved.steps).some((n) => {
          const count =
            n.id === 'style'
              ? src.variants.length
              : n.id === 'first'
                ? max
                : collection[n.entry]?.variants.length
          return (
            (!count && n.selected !== null) ||
            n.round * 3 >= count ||
            (n.selected !== null && n.selected >= count)
          )
        })
      )
        continue
      saved.rules = projectRules(saved.rules).map((r) => r.enabled)
      Object.assign(states[p.id], saved)
      for (const g of [saved.graph, ...saved.snapshots.map((s) => s.graph)]) {
        for (const n of g?.nodes || []) if (n.htmlFragment) fragments[n.id] = n.htmlFragment
      }
    } catch {}
}
function restoreDesktop() {
  if (!desktop) return
  const result = desktop.load()
  if (!result?.ok) throw Error('无法读取工作区')
  const { entries, view, warnings, legacy, unfinished, isolated = [] } = result.data
  for (const json of entries) {
    try {
      const { project: p, state: s, first, markup } = decodeProject(json)
      if (p.live) {
        const title = projectTitle(p.desc || '', p.title)
        if (title !== p.title) {
          for (const lane of s.graph?.lanes || []) if (lane.title === p.title) lane.title = title
          p.title = title
        }
        projects.unshift(p)
      } else {
        const sample = byId(p.id)
        if (!sample) throw Error('示例已移除')
        Object.assign(sample, p)
      }
      s.rules = projectRules(s.rules).map((r) => r.enabled)
      states[p.id] = s
      ensureNoteIds(s)
      archiveOrphans(s)
      collection[p.id] = first
      let completedRound
      if (s.pending) {
        const step = s.steps[s.pending.step]
        const done = unfinished.find((r) => r.key === p.source)
        if (done && step && acceptedRound(done.round)) {
          const bucket = step.id === 'style' ? collection : s.series
          const key = step.id === 'style' ? p.id : step.id
          const target = bucket[key] || { variants: [], reviews: [] }
          if (!target.variants.some((v) => v.ref?.startsWith(done.round.id + ':'))) {
            bucket[key] = appendRound(target, done.round)
            step.round = bucket[key].variants.length / 3 - 1
          }
          completedRound = Math.floor(
            bucket[key].variants.findIndex((v) => v.ref?.startsWith(done.round.id + ':')) / 3,
          )
        }
        setTimeout(() => scheduleSave(p.id), 0)
        if (!done || !acceptedRound(done.round))
          setTimeout(() => flash('上次生成中断，已恢复已完成的设计。连接引擎后可以重试。'), 350)
      }
      if (settleNotes(s, completedRound)) setTimeout(() => scheduleSave(p.id), 0)
      delete s.pending
      for (const [id, html] of Object.entries(markup)) fragments[id] = html
      collection[p.id].reviewStates = collection[p.id].reviewStates?.map((status) =>
        status === 'pending' ? 'failed' : status,
      )
      const style = s.steps.style
      if (style.selected !== null && !eligibleStyle(p, collection[p.id], Math.floor(style.selected / 3))) {
        style.selected = null
        visitStep(s, 'style')
        setTimeout(() => scheduleSave(p.id), 0)
      }
    } catch {
      warnings.push('项目')
    }
  }
  for (const old of legacy) {
    try {
      const id = 'live' + Date.now() + projects.length
      collection[id] = old.rounds.reduce(appendRound, { variants: [], reviews: [] })
      projects.push({
        id,
        title: String(old.title).replace(/ · 视觉方向$/, ''),
        desc: old.brief?.split('\n')[0] || old.title,
        brand: !!old.brand,
        live: true,
        source: old.key,
        symbol: 'FolderClosed',
      })
      states[id] = freshState()
      setTimeout(() => scheduleSave(id), 0)
    } catch {
      warnings.push(old.key)
    }
  }
  const viewData = view && JSON.parse(view)
  if (viewData) {
    const { order, route, home } = viewData
    if (Array.isArray(order)) projects.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    Object.assign(prefs, home, { engine: '连接' })
    delete prefs.prefetch
    collapsed = !!viewData.collapsed
    if (typeof route === 'string' && byId(route.split('/')[0])) history.replaceState(null, '', '#' + route)
  }
  recorder = autosaver(
    desktop,
    (pending) => {
      captureEditor?.()
      const entries = []
      for (const id of pending) {
        const p = byId(id)
        if (!p || (p.live && !p.source)) continue
        entries.push([id, encodeProject(p, states[id], collection[id], fragments)])
      }
      const { filter, sort, view, search, draft, img, fileName, brand } = prefs
      const route = page === 'home' ? 'home' : pid() + (page === 'study' ? '' : '/' + page)
      return {
        entries,
        view: JSON.stringify({
          order: projects.map((p) => p.id),
          route,
          collapsed,
          home: { filter, sort, view, search, draft, img, fileName, brand },
        }),
      }
    },
    (message, error = false) => {
      for (const el of $$('.save-state')) {
        $('span', el).textContent = message
        el.title = error ? message : message + '，点击立即保存'
        el.classList.toggle('failed', error)
      }
      if (error) flash('本机保存失败，请检查可用空间后重试')
    },
  )
  document.addEventListener('input', () => scheduleSave())
  window.addEventListener('beforeunload', (event) => {
    cancelPrefetch()
    scheduleSave()
    if (!recorder.flush()) {
      event.preventDefault()
      event.returnValue = false
    }
  })
  if (isolated.length)
    setTimeout(
      () =>
        show(
          modalTitle(
            '部分存档已隔离',
            '以下目录的记录损坏、版本不兼容或项目编号冲突。已保留原件，其他项目可以正常使用。',
          ) +
            '<p>' +
            isolated.map(esc).join('<br>') +
            '</p><p>请先退出并备份整个 workspace，在副本中核对 project.json、studio.json 和 .previous。不要用其他项目覆盖。</p><div class="end">' +
            btn('hide', '查看其他项目', 'primary') +
            '</div>',
        ),
      0,
    )
  else if (warnings.length) setTimeout(() => flash('已尝试从上一份快照恢复，无法读取的项目已保留在本机'), 250)
}
if (runtime === 'desktop') {
  try {
    restoreDesktop()
  } catch {
    root.textContent = '工作区读取失败。请检查本机目录权限后重新打开，原文件已保留。'
    throw Error('本地工作区未打开')
  }
} else resume()
window.addEventListener('pagehide', () => {
  cancelPrefetch()
  remember()
})
for (const ev of ['pointerdown', 'keydown', 'input'])
  document.addEventListener(
    ev,
    () => {
      if (idleTimer) schedulePrefetch()
    },
    { passive: true },
  )
if (network)
  api('studio/status')
    .then((r) => {
      if (!activeEngine) updateEngine(r.settings.defaultAdapter, r.connectionId)
    })
    .catch(() => {})

locate()
