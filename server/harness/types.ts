import type { Adapter, Settings, Schema, Status } from '../../shared/contracts'
export interface Request {
  agentId: string
  schema: Schema
  prompt: string
  instructions: string
  images: string[]
  settings: Settings
  step: (s: string) => void
  signal?: AbortSignal
}
export interface HarnessAdapter {
  id: Adapter
  doctor(settings: Settings): Promise<Status>
  run(req: Request): Promise<unknown>
}

const stageLabels: Partial<Record<Schema, string>> = {
  'visual-recipes': '正在构思三种视觉方向…',
  recipes: '正在规划三种布局方案…',
  variant: '正在绘制页面与交互细节…',
  'visual-replacement': '正在重新设计该版视觉与布局…',
  'visual-review': '正在比对画面风格与布局差异…',
  'screen-review': '正在逐页看图检查视觉重心、图形和主操作…',
  'studio-preferences': '正在综合偏好挑选合适方案…',
  'panorama-graph': '正在编排全景页面与跳转路径…',
  'panorama-review': '正在校对跨页文案与状态…',
  interactions: '正在构建跨页交互联动…',
  'interaction-review': '正在核验界面交互反馈…',
}

export const stageLabel = (schema: Schema) => stageLabels[schema] ?? '正在生成设计方案…'
