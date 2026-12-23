import type { Visual } from '../../shared/contracts'
import { faces, radii } from '../../shared/visual'
import { iconNames } from '../../shared/icons'
import { clean } from '../graph/sanitize'
import { labelKey } from './directions'

export function directionTask(compare: boolean) {
  const objective = compare
    ? '请从具体用户、使用环境、操作对象和真实意图出发，自主构思三种有明显差异的产品方案。自行决定每种方案的空间组织、视觉语言和操作路径。先推敲用户手上在做什么，再决定哪些元素值得占据屏幕。只改变颜色、装饰或文案不算新方案。缩小后也应能从轮廓、视觉重心、密度、字形、层次与质感辨认。不要复用历史中的构图、材质、主色或标志性图形。'
    : '请根据用户的品牌说明、参考图和已选页面提炼统一的视觉规范，三版 visual 相同。'
  return (
    objective +
    '同一组需求、业务数据与关键操作必须保持一致，遵循用户约束，勿添加无关角色、功能或改变任务。每项 direction 由你原创。layout 用简短中文说明主要区域的空间关系，style 用简短中文概括画面的视觉语言，两者避免掺入业务名和颜色名以便识别重复。brief 用一句话明确用户第一眼要判断的对象、最重要的动作及适合这项任务的视觉重心。recipe.layoutSkeleton 用可跨业务比较的英文短语描述结构，不使用业务名、颜色或版本号。'
  )
}
export const describeVisual =
  ' visual.name 为用户看得懂的 4–8 字中文风格名，不含功能名称。motif 写出具体的 CSS 图形或排版特征，让它表达任务中的对象关系、顺序或状态。treatment 明确字阶、对齐基准、主次间距与材质细节，能让下一页照着复用。配色均为 #RRGGBB，canvas 是整页底色，surface 承载内容，ink 为其上可读正文，primary 与 onPrimary 是主按钮底色与前景，accent 用于强调。确保正文和按钮文字与各自背景对比度充足。'
export const paintTask =
  '分组优先用对齐、行距、字阶、单边发丝分隔线。全屏最多一个需要独立底色的重点区。不要卡片套卡片、每行都画白底圆角框、边框与阴影叠用、每个控件都描边。辅助按钮尽量纯文字。仅主操作、当前选项、必要输入区保留强边界。严禁把颜色不同当作层级不同。' +
  '与操作联动的文案、计数各用独立 span。状态必须有可见落点。可变化的图形部分在对应元素加 data-part="简短语义名"（只标需要变色、变宽或显隐的部件，不给固定装饰加）。编辑辅助标记仅限编辑页。不要假装可以滑动但没有等效按钮。列表的每个可点项目用独立 button，不要用图标模拟复选标记。' +
  ' 严格执行 visual 的设计语言。根 div 铺满 375×706，背景 var(--canvas)，正文 var(--ink)，按设计需要使用 font-family:var(--display) 和控件圆角 var(--radius)，主操作 var(--primary) 配 var(--onPrimary)，辅助色 var(--accent)，表面 var(--surface)。变量由系统注入，不要自行定义。落实 treatment 的字阶、基线与间距。让 motif 承担信息功能，装饰不得挤占首屏。按中文实际行宽留足空间，正文 14–16px，辅助文字至少 12px，主按钮至少 44px 高，操作之间留出间距，避免按钮换行、遮挡或截断。不要把指令写到 UI 里。图标用 <i data-icon="名称"></i>，可选 ' +
  iconNames.join('/') +
  '，图标随字号缩放。不输出 svg、图像或表情。'
export function redesignTask(key: string, issue = '') {
  return (
    '截图审查发现相似。请针对 feedback 中的可见问题，重新构思并绘制一个完整的首屏，variant.variantKey 保持 ' +
    key +
    '。改变视觉重心、区域关系、操作路径和整体视觉语言。保留用户需求中的业务、数据和全部操作，避免 current、discarded 和历史中的方案。只返回这一版。direction 用简短中文说明主要区域的相对位置与视觉语言，brief 说明如何操作及设计依据。layoutSkeleton 用独立英文短语描述空间结构。使用内联样式和 button data-action。' +
    describeVisual +
    paintTask +
    issue
  )
}

export const carryTask =
  ' 若有 visual，所有新增页面都要延续该视觉的色板、字体、形状、图形语汇和材质。次页根据功能重新构图，装饰减量，无需重复首屏主图。' +
  paintTask

function closeColor(a: string, b: string) {
  return [1, 3, 5].every(
    (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 24,
  )
}
export function sameLook(a: Visual, b: Visual) {
  for (const field of ['name', 'motif', 'treatment'] as const)
    if (labelKey(a[field]) === labelKey(b[field])) return true
  if (a.primary.toLowerCase() === b.primary.toLowerCase()) return true
  return (
    closeColor(a.canvas, b.canvas) &&
    closeColor(a.primary, b.primary) &&
    (closeColor(a.accent, b.accent) || a.display === b.display || a.corners === b.corners)
  )
}
export function distinct(directions: Visual[], history: Visual[]) {
  if (directions.length !== 3) return false
  const previous = [...history]
  for (const v of directions) {
    if (previous.some((old) => sameLook(v, old))) return false
    previous.push(v)
  }
  return true
}
// Resolve only typed, validated tokens. Generated HTML stays self-contained
// when reused as a reference, rendered in the browser or exported.
export function painted(html: string, v?: Visual) {
  if (!v) return clean(html)
  const tokens = {
    canvas: v.canvas,
    ink: v.ink,
    primary: v.primary,
    onPrimary: v.onPrimary,
    surface: v.surface,
    accent: v.accent,
    display: faces[v.display],
    radius: radii[v.corners] + 'px',
  }
  const resolved = html.replace(/var\(\s*--([a-zA-Z]+)\s*\)/g, (m, k: string) =>
    Object.hasOwn(tokens, k) ? tokens[k as keyof typeof tokens] : m,
  )
  return clean(resolved)
}

// A changed plan alone does not count: reject candidates that ignore their palette.
export function usesPalette(html: string, v: Visual) {
  const css = html.toLowerCase().replace(/\s/g, '')
  return [v.canvas, v.primary].every((c) => {
    const rgb = c
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16))
      .join(',')
    return (
      css.includes(c.toLowerCase()) || css.includes('rgb(' + rgb + ')') || css.includes('rgba(' + rgb + ',')
    )
  })
}
