import type { Round, FrameLayout } from '../../shared/project'

// Composition and art direction are independent of what each button does.
// Give each early candidate a different spatial principle and material.
// The planner still designs the actual interface, palette and domain artwork.
const sets = [
  [
    [
      'editorial',
      '报刊分栏',
      '纸本编辑',
      '报头、跨栏大字和细线分栏，正文与留白构成版心。暖纸色、衬线标题和精致印章，扁平无卡片。',
      'serif',
    ],
    [
      'orbit',
      '环形仪表',
      '暗夜微光',
      '深色全屏，以单个大环形仪表为中心，沿刻度安排数据，边缘是精简工具栏。发光渐变，细腻轨道与等宽数字。',
      'mono',
    ],
    [
      'mosaic',
      '非对称拼图',
      '彩色印刷',
      '大小不同的磁贴严密拼成非对称网格，主块内绘制具体业务对象的几何插画。鲜艳互补色，粗描边与硬投影。',
      'rounded',
    ],
  ],
  [
    [
      'dialogue',
      '对话流',
      '清透轻社交',
      '从上到下左右交替的头像、消息气泡、上下文快捷操作和底部输入栏。薄荷色与明亮瓷白，轻盈留白，柔软自然。',
      'rounded',
    ],
    [
      'rail',
      '纵向侧栏',
      '瑞士网格',
      '贯穿全高的实色左侧导航轨道和右侧变动内容区域，硬切分屏。黑白强对比配一个高饱和色，超粗无衬线大字，绝无卡片和阴影。',
      'sans',
    ],
    [
      'deck',
      '层叠切换',
      '暮色玻璃',
      '深紫到莓红的虚化景深，前景一张半透明磨砂主卡，后方两张露边错位叠放形成可滑动卡组，卡外底部悬浮操作。纤细衬线，柔和高光。',
      'serif',
    ],
  ],
  [
    [
      'console',
      '命令面板',
      '复古像素',
      '深墨绿色单色终端，紧凑的等宽行列与编号命令、像素图形、块状光标、底部命令行。直角无圆环，无大卡片。',
      'mono',
    ],
    [
      'map',
      '空间导览',
      '蓝图线描',
      '钴蓝与冰白的全屏细网格工程蓝图，在整个屏幕的不同位置排布可点击站点，以非线性折线连接站点，角落细注记。无列表、无圆盘。',
      'sans',
    ],
    [
      'calendar',
      '日历抽屉',
      '柔彩浮雕',
      '浅粉白与杏黄、淡紫。上半屏完整月历方阵或周期格阵，选中日期向下展开底部抽屉，主行动突出。奶油质感、柔和内外阴影和圆润字体。',
      'rounded',
    ],
  ],
  [
    [
      'shelf',
      '横向展架',
      '自然木刻',
      '分层横向滑动展架，露出下一件物品。天然木色，植物剪影与版画纹理。',
      'serif',
    ],
    [
      'poster',
      '全幅海报',
      '黑金剧场',
      '黑金聚光灯下单一全屏场景，信息压在主视觉边缘，底部悬浮一个主操作。',
      'sans',
    ],
    ['accordion', '折叠目录', '多彩索引', '整页横向彩纸折页，只有一个抽屉展开，不同索引色标。', 'mono'],
  ],
] as const
const keys = ['A', 'B', 'C'] as const
export function availableDirections(rounds: Round[]) {
  const seen = rounds.filter((r) => r.complete && r.visualMode === 'compare')
  const used = new Set(seen.flatMap((r) => Object.values(r.directions ?? {}).map((d) => d.key)))
  // The starter example predates direction keys and illustrates the first group.
  return sets
    .filter(
      (group, i) =>
        !(i === 0 && seen.some((r) => r.id === 'sample')) && group.every(([key]) => !used.has(key)),
    )
    .map(
      (set) =>
        Object.fromEntries(
          set.map(([key, layout, style, brief, display], i) => [
            keys[i],
            { key, layout, style, brief, display },
          ]),
        ) as NonNullable<Round['directions']>,
    )
}

// One-to-one matching of nearby text, controls and large containers.
// Tiny shifts or changing a short caption should not count as a new layout.
export function layoutSimilarity(a: FrameLayout, b: FrameLayout) {
  const remaining = [...b]
  let matches = 0
  for (const [role, x, y, w, h] of a) {
    const i = remaining.findIndex(
      ([type, left, top, width, height]) =>
        role === type &&
        Math.abs(x - left) <= 14 &&
        Math.abs(y - top) <= 22 &&
        Math.abs(w - width) <= (role === 1 ? 52 : 24) &&
        Math.abs(h - height) <= 22,
    )
    if (i >= 0) {
      matches++
      remaining.splice(i, 1)
    }
  }
  return (2 * matches) / Math.max(1, a.length + b.length)
}
function structure(html: string) {
  return html
    .match(/<\w+\b[^>]*>/g)
    ?.map((tag) => {
      const name = tag.match(/^<\w+/)?.[0]
      const layout = tag.match(/\b(?:display|flex-direction|position|grid-template-columns)\s*:[^;"]+/g)
      return name + ':' + (layout?.sort().join() || '')
    })
    .join('/')
}
export function repeatedLayout(rounds: Round[], html: string, layout?: FrameLayout) {
  const skeleton = structure(html)
  return rounds.some(
    (round) =>
      round.visualMode === 'compare' &&
      round.cards.some((card) => {
        const previous = round.geometry?.[card.variantKey]
        if (layout?.length && previous?.length)
          return Math.max(layoutSimilarity(layout, previous), layoutSimilarity(previous, layout)) >= 0.82
        return structure(card.htmlFragment) === skeleton
      }),
  )
}
