import type { Variant, Visual } from './contracts'
import { initialRules, type Project } from './project'
import { faces, radii } from './visual'

export const sampleLooks: Visual[] = [
  {
    name: '日暮山行',
    canvas: '#F8F3E9',
    surface: '#F1E9D8',
    ink: '#312B24',
    primary: '#A63D22',
    onPrimary: '#FFFFFF',
    accent: '#DE9259',
    display: 'serif',
    corners: 'square',
    motif: '赭色落日与层叠山峦，地平线将日期和日程分开。',
    treatment: '大号衬线标题，纸色底和细线分栏。暖色标出今天的完成进度。',
  },
  {
    name: '极夜轨道',
    canvas: '#0C1024',
    surface: '#1C223E',
    ink: '#F1F4FF',
    primary: '#A2EBFF',
    onPrimary: '#061B2C',
    accent: '#9684FF',
    display: 'mono',
    corners: 'pill',
    motif: '发光轨道和环形刻度围绕剩余时长，进度点沿外圈移动。',
    treatment: '深蓝夜空，等宽计时数字，浅蓝高光与半透明边框。圆形控件呼应计时器。',
  },
  {
    name: '活力印刷',
    canvas: '#F1EEFF',
    surface: '#FFFFFF',
    ink: '#191825',
    primary: '#6844ED',
    onPrimary: '#FFFFFF',
    accent: '#D4FB57',
    display: 'rounded',
    corners: 'large',
    motif: '荧光色放射图案和粗体数字，配合彩色柱状图表现每周节奏。',
    treatment: '高饱和撞色，厚描边配硬投影，醒目的数字和大面积留白交替。',
  },
]
const titles = ['今日清单', '专注卡片', '数据看板']
const rationales = [
  '按时间安排今日习惯，逐项打卡',
  '聚焦当下的一件事，轻点开始专注',
  '从每周趋势找到需要坚持的习惯',
]
const items = [
  ['晨间跑步', '07:30', '30 分钟'],
  ['补充水分', '10:00', '500 ml'],
  ['静心阅读', '12:00', '20 页'],
  ['睡前冥想', '22:00', '10 分钟'],
]
const div = (style: string, html = '') => '<div style="' + style + '">' + html + '</div>'
const row = (a: string, b: string, style = '') =>
  div(
    'display:flex;align-items:center;justify-content:space-between;' + style,
    '<span>' + a + '</span><span>' + b + '</span>',
  )
const icon = (name: string) => '<i data-icon="' + name + '"></i>'

