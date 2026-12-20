import { useEffect, useRef, useState } from 'react'
import {
  LockKeyhole,
  LockKeyholeOpen,
  Maximize,
  Minus,
  Plus,
  Download,
  ShieldCheck,
  Undo2,
} from 'lucide-react'
import { layout, short, W, H } from '../../shared/layout'
import { busy, type Project } from '../../shared/project'
import { lint } from '../../shared/lint'
import { Modal } from './Settings'
import { Preview } from './Preview'
import type { Send } from './Explore'
export function ExportDialog({ p, close }: { p: Project; close: () => void }) {
  const [lane, choose] = useState(''),
    [note, set] = useState(''),
    [running, wait] = useState(false)
  async function save(format: string) {
    set('')
    wait(true)
    try {
      const r = await fetch('/api/projects/' + p.id + '/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, laneId: lane }),
      })
      if (!r.ok) throw Error((await r.json()).error)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download =
        p.name +
        '-v' +
        p.graph!.version +
        (lane ? '-' + p.graph!.lanes.find((l) => l.id === lane)?.title : '') +
        '.' +
        format
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      set('已开始下载')
    } catch (e) {
      set(String(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="导出画板" close={close}>
      <select className="w-full" value={lane} onChange={(e) => choose(e.target.value)}>
        <option value="">完整全景图</option>
        {p.graph!.lanes.map((l) => (
          <option key={l.id} value={l.id}>
            {l.title}
          </option>
        ))}
      </select>
      <div className="row mt-4">
        <button className="primary" disabled={running} onClick={() => save('png')}>
          <Download />
          高清 PNG · 2×
        </button>
        <button disabled={running} onClick={() => save('html')}>
          离线 HTML
        </button>
      </div>
      <p className="mt-2">{running ? '正在导出…' : note}</p>
    </Modal>
  )
}
export function Board({
  p,
  send,
  selected,
  focus,
}: {
  p: Project
  send: Send
  selected: string
  focus: (s: string) => void
}) {
  const g = p.graph!,
    grid = layout(g),
    issues = lint(g, p.rules),
    loading = busy(p)
  const [scale, zoom] = useState(0.6),
    [menu, open] = useState(''),
    [version, set] = useState(0)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<number[]>([])
  function fit() {
    zoom(Math.max(0.12, Math.min(1, ((viewport.current?.clientWidth || 980) - 28) / grid.width)))
  }
  useEffect(fit, [grid.width])
  useEffect(() => {
    if (!selected) return
    const b = grid.boxes.find((v) => v.n.id === selected),
      el = viewport.current
    if (el && b)
      el.scrollTo({ top: (b.y - 80) * scale, left: Math.max(0, b.x * scale - 80), behavior: 'smooth' })
  }, [selected])
  const change = (v: number) => {
    set(v)
    open('restore')
  }
  return (
    <div className="board">
      <div className="row boardbar">
        <select
          aria-label="历史快照"
          value={g.version}
          disabled={loading}
          onChange={(e) => change(Number(e.target.value))}
        >
          {[...p.versions].reverse().map((v) => (
            <option key={v} value={v}>
              版本 v{v}
            </option>
          ))}
        </select>
        <button
          className="icon"
          title="撤回上一版本"
          disabled={loading || g.version <= 1}
          onClick={() => change(g.version - 1)}
        >
          <Undo2 />
        </button>
        <button onClick={() => open('lint')}>
          <ShieldCheck />
          规范体检 · {issues.length}
        </button>
        <small className="grow">
          {g.lanes.length} 条链路 · {g.nodes.length} 个页面
        </small>
        <button className="icon" title="缩小" onClick={() => zoom(Math.max(0.1, scale - 0.1))}>
          <Minus />
        </button>
        {Math.round(100 * scale)}%
        <button className="icon" title="放大" onClick={() => zoom(Math.min(2, scale + 0.1))}>
          <Plus />
        </button>
        <button className="icon" title="适应宽度" onClick={fit}>
          <Maximize />
        </button>
      </div>
      <div
        ref={viewport}
        className="stage"
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button')) return
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          drag.current = [e.clientX + el.scrollLeft, e.clientY + el.scrollTop]
        }}
        onPointerMove={(e) => {
          if (drag.current.length)
            e.currentTarget.scrollTo(drag.current[0] - e.clientX, drag.current[1] - e.clientY)
        }}
        onLostPointerCapture={() => (drag.current = [])}
      >
        <div style={{ width: grid.width * scale, height: grid.height * scale, overflow: 'hidden' }}>
          <div
            className="sheet"
            style={{ width: grid.width, height: grid.height, transform: 'scale(' + scale + ')' }}
          >
            {grid.lanes.map((l) => (
              <section className="lane" key={l.id} style={{ top: l.top, height: l.height }}>
                <span>{l.code}</span>
                {l.title}
                <button
                  disabled={loading}
                  className={'ml-5 ' + (l.locked ? 'active' : '')}
                  onClick={() =>
                    send('lanes/' + encodeURIComponent(l.id) + '/lock', { locked: !l.locked }, 'PATCH')
                  }
                >
                  {l.locked ? (
                    <>
                      <LockKeyhole />
                      已锁定
                    </>
                  ) : (
                    <>
                      <LockKeyholeOpen />
                      锁定链路
                    </>
                  )}
                </button>
              </section>
            ))}
            <svg width={grid.width} height={grid.height} className="absolute pointer-events-none">
              <defs>
                <marker id="tip" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
                  <path d="M0 0L6 3L0 6Z" fill="#dc684a" />
                </marker>
              </defs>
              {grid.routes.map((r) => (
                <g
                  key={r.edge.id}
                  opacity={!selected || [r.edge.fromNodeId, r.edge.toNodeId].includes(selected) ? 1 : 0.15}
                >
                  <path d={r.d} stroke="#dc684a" strokeWidth="2" fill="none" markerEnd="url(#tip)" />
                  <text x={r.labelX} y={r.labelY} fill="#ad482f" fontSize="13" textAnchor="middle">
                    {short(r.edge.label)}
                  </text>
                </g>
              ))}
            </svg>
            {grid.boxes.map(({ x, y, n }) => (
              <button
                key={n.id}
                data-node={n.id}
                className={'page-node ' + (selected === n.id ? 'highlight' : '')}
                style={{ left: x, top: y, width: W, height: H }}
                onClick={() => focus(n.id)}
              >
                <b>
                  {n.code}　{n.title}
                </b>
                <Preview html={n.htmlFragment} title={n.title} />
              </button>
            ))}
          </div>
        </div>
      </div>
      {menu === 'restore' && (
        <Modal title={'恢复到 v' + version + '？'} close={() => open('')}>
          <p>页面、连线与锁定状态会一起恢复。当前版本仍可从快照找回。</p>
          <button
            className="primary mt-4"
            onClick={async () => {
              if (await send('snapshots/' + version + '/restore')) {
                focus('')
                open('')
              }
            }}
          >
            恢复快照
          </button>
        </Modal>
      )}
      {menu === 'lint' && (
        <Modal title="规范体检" close={() => open('')}>
          <p className="mb-3">
            {issues.filter((i) => i.rule === 'zero-orphan-actions').length} 孤立按钮 ·{' '}
            {issues.filter((i) => i.rule === 'unique-entry').length} 重复入口 ·{' '}
            {issues.filter((i) => i.rule === 'no-emoji').length} Emoji
          </p>
          {issues.map((v, i) => (
            <button
              className="mb-2 text-wrap"
              key={i}
              onClick={() => {
                focus(v.nodeId)
                open('')
              }}
            >
              {g.nodes.find((n) => n.id === v.nodeId)?.code}　{v.message}
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}
