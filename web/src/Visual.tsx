import { useState } from 'react'
import { ArrowUpRight, Check, Layers, Palette } from 'lucide-react'
import { Modal } from './Settings'
import { contrastWarnings, displayNames, cornerNames, faces, radii } from '../../shared/visual'
import type { Visual } from '../../shared/contracts'

export function StartingPoint({ brand, onChange }: { brand: boolean; onChange: (brand: boolean) => void }) {
  return (
    <fieldset className="start-visual">
      <legend>视觉起点</legend>
      <div>
        {[false, true].map((value) => (
          <button
            type="button"
            key={String(value)}
            aria-pressed={brand === value}
            onClick={() => onChange(value)}
          >
            <span className="row">
              {value ? <Layers /> : <Palette />}
              {value ? '沿用已有风格' : '自由探索'}
              {brand === value && <Check className="ml-auto" />}
            </span>
            <small>{value ? '按品牌说明或参考图做三种布局' : '先比较三种不同的视觉方向'}</small>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const roles = {
  canvas: '背景',
  ink: '正文',
  primary: '主色',
  onPrimary: '主色上文字',
  surface: '内容底色',
  accent: '点缀色',
}
export function PaletteStrip({ visual: v }: { visual: Visual }) {
  return (
    <span className="palette-strip" aria-hidden="true">
      {[v.canvas, v.ink, v.primary, v.accent].map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  )
}
export function VisualInfo({ visual: v, compact = false }: { visual: Visual; compact?: boolean }) {
  const [open, show] = useState(false)
  const warnings = contrastWarnings(v)
  return (
    <>
      <button
        className={'visual-info' + (compact ? ' compact' : '')}
        type="button"
        aria-label={'查看视觉规范 · ' + v.name}
        onClick={() => show(true)}
      >
        <PaletteStrip visual={v} />
        <span className="truncate">
          {compact ? v.name : displayNames[v.display] + ' · ' + cornerNames[v.corners]}
        </span>
        <ArrowUpRight />
      </button>
      {open && (
        <Modal title={v.name} close={() => show(false)}>
          <div className="visual-spec">
            <div className="type-sample" style={{ background: v.canvas, color: v.ink }}>
              <span style={{ fontFamily: faces[v.display] }}>Aa 09:40</span>
              <b style={{ background: v.primary, color: v.onPrimary, borderRadius: radii[v.corners] }}>
                主操作
              </b>
            </div>
            {warnings.length > 0 && (
              <p className="text-amber-800">{warnings.join('、')}与底色的对比度偏低，建议调高后再使用。</p>
            )}
            <div className="role-swatches">
              {(Object.keys(roles) as (keyof typeof roles)[]).map((k) => (
                <div key={k}>
                  <i style={{ background: v[k] }} />
                  <div>
                    {roles[k]}
                    <small>{v[k]}</small>
                  </div>
                </div>
              ))}
            </div>
            <h3>
              {displayNames[v.display]} · {cornerNames[v.corners]}
            </h3>
            <p>{v.treatment}</p>
            <h3>标志性图形</h3>
            <p>{v.motif}</p>
          </div>
        </Modal>
      )}
    </>
  )
}