export function exampleHtml(i: number, v: Visual = sampleLooks[i]) {
  const { canvas, ink, primary, onPrimary, accent, surface } = v
  const font = 'font-family:' + faces[v.display] + ';'
  const radius = radii[v.corners]
  const rounded = 'border-radius:' + radius + 'px;'
  const box = 'border-radius:' + Math.min(24, radius) + 'px;'
  const base =
    'width:375px;height:706px;display:flex;flex-direction:column;position:relative;overflow:hidden;padding:24px;color:' +
    ink +
    ';background:' +
    canvas +
    ';'
  const button = (label: string) =>
    '<button data-action="go" style="border:0;min-height:54px;margin-top:auto;padding:0 20px;font-size:16px;font-weight:650;' +
    rounded +
    'color:' +
    onPrimary +
    ';background:' +
    primary +
    '">' +
    row(label, icon(i === 1 ? 'play' : 'arrow')) +
    '</button>'
  if (i === 0) {
    const landscape = div(
      'position:relative;overflow:hidden;height:164px;margin:18px -24px 0;background:linear-gradient(180deg,transparent,' +
        accent +
        '30);',
      div(
        'position:absolute;width:96px;height:96px;border-radius:50%;right:64px;top:14px;background:' + accent,
      ) +
        [
          [primary, 0.28, '0 40%,18% 29%,32% 38%,41% 52%,59% 55%,71% 64%,89% 45%,100% 30%'],
          [primary, 0.6, '0 70%,13% 49%,22% 43%,30% 42%,37% 49%,51% 65%,63% 74%,80% 56%,92% 52%,100% 49%'],
          [primary, 1, '0 51%,17% 61%,25% 63%,51% 81%,67% 77%,83% 65%,93% 63%,100% 61%'],
          [ink, 0.9, '0 68%,16% 83%,40% 94%,61% 92%,89% 76%,100% 69%'],
        ]
          .map(([color, alpha, points]) =>
            div(
              'position:absolute;inset:0;background:' +
                color +
                ';opacity:' +
                alpha +
                ';clip-path:polygon(' +
                points +
                ',100% 100%,0 100%)',
            ),
          )
          .join('') +
        div(
          'position:absolute;left:24px;top:12px;letter-spacing:3px;font-size:11px;font-weight:600;',
          '06 / 16',
        ),
    )
    const list = items
      .map(([name, time, num], idx) =>
        row(
          '<span style="font:14px Georgia;opacity:.76">' +
            time +
            '</span>　<b style="font-size:17px">' +
            name +
            '</b>',
          num +
            '　' +
            (idx < 2
              ? icon('check')
              : '<span style="display:inline-block;width:14px;height:14px;border:1px solid currentColor;border-radius:50%"></span>'),
          'height:59px;font-size:13px;border-top:1px solid ' +
            ink +
            '35;' +
            (idx < 2 ? 'color:' + primary : ''),
        ),
      )
      .join('')
    return div(
      base,
      row(
        '日 课　 /　 DAILY JOURNAL',
        icon('menu'),
        'border-bottom:1px solid;padding-bottom:13px;font-size:12px;letter-spacing:1px',
      ) +
        row(
          '<b>星期三</b>',
          '六月十六日',
          font + 'font-size:34px;margin-top:16px;align-items:baseline',
        ).replace('>六月十六日<', ' style="font-size:16px">六月十六日<') +
        landscape +
        row('<b>今日清单</b>', '已完成　2 / 4', 'margin:22px 0 11px;font-size:14px') +
        list +
        button('查看习惯详情'),
    )
  }
  if (i === 1) {
    const ring = div(
      'height:288px;width:288px;position:relative;display:grid;place-items:center;align-self:center;margin:26px 0 22px;' +
        'border-radius:50%;border:1px solid ' +
        primary +
        '33;box-shadow:0 0 65px ' +
        accent +
        '44,inset 0 0 44px ' +
        primary +
        '21;',
      div(
        'position:absolute;inset:12px;border-radius:50%;background:repeating-conic-gradient(' +
          primary +
          '97 0 0.6deg, transparent 0.6deg 6deg);mask:radial-gradient(transparent 65%,black 65%)',
      ) +
        div(
          'position:absolute;inset:27px;border-radius:50%;background:conic-gradient(' +
            accent +
            ',' +
            primary +
            ' 65%,' +
            primary +
            '1a 65%);mask:radial-gradient(transparent 68%,black 68%)',
        ) +
        div(
          'position:absolute;left:42px;top:204px;border-radius:50%;background:' +
            primary +
            ';width:14px;height:14px;box-shadow:0 0 20px ' +
            primary,
        ) +
        div(
          'text-align:center',
          div(font + 'font-size:49px;letter-spacing:-3px', '20:00') +
            div('font-size:12px;letter-spacing:3px;color:' + primary, '专注时长 · 分钟'),
        ),
    )
    return div(
      base + 'background:radial-gradient(ellipse at 70% 38%,' + accent + '26,transparent 58%),' + canvas,
      row('<b>' + icon('wave') + '　心流</b>', '连续 12 天', 'font-size:16px;') +
        div(
          'text-align:center;margin:28px 0 0;',
          div('font-size:12px;letter-spacing:4px;color:' + primary, '当 前 习 惯') +
            div('font-size:30px;font-weight:600;margin-top:6px;', '静心阅读'),
        ) +
        ring +
        row('下一项', '03 / 04', 'font-size:12px;opacity:.64;margin:0 0 10px') +
        row(
          '睡前冥想',
          '22:00',
          box + 'background:' + surface + ';padding:15px 20px;border:1px solid ' + ink + '18;',
        ) +
        button('开始专注'),
    )
  }
  const outline = box + 'border:2px solid ' + ink + ';box-shadow:3px 4px ' + ink + ';'
  const burst = Array.from({ length: 24 }, (_, j) => {
    const a = (j * Math.PI) / 12,
      r = j % 2 ? 34 : 50
    return (50 + r * Math.cos(a)).toFixed(1) + '% ' + (50 + r * Math.sin(a)).toFixed(1) + '%'
  }).join(',')
  const chart = div(
    outline + 'padding:20px;margin-top:22px;position:relative;background:' + primary + ';color:' + onPrimary,
    div(
      'position:absolute;right:13px;top:12px;width:90px;height:90px;display:grid;place-items:center;clip-path:polygon(' +
        burst +
        ');background:' +
        accent +
        ';color:' +
        ink +
        ';font:bold 19px Arial;transform:rotate(12deg)',
      '+20%',
    ) +
      div('font-size:15px;font-weight:600', '本周打卡') +
      div(
        'font-size:17px',
        '<b style="' + font + 'font-size:64px;letter-spacing:-4px;line-height:1.15;">18</b> 次',
      ) +
      div(
        'display:flex;align-items:end;justify-content:space-between;margin-top:14px',
        '一二三四五六日'
          .split('')
          .map((d, j) =>
            div(
              'width:29px;text-align:center;font-size:12px',
              div(
                'border:2px solid ' +
                  ink +
                  ';height:' +
                  [46, 68, 82, 48, 96, 44, 74][j] +
                  'px;background:' +
                  (j === 4 ? accent : onPrimary) +
                  ';border-radius:14px;margin-bottom:8px;',
              ) + d,
            ),
          )
          .join(''),
      ),
  )
  const metrics = div(
    'display:flex;gap:14px;margin:20px 0 24px',
    ['连续打卡', '完成率']
      .map((m, j) =>
        div(
          outline + 'flex:1;padding:13px 15px;background:' + (j ? surface : accent),
          m + div(font + 'font-size:28px;font-weight:800;', j ? '86%' : '12 天'),
        ),
      )
      .join(''),
  )
  return div(
    base,
    row('<b style="font-size:30px;letter-spacing:-1px;">习惯周报</b>', icon('calendar') + '　6.14 – 6.20') +
      chart +
      metrics +
      div('font-size:17px;font-weight:bold;margin-bottom:5px', '坚持排行') +
      ['晨间跑步', '静心阅读']
        .map((m, j) =>
          row(
            '0' + (j + 1) + '　<b>' + m + '</b>',
            j ? '5 天' : '7 天',
            'padding:9px 0;border-bottom:1px solid ' + ink + '40',
          ),
        )
        .join('') +
      button('查看周报'),
  )
}

