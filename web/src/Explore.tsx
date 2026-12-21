import { visualOf } from '../../shared/visual'
import { VisualInfo, PaletteStrip } from './Visual'
import { useState, useEffect } from 'react'
import {
  ArrowRight,
  Palette,
  LayoutGrid,
  ArrowLeft,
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
import { Review } from './Review'
import { Preview } from './Preview'
export type Send = (path: string, data?: unknown, method?: string) => Promise<boolean>
export function Explore({ p, send }: { p: Project; send: Send }) {
  const rounds = p.rounds.filter((r) => !r.nodeId)
  const comparisons = rounds.filter((r) => r.complete && r.visualMode === 'compare')
  const [gallery, setGallery] = useState(
    () => new URLSearchParams(location.search).get('view') === 'directions',
  )
  function showGallery(visible: boolean) {
    setGallery(visible)
    const url = new URL(location.href)
    if (visible) {
      url.searchParams.set('project', p.id)
      url.searchParams.set('view', 'directions')
    } else url.searchParams.delete('view')
    window.history.replaceState(null, '', url)
    document.querySelector('.canvas')?.scrollTo(0, 0)
  }
  const [history, pick] = useState(''),
    [tree, showTree] = useState(false),
    [selected, select] = useState<string[]>([]),
    [fusing, fuse] = useState(false),
    [prompt, set] = useState(''),
    [source, setSource] = useState(''),
    [previewKey, zoom] = useState<Variant['variantKey']>()
  const r = rounds.find((r) => r.id === history) || rounds.at(-1),
    loading = busy(p)
  const large = r?.cards.find((c) => c.variantKey === previewKey)
  useEffect(() => {
    if (previewKey && !large) zoom(undefined)
  }, [previewKey, large])
  useEffect(() => select([]), [r?.id])
  const compare = r?.visualMode === 'compare'
  const generate = async (fresh = false) => {
    pick('')
    const visualFrom =
      !fresh && r?.visualMode === 'shared' && !r.parent && r.complete && r.visuals?.A
        ? r.id + ':A'
        : undefined
    await send('explore/generate', {
      parentNodeId: fresh ? '' : r?.parent,
      visualFrom,
      fresh: fresh || compare,
    })
  }
  if (!r)
    return (
      <div className="empty">
        <Layers3 />
        <h2>从三个首屏方向开始</h2>
        <p>
          {p.brand
            ? '提供品牌说明或参考图，三版都会沿用这套视觉。'
            : '同一份需求，先比较三种视觉风格。也可以添加参考图。'}
        </p>
        <button disabled={loading} className="primary" onClick={() => generate()}>
          <Sparkles />
          生成 3 版
        </button>
      </div>
    )
  if (gallery && comparisons.length > 1) {
    return (
      <div className="explore">
        <div className="row tools">
          <button onClick={() => showGallery(false)}>
            <ArrowLeft />
            返回探索
          </button>
          <small>点一张首屏，回到该轮查看和选用。</small>
        </div>
        <section className="gallery">
          <header className="row">
            <h2 className="grow">{p.name}</h2>
            <span>
              {comparisons.length} 轮探索　/　{comparisons.length * 3} 个视觉方向
            </span>
          </header>
          {comparisons.map((round, i) => (
            <div className="gallery-row" key={round.id}>
              {round.cards.map((c) => {
                const v = round.visuals?.[c.variantKey]
                const direction = round.directions?.[c.variantKey]
                return (
                  <button
                    key={c.variantKey}
                    className="gallery-card"
                    onClick={() => {
                      pick(round.id)
                      showGallery(false)
                      zoom(c.variantKey)
                    }}
                  >
                    <div className="row">
                      <span className="ordinal">
                        {String(i * 3 + 1 + ['A', 'B', 'C'].indexOf(c.variantKey)).padStart(2, '0')}
                      </span>
                      <strong className="grow truncate">{v?.name ?? c.title}</strong>
                      {v && <PaletteStrip visual={v} />}
                    </div>
                    <small className="truncate" title={direction?.layout ?? c.title}>
                      {direction?.layout ?? c.title}
                    </small>
                    <Preview html={c.htmlFragment} title={c.title} />
                  </button>
                )
              })}
            </div>
          ))}
        </section>
      </div>
    )
  }
  const path = branch(p, r.parent)
  const rationale = large && r.directions?.[large.variantKey]
  const shared = r.visualMode === 'shared' && r.visuals?.A
  const fusionSources = selected.filter((id) => visualOf(p, id))
  const showPicker = !r.parent && compare && fusionSources.length >= 2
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
            <h2>{path.length ? path.at(-1)?.title + ' · 下一层' : compare ? '选择视觉方向' : '首屏方案'}</h2>
            <span className="level">L{r.depth}</span>
            {r.complete && !!r.reviews?.length && <Review reviews={r.reviews} />}
          </div>
          <div className="muted text-sm mt-1">
            {shared ? (
              <span className="row">
                沿用 <VisualInfo compact visual={shared} />
              </span>
            ) : compare ? (
              !r.complete && loading && r.reviews ? (
                <span role="status">
                  {r.cards.length === 3
                    ? '正在看图比对排版和风格，通过后即可选用。'
                    : '发现相似，正在重画 ' + r.reviews.at(-1)?.redraw.join('、') + '。'}
                </span>
              ) : (
                '点「只选风格」再看三种布局，或直接选定首屏。'
              )
            ) : path.length ? (
              path.map((v) => v.title).join(' / ')
            ) : (
              '选择一个方向继续，或勾选多个方案融合'
            )}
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
        {comparisons.length > 1 && (
          <button onClick={() => showGallery(true)}>
            <LayoutGrid />
            对比 {comparisons.length * 3} 版
          </button>
        )}
        {!compare && (
          <button disabled={loading} onClick={() => generate(true)} title="保留当前选择，探索三种新风格">
            <Palette />
            换风格
          </button>
        )}
        <button disabled={loading} onClick={() => generate()}>
          <RefreshCw />
          换一换
        </button>
        <button
          disabled={loading || selected.length < 2}
          onClick={() => {
            setSource(fusionSources[0] || '')
            fuse(true)
          }}
        >
          <Combine />
          融合已选 {selected.length > 0 && '(' + selected.length + ')'}
        </button>
      </div>
      <div className="cards">
        {(['A', 'B', 'C'] as const).map((k) => {
          const v = r.cards.find((c) => c.variantKey === k),
            visual = r.visuals?.[k],
            id = r.id + ':' + k,
            chosen = selected.includes(id),
            active = p.selected === id,
            pinned = p.visualSource === id
          return (
            <article className={'card ' + (chosen || active || pinned ? 'chosen' : '')} key={id}>
              <div className="row">
                <b className={'key key' + k}>{k}</b>
                <h3 className="grow truncate" title={v?.title}>
                  {(compare && visual?.name) || v?.title || (loading ? '正在生成' : '未完成')}
                </h3>
                {v && (
                  <>
                    <button className="icon" title="放大预览" onClick={() => zoom(v.variantKey)}>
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
              {compare && visual && (
                <div className="card-style row">
                  <VisualInfo visual={visual} />
                  <button
                    className="style-only"
                    title="保留这套视觉，重新生成三种首屏布局"
                    disabled={loading || !r.complete}
                    onClick={() => {
                      pick('')
                      send('explore/select', { variantId: id, styleOnly: true })
                    }}
                  >
                    {pinned ? '已选风格' : '只选风格'}
                  </button>
                </div>
              )}
              {v ? (
                <>
                  {!compare && (
                    <p className="rationale" title={v.designRationale}>
                      {v.designRationale}
                    </p>
                  )}
                  <button
                    className="thumb"
                    aria-label={'放大预览 · ' + v.title}
                    onClick={() => zoom(v.variantKey)}
                  >
                    <Preview html={v.htmlFragment} title={v.title} />
                  </button>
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
          {showPicker && (
            <fieldset className="visual-picker">
              <legend>保留哪一版的视觉？</legend>
              {fusionSources.map((id) => {
                const visual = visualOf(p, id)!
                return (
                  <button key={id} aria-pressed={id === source} onClick={() => setSource(id)}>
                    <PaletteStrip visual={visual} />
                    {id.slice(-1)} · {visual.name}
                    {id === source && <Check className="ml-auto" />}
                  </button>
                )
              })}
            </fieldset>
          )}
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
                  visualFrom: showPicker ? source : !r.parent ? fusionSources[0] : undefined,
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
          {rationale && (
            <div className="mt-3 border-t border-slate-200 pt-3">
              <strong>{rationale.layout}</strong>
              <p className="muted mt-1">{rationale.style}</p>
              <p className="mt-2">{rationale.brief}</p>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
