import { StartingPoint, VisualInfo } from './Visual'
import { activeVisual, boardVisual } from '../../shared/visual'
import { Reshape } from './Reshape'
import { Board, ExportDialog } from './Board'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  GitFork,
  Layers,
  PanelsTopLeft,
  ArrowUp,
  PanelLeft,
  ImagePlus,
  Plus,
  Check,
  ChevronDown,
  ShieldCheck,
  Sparkles,
  LoaderCircle,
  MessagesSquare,
  ScanLine,
} from 'lucide-react'
import { Engines, Modal } from './Settings'
import { Explore, type Send } from './Explore'
import { api } from './api'
import { demo } from '../../shared/example'
import { busy, type Project } from '../../shared/project'
import type { Doctor } from '../../shared/contracts'
import './style.css'
function App() {
  const [info, update] = useState<Doctor>(),
    [p, set] = useState<Project>(demo),
    [menu, open] = useState(''),
    [list, all] = useState<Project[]>([]),
    [sidebar, toggle] = useState(window.innerWidth > 960),
    [error, fail] = useState(''),
    [mode, view] = useState('explore')
  const [selected, focus] = useState('')
  const [name, title] = useState(''),
    [brief, write] = useState(''),
    [brand, setBrand] = useState(false),
    [text, say] = useState(''),
    [rule, add] = useState('')
  const input = useRef<HTMLInputElement>(null),
    chat = useRef<HTMLDivElement>(null)
  const example = p.id === 'demo',
    loading = busy(p)
  const visual = mode === 'board' ? boardVisual(p) : activeVisual(p)
  const refresh = async () => all(await api('projects'))
  function select(project: Project) {
    set(project)
    open('')
    focus(
      project.proposal?.targetNodeId ||
        project.rounds.filter((r) => r.nodeId && r.version === project.graph?.version).at(-1)?.nodeId ||
        '',
    )
    const url = new URL(location.href)
    if (url.searchParams.get('project') !== project.id) url.searchParams.delete('view')
    view(project.graph && url.searchParams.get('view') !== 'directions' ? 'board' : 'explore')
    say('')
    fail('')
    localStorage.setItem('current', project.id)
    if (url.searchParams.has('project')) {
      url.searchParams.set('project', project.id)
      history.replaceState(null, '', url)
    }
  }
  useEffect(() => {
    refresh().catch((e) => fail(e.message))
    const requested = new URLSearchParams(location.search).get('project')
    const id = requested && /^[a-f0-9-]{36}$/.test(requested) ? requested : localStorage.getItem('current')
    if (id && id !== 'demo')
      api('projects/' + id)
        .then(select)
        .catch(() => {})
  }, [])
  useEffect(() => {
    if (example) return
    let seq = 0,
      live = true
    const stream = new EventSource('/api/projects/' + p.id + '/events')
    stream.onmessage = async (e) => {
      const event = JSON.parse(e.data)
      if (event.type === 'graph.updated' && event.detail && live) view('board')
      const n = ++seq
      try {
        const state = await api<Project>('projects/' + p.id)
        if (live && n === seq) {
          set(state)
          if (
            state.graph &&
            state.job?.type === '全景编排' &&
            state.job.status === 'done' &&
            JSON.parse(e.data).type === 'job.done'
          )
            view('board')
        }
      } catch (e) {
        if (live) fail(String(e))
      }
    }
    return () => {
      live = false
      stream.close()
    }
  }, [p.id])
  useEffect(() => {
    chat.current?.scrollTo(0, chat.current.scrollHeight)
  }, [p.id, p.messages.length, p.refs.length])
  async function create(example: boolean, generate: boolean) {
    const created = await api<Project>('projects', {
      name: example ? demo.name : name,
      brief: example ? demo.messages[0].text : brief,
      example,
      brand: !example && brand,
    })
    select(created)
    refresh()
    title('')
    write('')
    setBrand(false)
    if (generate) await api('projects/' + created.id + '/explore/generate', {})
    return created
  }
  const send: Send = async (path, data = {}, method) => {
    try {
      fail('')
      const id = example ? (await create(true, false)).id : p.id
      await api('projects/' + id + '/' + path, data, method)
      return true
    } catch (e) {
      fail(String(e))
      return false
    }
  }
  async function upload(file?: File, target = '') {
    if (!file) return
    const data = new FormData()
    data.append('file', file)
    data.append('target', target)
    await send('references', data)
  }
  async function submit() {
    if (text.trim() && (await send('chat', { text }))) say('')
  }
  return (
    <div
      className="app"
      onPaste={(e) => {
        if (e.clipboardData.files[0]) {
          e.preventDefault()
          upload(e.clipboardData.files[0])
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        upload(e.dataTransfer.files[0])
      }}
    >
      <header className="top row">
        <div className="brand row">
          <span className="logo">
            <GitFork />
          </span>
          ProtoFlow
        </div>
        <button className="icon project" onClick={() => open('projects')}>
          <span className="truncate">{p.name}</span>
          {example && <small>示例</small>}
          <ChevronDown />
        </button>
        <button className="icon" title="新建项目" aria-label="新建项目" onClick={() => open('new')}>
          <Plus />
        </button>
        <nav className="row">
          <button className={mode === 'explore' ? 'on' : ''} onClick={() => view('explore')}>
            <PanelsTopLeft />
            探索模式
          </button>
          <button
            className={mode === 'board' ? 'on' : ''}
            onClick={() => (p.graph ? view('board') : open('panorama'))}
          >
            <Layers />
            全景画板
          </button>
        </nav>
        <div className="grow" />
        <Engines info={info} update={update} />
        {mode === 'explore' ? (
          <button
            className="primary"
            disabled={loading}
            onClick={() => (p.graph ? open('panorama') : send('panorama/generate'))}
          >
            <ScanLine />
            立即生成全景图
          </button>
        ) : (
          <button className="primary" onClick={() => open('export')}>
            导出 PNG / HTML
          </button>
        )}
      </header>
      <main className="work">
        {sidebar ? (
          <aside className="side">
            <div className="row">
              <MessagesSquare />
              <strong className="grow">设计对话</strong>
              <button className="icon" title="收起" onClick={() => toggle(false)}>
                <PanelLeft />
              </button>
            </div>
            {visual && (
              <div className="project-visual">
                <small>{mode === 'board' ? '画板风格' : '已选风格'}</small>
                <VisualInfo compact visual={visual} />
              </div>
            )}
            <section className="rules">
              <div className="row">
                <ShieldCheck />
                全局规则
                <button className="icon" title="添加规则" onClick={() => open('rule')}>
                  <Plus />
                </button>
              </div>
              <div className="row flex-wrap">
                {p.rules.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={r.enabled}
                    className={r.enabled ? 'pill active' : 'pill'}
                    onClick={() => send('rules', { id: r.id }, 'PATCH')}
                  >
                    {r.enabled && <Check />}
                    {r.label}
                  </button>
                ))}
              </div>
            </section>
            <div className="chat" ref={chat}>
              {p.messages.map((m, i) => (
                <div key={i} className={m.from}>
                  {m.from === 'agent' && (
                    <div className="row mb-2">
                      <Sparkles />
                      设计助手
                    </div>
                  )}
                  <p>{m.text}</p>
                  {m.target && p.graph?.nodes.some((n) => n.id === m.target) && (
                    <button
                      className="mt-2"
                      onClick={() => {
                        view('board')
                        focus(m.target!)
                      }}
                    >
                      打开相关页面
                    </button>
                  )}
                  {m.suggestions
                    ?.filter((s) => !p.rules.some((r) => r.label === s))
                    .map((s, i) => (
                      <button
                        key={i}
                        className="mt-2 text-wrap"
                        onClick={() => send('rules', { label: s }, 'PATCH')}
                      >
                        加入规则 · {s}
                      </button>
                    ))}
                </div>
              ))}
              <div className="row flex-wrap">
                {p.refs.map((r) => (
                  <a
                    key={r.id}
                    title={r.summary}
                    target="_blank"
                    rel="noreferrer"
                    href={'/api/projects/' + p.id + '/references/' + r.id}
                  >
                    <img width="66" src={'/api/projects/' + p.id + '/references/' + r.id} />
                  </a>
                ))}
              </div>
            </div>
            {p.job && (
              <details className={'progress ' + p.job.status}>
                <summary>
                  {loading && <LoaderCircle className="animate-spin inline mr-2" />}
                  {p.job.type} ·{' '}
                  {
                    {
                      queued: '排队中',
                      running: '进行中',
                      done: '已完成',
                      waiting: '等待选择',
                      error: '未完成',
                    }[p.job.status]
                  }
                </summary>
                {p.job.steps.slice(-10).map((s, i) => (
                  <small key={i}>{s}</small>
                ))}
              </details>
            )}
            {!!p.queued && <small>已排队 {p.queued} 条补充，将用于后续生成</small>}
            {loading && <small className="truncate">{p.job?.steps.at(-1)}</small>}
            {p.job?.status === 'error' && <p className="error">{p.job.steps.at(-1)}</p>}
            {example && (
              <button className="start" onClick={() => open('new')}>
                <Plus />
                新建我的项目
              </button>
            )}
            <div className="composer">
              <textarea
                placeholder="补充需求，或粘贴参考图…"
                value={text}
                onChange={(e) => say(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
              <div className="row">
                <input
                  hidden
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  ref={input}
                  onChange={(e) => {
                    upload(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <button className="icon" onClick={() => input.current?.click()}>
                  <ImagePlus />
                  参考图
                </button>
                <span className="grow" />
                <button aria-label="发送" className="primary" disabled={!text.trim()} onClick={submit}>
                  <ArrowUp />
                </button>
              </div>
            </div>
          </aside>
        ) : (
          <button className="absolute left-2 top-2 z-10" onClick={() => toggle(true)}>
            <PanelLeft />
          </button>
        )}
        <section className="canvas">
          {mode === 'explore' && <Explore p={p} key={p.id} send={send} />}
          {mode === 'board' && p.graph && <Board p={p} send={send} selected={selected} focus={focus} />}
        </section>
        {mode === 'board' && selected && p.graph?.nodes.some((n) => n.id === selected) && (
          <Reshape key={selected} id={selected} p={p} send={send} upload={upload} close={() => focus('')} />
        )}
      </main>
      {menu === 'panorama' && (
        <Modal title="生成全景画板" close={() => open('')}>
          <p>
            {p.graph
              ? '保留已锁定链路，重新生成其余页面。当前版本可从快照恢复。'
              : '根据当前需求与已选方案展开全部链路。'}
          </p>
          <button
            disabled={loading}
            className="primary mt-4"
            onClick={async () => {
              open('')
              focus('')
              await send('panorama/generate')
            }}
          >
            生成全景图
          </button>
        </Modal>
      )}
      {menu === 'export' && p.graph && <ExportDialog p={p} close={() => open('')} />}
      {menu === 'new' && (
        <Modal close={() => open('')} title="新建项目">
          <label>
            项目名称
            <input
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => title(e.target.value)}
              placeholder="例如，城市漫游手册"
            />
          </label>
          <label>
            设计需求
            <textarea
              value={brief}
              onChange={(e) => write(e.target.value)}
              placeholder={
                brand
                  ? '说明已有品牌、视觉规范和业务需求。也可以在创建后提供参考图。'
                  : '谁在什么场景下，需要完成什么任务？'
              }
            />
          </label>
          <StartingPoint brand={brand} onChange={setBrand} />
          <div className="row justify-end">
            {[false, true].map((g) => (
              <button
                key={String(g)}
                disabled={!name.trim() || !brief.trim()}
                className={g ? 'primary' : ''}
                onClick={() => create(false, g).catch((e) => fail(e.message))}
              >
                {g ? '创建并生成 3 版' : '先添加参考图'}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {menu === 'projects' && (
        <Modal close={() => open('')} title="切换项目">
          <div className="grid gap-2">
            <button onClick={() => open('new')}>
              <Plus />
              新建项目
            </button>
            <button onClick={() => select(demo)}>习惯打卡 App · 示例</button>
            {list.map((v) => (
              <button key={v.id} onClick={async () => select(await api('projects/' + v.id))}>
                {v.name}
                <small>{new Date(v.createdAt).toLocaleString()}</small>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {menu === 'rule' && (
        <Modal close={() => open('')} title="添加全局规则">
          <input
            value={rule}
            onChange={(e) => add(e.target.value)}
            placeholder="例如，聊天页使用左右头像气泡"
          />
          <button
            className="primary"
            disabled={!rule.trim()}
            onClick={async () => {
              if (await send('rules', { label: rule }, 'PATCH')) {
                open('')
                add('')
              }
            }}
          >
            添加
          </button>
        </Modal>
      )}
      {error && (
        <button className="toast" onClick={() => fail('')}>
          {error} ×
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
