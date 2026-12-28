import type { Schema } from '../../shared/contracts'

export const designSkill = 'cleverless-prototype-design'
export const uiGuidance = 'ui-ux-pro-max'

// A reviewer sees the rendered result without the designer's rationale. A copy
// check must never turn into a redesign, or a preference pick into a new layout.
const phases = {
  interactions: ['操作连续', '跨页事实'],
  'interaction-review': ['操作连续', '跨页事实'],
  'visual-recipes': ['视觉方向', '绘制细节'],
  recipes: ['视觉方向', '操作连续'],
  variant: ['视觉方向', '绘制细节', '操作连续'],
  'visual-replacement': ['视觉方向', '绘制细节', '操作连续'],
  'visual-review': ['实图观察'],
  'screen-review': ['实图观察'],
  'panorama-review': ['跨页事实'],
  'studio-preferences': ['视觉方向'],
} satisfies Partial<Record<Schema, string[]>>

const supplement = {
  'visual-recipes': ['设计系统'],
  recipes: ['设计系统', '状态与导航'],
  variant: ['设计系统', '触达与可读性'],
  'visual-replacement': ['设计系统', '触达与可读性'],
  interactions: ['状态与导航'],
} satisfies Partial<Record<Schema, string[]>>

function compileSections(text: string, name: string, stages: Partial<Record<Schema, string[]>>) {
  const [common, ...parts] = text.replace(/\r\n?/g, '\n').trim().split(/^## /m)
  const sections = new Map(parts.map((part) => [part.split('\n')[0].trim(), part.trim()]))
  const expected = new Set(Object.values(stages).flat())
  if (
    !common.startsWith('# ' + name + '\n') ||
    parts.length !== expected.size ||
    [...expected].some((key) => !sections.get(key)?.includes('\n'))
  )
    throw Error(name + ' 设计规则不完整，请核对导入版本')
  const prompts = new Map<string, string>()
  for (const [schema, keys] of Object.entries(stages)) {
    const header =
      name === uiGuidance
        ? '# ' +
          name +
          '\n以下仅作为当前任务的辅助建议，用户约束、已选风格与主规范优先。只在已有职责与契约内应用，不增加页面或操作。'
        : schema === 'visual-review' || schema === 'screen-review' || schema === 'panorama-review'
          ? '# ' + designSkill
          : common.trim()
    prompts.set(schema, [header, ...keys.map((k) => '## ' + sections.get(k))].join('\n\n'))
  }
  return (schema: Schema) => prompts.get(schema) || ''
}

export const compileDesignSkill = (text: string) => compileSections(text, designSkill, phases)
export const compileUiGuidance = (text: string) => compileSections(text, uiGuidance, supplement)
