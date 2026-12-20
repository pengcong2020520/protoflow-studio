import { useEffect, useRef, useState } from 'react'
import { X, Paperclip, LoaderCircle } from 'lucide-react'
import { type Project, busy, type Proposal } from '../../shared/project'
import { lint } from '../../shared/lint'
import { Preview } from './Preview'
import type { Send } from './Explore'
import { Modal } from './Settings'
type Props = {
  p: Project
  id: string
  send: Send
  close: () => void
  upload: (file?: File, target?: string) => Promise<void>
}
function Review({ p, plan, close, send }: { p: Project; plan: Proposal; close: () => void; send: Send }) {
  const [chosen, set] = useState(
    plan.impacts.filter((i) => i.autoSelected && !i.laneLocked).map((i) => i.impactId),
  )
  const current = p.graph!.nodes.find((n) => n.id === plan.targetNodeId)!
  const groups = ['上游同步', '下游与跨链路同步', '补建页面', '废弃清理', '锁定链路']
  return (
    <Modal title="联动变更确认单" close={close}>
      <p>
        <b>
          {current.title} → {plan.replacement.title}
        </b>
      </p>
      <p className="my-2">{plan.summary}</p>
      <small>原操作　{current.actions.map((a) => a.label).join(' / ') || '无'}</small>
      <small>新操作　{plan.replacement.actions.map((a) => a.label).join(' / ') || '无'}</small>
      {groups.map((label, j) => {
        const impacts = plan.impacts.filter(
          (i) =>
            (i.laneLocked
              ? 4
              : i.changeType === 'archive-orphan-node'
                ? 3
                : i.changeType === 'add-node'
                  ? 2
                  : i.scope === 'upstream'
                    ? 0
                    : 1) === j,
        )
        return (
          !!impacts.length && (
            <div key={j} className="impact">
              <b>{label}</b>
              {impacts.map((i) => (
                <div key={i.impactId} className="mt-2">
                  <label className="row items-start">
                    <input
                      type="checkbox"
                      disabled={i.laneLocked}
                      checked={chosen.includes(i.impactId)}
                      onChange={(e) =>
                        set(
                          e.target.checked ? [...chosen, i.impactId] : chosen.filter((x) => x !== i.impactId),
                        )
                      }
                    />
                    <span>
                      {i.patchedNode?.title || p.graph?.nodes.find((n) => n.id === i.affectedNodeId)?.title}
                      <small>{i.reason}</small>
                    </span>
                  </label>
                  {i.patchedNode && (
                    <details className="ml-6">
                      <summary>查看改动后页面</summary>
                      <div className="max-w-[270px]">
                        <Preview title={i.patchedNode.title} html={i.patchedNode.htmlFragment} />
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )
        )
      })}
      {!plan.impacts.length && <p className="my-4 muted">仅替换当前页，没有其他页面需要同步。</p>}
      <div className="row mt-5 justify-end">
        <button onClick={close}>暂不替换</button>
        <button
          className="primary"
          disabled={busy(p)}
          onClick={async () => {
            if (await send('proposals/' + plan.proposalId + '/confirm', { selectedImpactIds: chosen }))
              close()
          }}
        >
          确认替换并同步联动
        </button>
      </div>
    </Modal>
  )
}
export function Reshape({ p, id, send, close, upload }: Props) {
  const g = p.graph!,
    n = g.nodes.find((t) => t.id === id)!,
    locked = g.lanes.find((l) => l.id === n.laneId)!.locked
  const [text, set] = useState(''),
    [review, show] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const loading = busy(p),
    round = p.rounds.filter((r) => r.nodeId === id && r.version === g.version).at(-1)
  const plan = p.proposal?.targetNodeId === id ? p.proposal : undefined
  const issues = lint(g, p.rules).filter((i) => i.nodeId === id)
  useEffect(() => show(!!plan), [plan?.proposalId])
  const path = 'nodes/' + encodeURIComponent(id) + '/'
  return (
    <aside
      className="drawer"
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        upload(e.dataTransfer.files[0], id)
      }}
      onPaste={(e) => {
        if (e.clipboardData.files[0]) {
          e.preventDefault()
          e.stopPropagation()
          upload(e.clipboardData.files[0], id)
        }
      }}
    >
      <div className="row mb-3">
        <h2 className="grow">单页重塑</h2>
        <button className="icon" aria-label="关闭重塑" onClick={close}>
          <X />
        </button>
      </div>
      <strong>
        {n.code}　{n.title}
      </strong>
      <p className="muted text-sm my-2">{n.actions.map((a) => a.label).join(' · ')}</p>
      {locked ? (
        <p className="mt-4">这条链路已锁定。请先在画板上解锁。</p>
      ) : (
        <>
          {issues.length > 0 && (
            <div className="impact">
              <p className="error">{issues.map((i) => i.message).join('、')}</p>
              <button
                disabled={loading}
                onClick={() =>
                  send(path + 'reshape', {
                    repair: true,
                    prompt: '修复这些问题 ' + issues.map((i) => i.message).join('、'),
                  })
                }
              >
                提出修复方案
              </button>
            </div>
          )}
          <textarea
            value={text}
            onChange={(e) => set(e.target.value)}
            placeholder="描述要调整的内容，或粘贴局部参考图…"
          />
          <input
            ref={input}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              upload(e.target.files?.[0], id)
              e.target.value = ''
            }}
          />
          <div className="row flex-wrap">
            {p.refs
              .filter((r) => r.target === id)
              .map((r) => (
                <img
                  alt="本页参考图"
                  key={r.id}
                  width={60}
                  src={'/api/projects/' + p.id + '/references/' + r.id}
                />
              ))}
          </div>
          <div className="row my-3">
            <button
              disabled={loading}
              className="icon"
              title="添加本页参考图"
              onClick={() => input.current?.click()}
            >
              <Paperclip />
            </button>
            <button
              className="primary grow"
              disabled={loading}
              onClick={() => send(path + 'reshape', { prompt: text })}
            >
              针对此页再出 3 版
            </button>
          </div>
          {loading && (
            <p>
              <LoaderCircle className="inline animate-spin" />　{p.job?.type}中
            </p>
          )}
          {plan && (
            <button className="active" onClick={() => show(true)}>
              查看联动变更确认单
            </button>
          )}
          {round?.cards.map((c) => (
            <div className="reshape-card" key={c.variantKey}>
              <strong>
                {c.variantKey}　{c.title}
              </strong>
              <small className="my-2">{c.designRationale}</small>
              <Preview title={c.title} html={c.htmlFragment} />
              <button
                className="w-full mt-2"
                disabled={!round.complete || loading}
                onClick={() => send(path + 'propose-ripple', { variantId: round.id + ':' + c.variantKey })}
              >
                选择 {c.variantKey} 并分析联动
              </button>
            </div>
          ))}
        </>
      )}
      {review && plan && <Review p={p} plan={plan} close={() => show(false)} send={send} />}
    </aside>
  )
}
