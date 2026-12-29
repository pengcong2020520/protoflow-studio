import test from 'node:test'
import assert from 'node:assert/strict'
import { composition, palette, sharedComposition, sharedStyle } from '../server/workflow/composition'
import { layoutSimilarity } from '../server/workflow/directions'
import { conflicts, redesignScope, withLocalReview } from '../server/workflow/local-review'
import { demo, examples, sampleLooks } from '../shared/example'
import {
  acceptedRound,
  passedReview,
  type FrameLayout,
  type Round,
  type VisualReview,
} from '../shared/project'

const list: FrameLayout = [
  [0, 0, 0, 375, 706],
  [1, 20, 32, 130, 28],
  [0, 18, 164, 340, 280],
  [2, 42, 370, 290, 46],
  [0, 18, 486, 340, 56],
  [0, 18, 542, 340, 56],
  [0, 18, 598, 340, 56],
]
const split: FrameLayout = [
  [0, 0, 0, 375, 706],
  [0, 0, 20, 375, 80],
  [0, 14, 130, 346, 285],
  [2, 32, 320, 195, 48],
  [2, 240, 320, 100, 48],
  [2, 18, 465, 340, 72],
  [2, 18, 550, 340, 72],
]
const left: FrameLayout = [
  [0, 4, 60, 105, 564],
  [0, 116, 60, 244, 552],
  [2, 12, 95, 80, 44],
  [2, 12, 161, 80, 44],
  [2, 12, 262, 80, 44],
  [2, 150, 486, 188, 45],
]
const right = left.map(([q, x, y, w, h]) => [q, 375 - x - w, y, w, h])
const clear: VisualReview = {
  checks: ['A/B', 'A/C', 'B/C'].map((pair) => ({
    pair,
    similarStyle: false,
    similarLayout: false,
    evidence: '当前组合有差异',
  })),
  redraw: [],
}
const base: Round = {
  ...demo.rounds[0],
  cards: examples,
  complete: true,
  visualMode: 'compare',
  reviewState: 'done',
  visuals: undefined,
  geometry: { A: list, B: left, C: right },
  reviews: [clear],
  comparedScreens: 0,
}

test('同一品牌三稿只换标题不能放行，保留同色不同构图并隔离其他工作区', () => {
  const shape: FrameLayout = [
    [0, 0, 0, 375, 706],
    [1, 22, 40, 96, 22],
    [1, 22, 112, 58, 16],
    [2, 22, 168, 331, 46],
    [2, 22, 230, 331, 46],
  ]
  const same: Round = {
    ...base,
    visualMode: 'shared',
    layoutGroup: 'current',
    visuals: { A: sampleLooks[0], B: sampleLooks[0], C: sampleLooks[0] },
    geometry: { A: shape, B: shape, C: shape.map(([kind, x, y, w, h]) => [kind, x, y + 1, w, h]) },
  }
  const flagged = withLocalReview(clear, same, [], [base])
  assert.deepEqual(flagged.redraw, ['B', 'C'])
  assert.equal(flagged.local?.hits.length, 3)
  assert.ok(flagged.local?.hits.every((h) => h.similarLayout && !h.similarStyle))
  assert.equal(flagged.local?.workspaceScreens, 0)
  assert.ok(!acceptedRound({ ...same, reviews: [flagged] }))
  assert.ok(!acceptedRound({ ...same, reviews: undefined, reviewState: undefined }))
  assert.ok(acceptedRound({ ...same, layoutGroup: undefined, reviews: undefined, reviewState: undefined }))
  const varied = { ...same, geometry: { A: shape, B: left, C: list } }
  const decision = withLocalReview(clear, varied, [], [same])
  assert.deepEqual(decision.redraw, [])
  assert.ok(acceptedRound({ ...varied, reviews: [flagged, decision] }))
})

test('整行操作改为并排、列表减一行并上移，仍能识别同构，单个相同面板不触发', () => {
  assert.ok(layoutSimilarity(list, split) < 0.75)
  assert.match(sharedComposition(composition(list), composition(split.toReversed())), /操作区/)
  assert.equal(sharedComposition(composition(list), composition(split.slice(0, 5))), '')
  const elevated = split.map(([k, x, y, w, h]) => [k, x, y - 120, w, h])
  assert.equal(sharedComposition(composition(list), composition(elevated)), '')
  const one = [...split.slice(0, -1), split.at(-2)!]
  assert.equal(sharedComposition(composition(list), composition(one)), '')
})