export const examples: Variant[] = titles.map((title, i) => ({
  title,
  variantKey: (['A', 'B', 'C'] as const)[i],
  designRationale: rationales[i],
  recipe: {
    layoutSkeleton: ['checklist', 'focus-dial', 'metrics-grid'][i],
    infoDimension: ['schedule', 'time', 'trends'][i],
    interactionModel: ['check-in', 'start', 'drill-down'][i],
  },
  htmlFragment: exampleHtml(i),
  actions: [
    {
      actionId: 'go',
      kind: 'navigate',
      label: ['查看习惯详情', '开始专注', '查看周报'][i],
      suggestedTargetTitle: ['习惯详情', '专注计时', '每周报告'][i],
      stateDesc: '',
    },
  ],
}))
export const demo: Project = {
  id: 'demo',
  name: '习惯打卡 App',
  createdAt: '',
  rules: initialRules,
  messages: [
    { from: 'me', text: '为上班族设计一款习惯打卡 App。希望每天都能轻松记录，也能看到自己的进步。' },
    { from: 'agent', text: '先比较三种风格。只选风格可以继续尝试其他布局，选定首屏后也能直接展开下一层。' },
  ],
  refs: [],
  selected: '',
  rounds: [
    {
      id: 'sample',
      parent: '',
      depth: 1,
      kind: '视觉探索',
      visualMode: 'compare',
      visuals: { A: sampleLooks[0], B: sampleLooks[1], C: sampleLooks[2] },
      nodeId: '',
      version: 0,
      cards: examples,
      complete: true,
    },
  ],
  versions: [],
}
