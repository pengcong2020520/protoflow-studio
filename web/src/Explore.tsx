import { useState, useEffect } from 'react'
import {
  ArrowRight,
  RefreshCw,
  Combine,
  Check,
  Maximize2,
  Layers3,
  LoaderCircle,
  Sparkles,
} from 'lucide-react'
import type { Variant } from '../../shared/contracts'
import { branch, busy, type Project } from '../../shared/project'
import { Modal } from './Settings'
import { Preview } from './Preview'
export type Send = (path: string, data?: unknown, method?: string) => Promise<boolean>
export function Explore({ p, send }: { p: Project; send: Send }) {
  const rounds = p.rounds.filter((r) => !r.nodeId)
  const [history, pick] = useState(''),
    [tree, showTree] = useState(false),
    [selected, select] = useState<string[]>([]),
    [fusing, fuse] = useState(false),
    [prompt, set] = useState(''),
    [large, zoom] = useState<Variant>()
  const r = rounds.find((r) => r.id === history) || rounds.at(-1),
    loading = busy(p)
  useEffect(() => select([]), [r?.id])
  const generate = async () => {
    pick('')
    await send('explore/generate', { parentNodeId: r?.parent, reroll: !!r })
  }
  if (!r)
    return (
      <div className="empty">
        <Layers3 />
        <h2>从三个首屏方向开始</h2>
        <p>可以先在左侧添加参考图和设计要求。</p>
        <button disabled={loading} className="primary" onClick={generate}>
          <Sparkles />
          生成 3 版
        </button>
      </div>
    )
  const path = branch(p, r.parent)
  return (
    <div className="explore">
      {p.selected && (
        <div className="row mb-3 muted text-sm">
          <Check />
          已选路径　
          {branch(p, p.selected)
            .map((v) => v.title)
            .join(' → ')}
        </div>
      )}
      <div className="row tools">
        <div className="grow">
          <div className="row">
            <h2>{path.length ? path.at(-1)?.title + ' · 下一层' : '首屏方案'}</h2>
            <span className="level">L{r.depth}</span>
          </div>
          <div className="muted text-sm mt-1">
            {path.length ? path.map((v) => v.title).join(' / ') : '选择一个方向继续，或勾选多个方案融合'}
          </div>
        </div>
        {rounds.length > 1 && (
          <button className="icon" title="探索分支" onClick={() => showTree(true)}>
            <Layers3 />
          </button>
        )}
        {rounds.length > 1 && (
          <select value={r.id} aria-label="历史方案" onChange={(e) => pick(e.target.value)}>
            {rounds.map((v, i) => (
              <option key={v.id} value={v.id}>
                第 {i + 1} 轮 · L{v.depth} {v.kind}
              </option>
            ))}
          </select>
        )}
        <button disabled={loading} onClick={generate}>
          <RefreshCw />
          换一换
        </button>
        <button disabled={loading || selected.length < 2} onClick={() => fuse(true)}>
          <Combine />
          融合已选 {selected.length > 0 && '(' + selected.length + ')'}
        </button>
      </div>
      <div className="cards">
        {['A', 'B', 'C'].map((k) => {
          const v = r.cards.find((c) => c.variantKey === k),
            id = r.id + ':' + k,
            chosen = selected.includes(id),
            active = p.selected === id
          return (
            <article className={'card ' + (chosen || active ? 'chosen' : '')} key={id}>
              <div className="row">
                <b className={'key key' + k}>{k}</b>
                <h3 className="grow truncate" title={v?.title}>
                  {v?.title || (loading ? '正在生成' : '未完成')}
                </h3>
                {v && (
                  <>
                    <button className="icon" title="放大预览" onClick={() => zoom(v)}>
                      <Maximize2 />
                    </button>
                    <button
                      role="checkbox"
                      aria-label={'融合 ' + k}
                      aria-checked={chosen}
                      className="tick"
                      disabled={!r.complete}
                      onClick={() => select(chosen ? selected.filter((x) => x !== id) : [...selected, id])}
                    >
                      {chosen && <Check />}
                    </button>
                  </>
                )}
              </div>
              {v ? (
                <>
                  <p className="rationale" title={v.designRationale}>
                    {v.designRationale}
                  </p>
                  <div className="thumb" onClick={() => zoom(v)}>
                    <Preview html={v.htmlFragment} title={v.title} />
                  </div>
                  <div className="row mt-4">
                    <button
                      className={'grow ' + (active ? 'active' : '')}
                      disabled={loading || !r.complete}
                      onClick={() => send('explore/select', { variantId: id })}
                    >
                      {active ? (
                        <>
                          <Check />
                          已选定
                        </>
                      ) : (
                        '选定'
                      )}
                    </button>
                    <button
                      className="grow next"
                      disabled={loading || !r.complete}
                      onClick={() => {
                        pick('')
                        send('explore/select', { variantId: id, expand: true })
                      }}
                    >
                      选定并展开下层
                      <ArrowRight />
                    </button>
                  </div>
                </>
              ) : (
                <div className="empty">
                  {loading ? <LoaderCircle className="animate-spin" /> : '请重新生成'}
                </div>
              )}
            </article>
          )
        })}
      </div>
      {tree && (
        <Modal title="探索分支" close={() => showTree(false)}>
          {rounds.map((v, i) => (
            <button
              key={v.id}
              className={'branch ' + (r.id === v.id ? 'active' : '')}
              style={{ marginLeft: Math.min(v.depth - 1, 5) * 16 }}
              onClick={() => {
                pick(v.id)
                showTree(false)
              }}
            >
              <span>
                <b>
                  第 {i + 1} 轮 · {v.kind}
                </b>
                <small>
                  {branch(p, v.parent)
                    .map((c) => c.title)
                    .join(' → ') || '首屏'}
                </small>
                {v.cards.map((c) => c.variantKey + ' ' + c.title).join('　')}
              </span>
            </button>
          ))}
        </Modal>
      )}
      {fusing && (
        <Modal title="融合已选方案" close={() => fuse(false)}>
          <textarea
            autoFocus
            value={prompt}
            onChange={(e) => set(e.target.value)}
            placeholder="例如，保留 A 的信息层级，加上 B 的操作方式。"
          />
          <button
            className="primary mt-3"
            disabled={!prompt.trim()}
            onClick={async () => {
              if (
                await send('explore/fuse', {
                  selectedVariantIds: selected,
                  fusionPrompt: prompt,
                  parentNodeId: r.parent,
                })
              ) {
                pick('')
                fuse(false)
                set('')
              }
            }}
          >
            融合生成 3 版
          </button>
        </Modal>
      )}
      {large && (
        <Modal title={large.title} close={() => zoom(undefined)}>
          <div className="mx-auto max-w-[375px]">
            <Preview title={large.title} html={large.htmlFragment} />
          </div>
          <p className="mt-4">{large.designRationale}</p>
        </Modal>
      )}
    </div>
  )
}