test('同侧长轴操作区需要相邻工作区和多枚分散控件，镜像、孤立按钮不触发', () => {
  assert.match(sharedComposition(composition(left), composition(left.toReversed())), /同侧/)
  for (const other of [right, left.slice(1), left.slice(0, 4), left.filter((_, i) => i !== 1)])
    assert.equal(sharedComposition(composition(left), composition(other)), '')
})

test('主区与唯一宽按钮同时重合时判重，固定顶底栏或并排小操作本身不构成重复', () => {
  const top: FrameLayout = [
    [0, 18, 81, 340, 245],
    [2, 32, 257, 312, 46],
    [0, 18, 354, 340, 180],
  ]
  const rail: FrameLayout = [
    [0, 16, 87, 342, 231],
    [2, 105, 261, 240, 44],
    [0, 10, 342, 62, 230],
  ]
  const grid: FrameLayout = [
    [0, 16, 64, 343, 267],
    [2, 32, 269, 311, 46],
    [2, 23, 470, 146, 48],
    [2, 210, 470, 146, 48],
  ]
  const result = withLocalReview(clear, { ...base, geometry: { A: top, B: rail, C: grid } }, [], [])
  assert.deepEqual(result.redraw, ['B', 'C'])
  assert.equal(result.local?.hits.length, 3)
  assert.ok(result.local?.hits.every((h) => h.similarLayout && !h.similarStyle))
  const controls = [
    [2, 16, 26, 343, 44],
    [2, 18, 645, 340, 46],
  ]
  assert.equal(sharedComposition(composition(controls), composition(controls)), '')
  assert.equal(sharedComposition(composition(top), composition([rail[0], [2, 92, 145, 230, 44]])), '')
  assert.equal(
    sharedComposition(
      composition(top),
      composition([grid[0], [2, 20, 265, 149, 46], [2, 183, 265, 140, 46]]),
    ),
    '',
  )
})

test('多角色用色、层次、控件或字体共同近似才命中，允许仅共享一种颜色', () => {
  const v = {
    ...sampleLooks[0],
    canvas: '#f6f6f6',
    ink: '#232425',
    surface: '#ffffff',
    primary: '#a84028',
    accent: '#237650',
  }
  const base = palette(v)
  assert.match(
    sharedStyle(base, palette({ ...v, primary: '#983623', accent: '#296c4f', name: '改名' })),
    /主辅/,
  )
  assert.match(sharedStyle(base, palette({ ...v, primary: v.accent, accent: v.primary })), /互换/)
  assert.equal(sharedStyle(base, palette({ ...v, primary: '#4926c3' })), '')
  assert.equal(sharedStyle(base, palette({ ...v, accent: '#feca25' })), '')
  assert.equal(sharedStyle(base, palette({ ...v, canvas: v.ink, ink: v.canvas })), '')
})

test('模型放行时本机仍可否决，在同一最小重画集内合并冲突，不改写看图依据', () => {
  const newer = { ...base, geometry: { ...base.geometry, C: split } }
  const review = structuredClone(clear)
  review.checks[0].similarStyle = true
  const result = withLocalReview(review, newer, [], [])
  assert.deepEqual(result.redraw, ['A'])
  assert.deepEqual(result.checks, review.checks)
  assert.equal(conflicts(result).length, 2)
  assert.equal(passedReview([{ ...result, checks: clear.checks, redraw: [] }]), false)
  assert.equal(passedReview([withLocalReview(clear, base, [], [])]), true)
  assert.equal(passedReview([clear]), true)
  const previous = withLocalReview(clear, base, [{ ...base, geometry: { B: split } }], [])
  assert.deepEqual(previous.redraw, ['A'])
  assert.equal(previous.local?.hits[0].pair, 'A/H2')
})

