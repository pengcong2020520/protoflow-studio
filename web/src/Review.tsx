import { useState } from 'react'
import { ScanEye } from 'lucide-react'
import type { VisualReview } from '../../shared/project'
import { Modal } from './Settings'

export function Review({ reviews }: { reviews: VisualReview[] }) {
  const [open, show] = useState(false)
  const latest = reviews.at(-1)!
  const count = reviews.reduce((sum, r) => sum + r.redraw.length, 0)
  return (
    <>
      <button className="review-link" onClick={() => show(true)}>
        <ScanEye />
        比对 {latest.checks.length} 对{count > 0 && ' · 重画 ' + count + ' 版'}
      </button>
      {open && (
        <Modal title="首屏比对记录" close={() => show(false)}>
          <p className="muted text-sm">
            A、B、C 对应本轮三张首屏。H
            后的数字对应跨轮对比中的历史编号。排版或风格相似时，重画本轮涉及的方案后再比对。
          </p>
          {reviews.map(({ checks, redraw }, i) => {
            const conflicts = checks.filter((c) => c.similarLayout || c.similarStyle)
            return (
              <section className="mt-4" key={i}>
                <h3 className="font-semibold">
                  {i ? '复查 ' + i : '首次比对'} ·{' '}
                  {redraw.length ? '重画 ' + redraw.join('、') : '通过 ' + checks.length + ' 对'}
                </h3>
                {(conflicts.length ? conflicts : checks).map((c) => (
                  <div className="border-b border-slate-200 py-2 text-sm" key={c.pair}>
                    <b>{c.pair.replace('/', ' 与 ')}</b>
                    {conflicts.length > 0 && (
                      <span className="ml-2 text-amber-800">
                        {[c.similarLayout && '排版', c.similarStyle && '风格'].filter(Boolean).join('和')}相似
                      </span>
                    )}
                    <p className="mt-1 text-slate-600">{c.evidence}</p>
                  </div>
                ))}
              </section>
            )
          })}
        </Modal>
      )}
    </>
  )
}
