import type { Schema } from '../../shared/contracts'

export const designSkill = 'cleverless-prototype-design'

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
  'panorama-graph': ['绘制细节', '操作连续', '跨页事实'],
  'panorama-review': ['跨页事实'],
  'ripple-proposal': ['操作连续', '跨页事实', '绘制细节'],
  'studio-preferences': ['视觉方向'],
} satisfies Partial<Record<Schema, string[]>>

export function compileDesignSkill(text: string) {
  const [common, ...parts] = text.replace(/\r\n?/g, '\n').trim().split(/^## /m)
  const sections = new Map(parts.map((part) => [part.split('\n')[0].trim(), part.trim()]))
  const expected = new Set(Object.values(phases).flat())
  if (
    !common.startsWith('# ' + designSkill + '\n') ||
    parts.length !== expected.size ||
    [...expected].some((key) => !sections.get(key)?.includes('\n'))
  )
    throw Error(designSkill + ' 设计规则不完整，请核对导入版本')
  const prompts = new Map<string, string>()
  for (const [schema, keys] of Object.entries(phases)) {
    const header =
      schema === 'visual-review' || schema === 'panorama-review' ? '# ' + designSkill : common.trim()
    prompts.set(schema, [header, ...keys.map((k) => '## ' + sections.get(k))].join('\n\n'))
  }
  return (schema: Schema) => prompts.get(schema) || ''
}