test('手动更换只对目标卡补查旧稿和其他项目，旧项目没有测量数据仍可正常比对', () => {
  const next = { ...base, geometry: { ...base.geometry, A: split } }
  const verdict = withLocalReview(clear, next, [], [base, base], { key: 'A', original: base })
  assert.deepEqual(verdict.redraw, ['A'])
  assert.deepEqual(
    verdict.local?.hits.map((h) => h.pair),
    ['A/OLD', 'A/W1', 'A/W4'],
  )
  assert.deepEqual(
    conflicts(verdict).map((h) => h.pair),
    ['A/OLD', 'A/LOCAL'],
  )
  assert.equal(JSON.stringify(verdict).includes(base.cards[0].title), false)
  assert.doesNotThrow(() => withLocalReview(clear, next, [], [{ ...base, geometry: undefined }]))
})

const poster: FrameLayout = [
  [0, 0, 0, 375, 706],
  [0, 0, 80, 375, 368],
  [1, 14, 86, 160, 44],
  [1, 58, 156, 230, 32],
  [2, 14, 615, 226, 50],
  [2, 258, 615, 106, 50],
]
const inset: FrameLayout = [
  [0, 20, 76, 335, 318],
  [1, 78, 116, 170, 40],
  [1, 100, 320, 185, 22],
  [2, 16, 632, 343, 46],
]
const originalSurface = {
  ...sampleLooks[0],
  display: 'mono' as const,
  corners: 'small' as const,
  canvas: '#13171c',
  surface: '#1b2226',
  ink: '#f8f8f8',
  primary: '#ddea63',
  accent: '#62d6db',
}
const recolored = {
  ...originalSurface,
  corners: 'square' as const,
  primary: '#72ebbf',
  accent: '#eda029',
}

test('不同强调色和底部动作下，结合实测主区域识别同一视觉系统', () => {
  const a = palette(originalSurface, poster)
  const b = palette(recolored, inset)
  assert.equal(sharedStyle(palette(originalSurface), palette(recolored)), '')
  assert.match(sharedStyle(a, b), /大面积内容区/)
  assert.equal(sharedStyle(a, b), sharedStyle(b, a))
  assert.equal(sharedStyle(a, palette(recolored, inset.toReversed())), sharedStyle(a, b))
  const current = { ...base, geometry: { A: inset }, visuals: { A: recolored } }
  const peer = { ...base, geometry: { A: poster }, visuals: { A: originalSurface } }
  const result = withLocalReview(clear, current, [], [peer])
  assert.deepEqual(result.redraw, ['A'])
  assert.equal(result.local?.hits[0].similarStyle, true)
  assert.equal(result.local?.hits[0].similarLayout, false)
  assert.deepEqual(
    conflicts(result).map((h) => h.pair),
    ['A/LOCAL'],
  )
  assert.deepEqual(result.checks, clear.checks)
  assert.deepEqual(withLocalReview(clear, { ...current, visualMode: 'shared' }, [], [peer]).redraw, [])
})

test('主色和轮廓很近时改字体或辅助色，仍核对实测区域', () => {
  const pale = {
    ...originalSurface,
    canvas: '#f0f5f8',
    surface: '#ffffff',
    ink: '#172330',
    display: 'sans' as const,
    corners: 'large' as const,
    primary: '#235a84',
  }
  const other = {
    ...pale,
    display: 'rounded' as const,
    corners: 'pill' as const,
    primary: '#255d93',
    accent: '#b85218',
  }
  assert.match(sharedStyle(palette(pale, poster), palette(other, inset)), /大面积内容区/)
  assert.equal(sharedStyle(palette(pale, poster), palette({ ...other, primary: '#8a2217' }, inset)), '')
})

test('插图与密集文本、错开的区域、空容器、不同轮廓或明暗关系不因局部配色被拦', () => {
  const a = palette(originalSurface, poster)
  for (const boxes of [
    [inset[0], [1, 44, 84, 68, 12], inset[3]],
    [inset[0], [1, 95, 501, 140, 38], inset[3]],
    [[0, 20, 326, 335, 318], [1, 40, 338, 206, 35], inset[3]],
    [[0, 32, 60, 144, 318], inset[1], inset[3]],
    [[0, 0, 0, 375, 706], inset[1], inset[3]],
    [inset[0], inset[3]],
    [],
  ])
    assert.equal(sharedStyle(a, palette(recolored, boxes)), '')
  assert.equal(sharedStyle(a, palette({ ...recolored, corners: 'large' }, inset)), '')
  assert.equal(sharedStyle(a, palette({ ...recolored, primary: '#39557e' }, inset)), '')
  assert.equal(sharedStyle(a, palette({ ...recolored, surface: '#556778' }, inset)), '')
})

