import type { Visual } from '../../shared/contracts'
import { faces, radii } from '../../shared/visual'
import { iconNames } from '../../shared/icons'
import { clean } from '../graph/sanitize'
import { labelKey } from './directions'

export function directionTask(compare: boolean) {
  const objective = compare
    ? '从具体用户的第一眼、第一步和任务对象出发，自主构思三种独立的产品方案。先在脑中摆放不同的黑白版面，去掉文字和颜色也要能立刻区分。检查本轮和历史，尤其避开相同的主角占比、操作重心和阅读顺序。服从用户的必备内容，同一个物体也可以有不同的表现尺度、视角、负空间、工具与物体的关系。三版在整体明暗、字形节奏、表面质感、控件形态上都要有区别。不要沿用历史的构图、材质或主辅配色关系。用具体的视觉手法拉开差距，禁止靠编造数据、添功能或排满文字制造差异。'
    : '请根据用户的品牌说明、参考图和已选页面提炼统一的视觉规范，三版 visual 相同。'
  return (
    objective +
    '同一组需求、业务数据与关键操作保持一致。每项 direction 由你原创。layout 和 style 各限 24 字，分别概括主要区域的空间关系和视觉语言，不掺入业务名和颜色名。brief 交代第一眼的对象、位置和大致占比，最重要的动作、位置和宽度，以及剩余信息的浏览路径。recipe.layoutSkeleton 用可跨业务比较的英文短语描述结构，不使用业务名、颜色或版本号。'
  )
}
export const describeVisual =
  ' visual.name 为用户看得懂的 4–8 字中文风格名，不含功能名称。motif 描述能表达任务对象、顺序或状态的专属图形或排版特征。treatment 明确大字、标题、正文与注释的具体字阶、基线、间距、控件轮廓和材质细节，能让下一页照着复用。配色均为 #RRGGBB，canvas 是整页底色，surface 承载内容，ink 为其上可读正文，primary 与 onPrimary 是主按钮底色与前景，accent 用于强调。确保正文和按钮文字与各自背景对比度充足。'
const artworkTask =
  '先设计最重要的内容。信息型页面让关键字、数值和单位有明确的比例与留白，主标题或关键数据可用 28–56px 或更大，按信息密度决定。数字、时序、进度之间确有关系时可用原创小图解释，禁止无数据依据的图表。实物或创作型页面须精绘任务对象，轮廓和透视准确，统一光源，用曲线、细微色阶、反射、材质纹理、接触阴影与结构细节表现体积。不得用几个几何块堆叠、符号或文字占位。' +
  '原创插画、图表可用静态内联 <svg viewBox="0 0 宽 高" width="100%" height="实际高度" aria-label="图意">，置于定宽 HTML 容器内。仅用 g/path/rect/circle/ellipse/line/polygon/polyline，支持 transform、fill/stroke、opacity、stroke-width，颜色限十六进制或 currentColor，渐变仅 defs 内 linearGradient/radialGradient 加 stop（offset、stop-color、stop-opacity）及本图 fill="url(#id)"。变色部件的 SVG 用 currentColor，渐变和高光半透明叠加，data-part 和初始 color 放外层 HTML。文字、控件在 SVG 外。禁止在图内使用 style、链接、外部资源、text、image、use、滤镜、遮罩、动画或脚本。'
export const paintTask =
  '分组优先用对齐、行距、字阶、单边发丝分隔线。全屏最多一个需要独立底色的重点区。不要卡片套卡片、每行都画白底圆角框、边框与阴影叠用、每个控件都描边。辅助按钮尽量纯文字。仅主操作、当前选项、必要输入区保留强边界。严禁把颜色不同当作层级不同。' +
  '与操作联动的文案、计数各用独立 span。状态必须有可见落点。可变化的图形部分在对应元素加 data-part="简短语义名"（只标需要变色、变宽或显隐的部件，不给固定装饰加）。图形换形或位置改变时，只变色不能表示移动。可为少量不同形态各准备一个重叠的独立图层，每层用 data-part 包裹单个 SVG，非初始层用 display:none，切换显隐。沿连续折线或曲线移动时，底图用 M 起笔和绝对 L、Q 或 C 完整绘制路径，将其中一段及其端点的圆形标记放在对齐的等大透明 SVG 上层。上层只含一个填充 none、描边 currentColor 的 path 和一个 circle，用独立 data-part 包裹。编辑辅助标记仅限编辑页。不要假装可以滑动但没有等效按钮。列表的每个可点项目用独立 button，不要用图标模拟复选标记。' +
  ' 严格执行 visual 的设计语言。根 div 铺满 375×706，背景 var(--canvas)，正文 var(--ink)，按设计需要使用 font-family:var(--display) 和控件圆角 var(--radius)，主操作 var(--primary) 配 var(--onPrimary)，辅助色 var(--accent)，表面 var(--surface)。变量由系统注入，不要自行定义。落实 treatment 的字阶、基线与间距。让 motif 承担信息功能，装饰不得挤占首屏。按中文实际行宽留足空间，正文 14–16px，辅助文字至少 12px，主按钮至少 44px 高，操作之间留出间距，避免按钮换行、遮挡或截断。不要把指令写到 UI 里。图标用 <i data-icon="名称"></i>，可选 ' +
  iconNames.join('/') +
  '，图标随字号缩放。' +
  artworkTask +
  '逐字检查实际文案，去除内部指令、占位词、重复说明、无效小标签和对页面本身的介绍。需要说明数据或操作为模拟时简短提示一次。' +
  '把业务约束转成操作结果和当前值。界面中只写服务于当下决策的内容。禁止提前写出未发生的操作将导致哪些计数变化、跳转后要验收的数值或其他页面应该怎样同步。简短说明操作后果、确认提交前的真实变更预览或历史变化可按需保留。不要把页内、就地、占位、交互说明当成状态标签。'
export function redesignTask(
  key: string,
  issue = '',
  change: 'both' | 'style' | 'layout' | 'request' = 'both',
) {
  const aim =
    change === 'style'
      ? '只发现风格重复。以 original 的页面为底稿，保留已有布局、操作动线、关键操作位置与内容。重做表面明暗、主辅色、控件轮廓、字形、层级节奏和图形语言，不能只改色值。'
      : change === 'layout'
        ? '只发现构图重复。复用 original 的视觉系统，重新组织主次区域的面积、相对位置和操作路径，形成全新阅读顺序。'
        : '改变视觉重心、区域关系、操作路径和整体视觉语言。'
  return (
    (change === 'request'
      ? '用户要求更换一版。discarded 中的原稿和退稿都是要避开的方向。请从用户任务出发，选择已有方案未采用的第一眼焦点、内容主次和操作位置。先确认去掉颜色和文案也能一眼区分，再设计一套区别于所有旧稿的字形、明暗、材质与控件轮廓。'
      : '截图审查发现相似。请针对 feedback 中的可见问题，') +
    '重新构思并绘制一个完整的首屏，variant.variantKey 保持 ' +
    key +
    '。' +
    aim +
    '保留用户需求中的业务、数据和全部操作，避免与其他方案和历史稿相似。只返回这一版。direction 用简短中文说明主要区域的相对位置与视觉语言，brief 说明如何操作及设计依据。layoutSkeleton 用独立英文短语描述空间结构。使用内联样式和 button data-action。' +
    describeVisual +
    paintTask +
    issue
  )
}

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