test('保留宽面板相近但主操作不在同一区域或主色相反的探索稿', () => {
  const a = palette(originalSurface, poster)
  const content = inset.slice(0, 3)
  for (const action of [
    [2, 16, 348, 343, 46],
    [2, 228, 634, 120, 46],
    [2, 16, 560, 343, 112],
  ])
    assert.equal(sharedStyle(a, palette(recolored, [...content, action])), '')
  const cool = { ...originalSurface, primary: '#724980' }
  const warm = { ...recolored, primary: '#1c5839' }
  assert.equal(sharedStyle(palette(cool, poster), palette(warm, inset)), '')
})

test('跨项目命中时两个维度都重新构思，已看图的本项目组合只改重复项', () => {
  const a = { pair: 'B/W3', similarLayout: false, similarStyle: true, evidence: '控件造型相近' }
  const b = { pair: 'A/H1', similarStyle: false, similarLayout: true, evidence: '页面结构重复' }
  const flag = conflicts({ ...clear, local: { workspaceScreens: 3, hits: [a] } })
  assert.equal(flag[0].pair, 'B/LOCAL')
  assert.equal(redesignScope(flag), 'both')
  assert.equal(redesignScope([{ ...b, pair: 'B/LOCAL' }]), 'both')
  assert.equal(redesignScope([b]), 'layout')
  assert.equal(redesignScope([{ ...a, pair: 'A/C' }]), 'style')
  assert.equal(redesignScope([b, { ...a, pair: 'A/C' }]), 'both')
  assert.equal(redesignScope(), 'both')
})

const mirrorX = (b: FrameLayout) => b.map(([role, x, y, w, h]) => [role, 375 - x - w, y, w, h])
const pairedColumns: FrameLayout = [
  [0, 8, 124, 124, 380],
  [0, 140, 124, 227, 380],
  [1, 14, 168, 106, 26],
  [1, 14, 303, 106, 24],
  [1, 14, 426, 106, 22],
  [1, 155, 191, 134, 32],
  [1, 155, 321, 142, 34],
  [2, 14, 590, 340, 52],
]
test('两栏的窄列索引和相邻大字组应同时存在，换主次、镜像或改小字不凭单列推断', () => {
  const a = composition(pairedColumns)
  const moved = pairedColumns.map(([k, x, y, w, h]) => [k, x, y - 40, w, h])
  assert.match(sharedComposition(a, composition(moved.toReversed())), /纵向索引/)
  const mirrored = composition(mirrorX(pairedColumns))
  assert.equal(sharedComposition(a, mirrored), '')
  assert.match(sharedComposition(mirrored, composition(mirrorX(moved))), /纵向索引/)
  for (const idx of [0, 1, 2, 3, 4, 5, 6, 7]) {
    assert.equal(sharedComposition(a, composition(pairedColumns.filter((_, i) => i !== idx))), '')
  }
  assert.equal(
    sharedComposition(a, composition(pairedColumns.map(([k, x, y, w, h]) => [k, x, y, w, k === 1 ? 18 : h]))),
    '',
  )
})
const openFeature: FrameLayout = [
  [0, 10, 67, 355, 284],
  [1, 26, 164, 78, 21],
  [1, 16, 370, 280, 33],
  [1, 20, 456, 84, 18],
  [1, 144, 456, 64, 18],
  [1, 262, 456, 72, 17],
  [2, 20, 556, 335, 50],
]
test('上部稀疏大图、大标题、横排信息与主操作的次序相同才视作重复', () => {
  const a = composition(openFeature)
  const close = openFeature.map(([k, x, y, w, h]) => [k, x, y + 38, w, h])
  assert.match(sharedComposition(a, composition(close.toReversed())), /上部主视觉/)
  for (const idx of [0, 2, 3, 4, 5, 6]) {
    assert.equal(sharedComposition(a, composition(openFeature.filter((_, i) => i !== idx))), '')
  }
  const panelText: FrameLayout = Array.from({ length: 5 }, (_, i) => [1, 40, 92 + i * 42, 278, 34])
  assert.equal(sharedComposition(a, composition([...openFeature, ...panelText])), '')
  const headingFirst = openFeature.map(([k, x, y, w, h], i) => [k, x, i === 2 ? 20 : y, w, h])
  assert.equal(sharedComposition(a, composition(headingFirst)), '')
  assert.equal(sharedComposition(a, composition(pairedColumns)), '')
})
test('只有强调色变化时，额外核对字形、控件形态、主色和实际宽按钮尺寸', () => {
  const changed = { ...originalSurface, accent: '#a53225' }
  const a = palette(originalSurface, poster)
  const move: FrameLayout = [[2, 15, 467, 209, 49]]
  assert.match(sharedStyle(a, palette(changed, move)), /宽按钮尺寸/)
  assert.equal(sharedStyle(a, palette(changed, [])), '')
  assert.equal(sharedStyle(a, palette({ ...changed, display: 'serif' }, move)), '')
  assert.equal(sharedStyle(a, palette({ ...changed, corners: 'pill' }, move)), '')
  assert.equal(sharedStyle(a, palette({ ...changed, primary: '#187a57' }, move)), '')
  assert.equal(sharedStyle(a, palette(changed, [[2, 155, 468, 200, 48]])), '')
})

test('浅色内容与底色对调时同时核对实际操作位置、层级和轮廓', () => {
  const ink = {
    ...originalSurface,
    canvas: '#fffefe',
    surface: '#ecf1f4',
    ink: '#182331',
    primary: '#276298',
    display: 'sans' as const,
    corners: 'pill' as const,
  }
  const reversed = { ...ink, canvas: ink.surface, surface: ink.canvas, primary: '#255789', accent: '#df8108' }
  const side: FrameLayout = [
    [2, 210, 602, 136, 44],
    [2, 154, 450, 186, 48],
  ]
  const wide: FrameLayout = [
    [2, 24, 591, 327, 50],
    [2, 34, 473, 307, 46],
  ]
  const one = palette(ink, side)
  assert.match(sharedStyle(one, palette(reversed, wide)), /底色对调/)
  assert.equal(sharedStyle(palette(reversed, wide), one), sharedStyle(one, palette(reversed, wide)))
  for (const variant of [
    { ...reversed, ink: '#4d6a25' },
    { ...reversed, corners: 'square' as const },
    { ...reversed, primary: '#7d2622' },
    { ...reversed, display: 'mono' as const },
  ]) {
    assert.equal(sharedStyle(one, palette(variant, wide)), '')
  }
  for (const items of [
    [],
    wide.slice(0, 1),
    [...wide, [2, 50, 354, 118, 44]],
    wide.map(([k, x, y, w, h]) => [k, x, y - 174, w, h]),
  ]) {
    assert.equal(sharedStyle(one, palette(reversed, items)), '')
  }
})

test('双操作在同一行时需要比例、顺序、高度、字体和明暗层次共同匹配', () => {
  const changed = { ...originalSurface, corners: 'square' as const, primary: '#eaa947', accent: '#4681e6' }
  const controls: FrameLayout = [
    [2, 204, 562, 147, 50],
    [2, 14, 562, 181, 50],
  ]
  const old = palette(originalSurface, poster.slice(-2))
  const example: FrameLayout = [
    [2, 234, 558, 123, 48],
    [2, 18, 558, 204, 48],
  ]
  const pair = palette(changed, example)
  assert.match(sharedStyle(old, pair), /底部主次操作/)
  assert.equal(sharedStyle(old, pair), sharedStyle(pair, old))
  assert.equal(sharedStyle(old, palette({ ...changed, display: 'sans' }, example)), '')
  assert.equal(sharedStyle(old, palette({ ...changed, primary: '#394336' }, example)), '')
  for (const rows of [
    controls,
    mirrorX(example),
    example.slice(0, 1),
    [...example, [2, 16, 355, 126, 40]],
    example.map(([k, x, y, w, h]) => [k, x, y, w, h + 18]),
    [example[0], [2, 25, 594, 209, 50]],
  ])
    assert.equal(sharedStyle(old, palette(changed, rows)), '')
})
