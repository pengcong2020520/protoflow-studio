import type { Variant } from './contracts'
import { initialRules, type Project } from './project'
const flex = 'display:flex;align-items:center;justify-content:space-between;'
const tile = 'background:#fff;border-radius:20px;padding:18px;'
function div(css: string, html: string) {
  return '<div style="' + css + '">' + html + '</div>'
}
function line(text: string, size = 14, css = '') {
  return div('font-size:' + size + 'px;' + css, text)
}
function row(a: string, b: string, css = '') {
  return div(
    flex + css,
    (a.includes('<') ? a : '<span>' + a + '</span>') + (b.includes('<') ? b : '<span>' + b + '</span>'),
  )
}
const items = [
  ['晨间跑步', '07:30', '30 分钟', '#ed7b49'],
  ['阅读时光', '12:00', '20 页', '#8777cd'],
  ['补充水分', '15:00', '500 ml', '#4289d7'],
  ['睡前冥想', '22:00', '10 分钟', '#13a788'],
]
const weekdays = '一二三四五六日'.split('')
const colors = ['#14644f', '#272643', '#2855ce']
const titles = ['今日清单', '专注卡片', '数据看板']
const rationales = [
  '按时间安排今日习惯，逐项打卡',
  '聚焦当下的一件事，轻点开始专注',
  '从每周趋势找到需要坚持的习惯',
]
function exampleHtml(i: number) {
  const color = colors[i],
    focus = i === 1
  const top = row(
    '<b>9:41</b>',
    div(
      flex + 'gap:7px',
      div('font-size:10px;letter-spacing:-1px', '▂▄▆') +
        div('width:20px;height:10px;background:currentColor;border-radius:3px', ''),
    ),
    'padding:0 6px 21px',
  )
  const btn = (label: string, css = '') =>
    '<button data-action="go" style="border:0;border-radius:15px;width:100%;padding:16px;background:' +
    color +
    ';color:white;font-size:16px;font-weight:600;' +
    css +
    '">' +
    label +
    '</button>'
  const days = div(
    flex + 'margin:18px 0',
    weekdays
      .map((d, i) =>
        div(
          'width:39px;padding:7px 0;text-align:center;border-radius:25px;' +
            (i === 2 ? 'background:' + color + ';color:white' : 'color:#81877f'),
          line(d, 12) + line(String(14 + i), 16, 'font-weight:600;margin-top:8px'),
        ),
      )
      .join(''),
  )
  const list = items
    .map(([name, time, num, col], idx) =>
      row(
        row(
          div(
            'display:grid;place-items:center;width:42px;height:42px;background:' +
              col +
              '16;border-radius:13px;color:' +
              col +
              ';font-size:23px',
            ['↳', '▤', '◒', '≋'][idx],
          ),
          '<div><b style="font-size:16px">' +
            name +
            '</b>' +
            line(time + '　·　' + num, 12, 'color:#8e9694') +
            '</div>',
          'gap:12px',
        ),
        div(
          'border:1.5px solid #dfe6e2;width:25px;height:25px;border-radius:50%;text-align:center;' +
            (idx < 2 ? 'background:#1b8566;color:white' : ''),
          idx < 2 ? '✓' : '',
        ),
        tile + 'padding:14px 15px;margin-bottom:9px',
      ),
    )
    .join('')
  const a =
    row(line('今天，周三', 26, 'font-weight:750'), line('6 月 16 日', 14, 'color:#86928d')) +
    days +
    div(
      'background:#d9efe5;border-radius:20px;padding:18px;margin:12px 0 20px',
      row('<b>今日进度</b>', '2 / 4') +
        div(
          'background:#fff9;height:8px;margin-top:15px;border-radius:9px',
          div('background:#29896b;border-radius:9px;width:50%;height:100%', ''),
        ),
    ) +
    list +
    btn('查看习惯详情', 'margin-top:10px')
  const b =
    row(
      '<b style="font-size:21px">心流</b>',
      line('第 12 天', 13, 'border:1px solid #ffffff44;padding:5px 13px;border-radius:21px'),
    ) +
    div(
      'margin:34px 0 24px;text-align:center',
      line('当 前 习 惯', 13, 'opacity:.72') + line('静心阅读', 30, 'font-weight:600;margin:6px 0'),
    ) +
    div(
      'width:256px;height:256px;margin:22px auto 28px;border-radius:100%;background:conic-gradient(#d5d3ff,#a397ee 70%,#ffffff22 70%);padding:9px;box-shadow:0 0 55px #a294eb3d',
      div(
        'height:100%;border-radius:100%;display:grid;place-content:center;background:#343259;text-align:center',
        line('20:00', 54, 'letter-spacing:-2px;font-weight:500') +
          line('专注时长 · 分钟', 14, 'color:#b4aed6'),
      ),
    ) +
    btn('开始专注', 'background:#dbd5ff;color:#292846;border-radius:45px') +
    row(line('接下来', 14, 'opacity:.62'), line('02 / 04', 13, 'opacity:.65'), 'margin:30px 0 12px') +
    row('补充水分', '15:00', 'border-radius:18px;padding:17px 20px;background:#ffffff13')
  const chart =
    row('本周打卡', '6.14 – 6.20', 'font-size:14px') +
    line('<b>18</b> <span style="font-size:14px">次　　较上周 + 20%</span>', 34, 'margin:10px 0') +
    row(
      weekdays
        .map((w, j) =>
          div(
            'width:29px;text-align:center;',
            div(
              'width:100%;height:' +
                [44, 68, 88, 54, 76, 45, 38][j] +
                'px;border-radius:7px;margin-bottom:9px;background:' +
                (j === 2 ? '#fdc46d' : '#ffffff65'),
              '',
            ) + w,
          ),
        )
        .join(''),
      '',
      'align-items:end;font-size:12px',
    )
  const c =
    row(
      line('习惯洞察', 25, 'font-weight:700'),
      line('本周　⌄', 14, 'padding:6px 13px;background:white;border-radius:15px'),
    ) +
    div(tile + 'background:#3662d8;color:white;margin:20px 0 16px;padding:20px', chart) +
    row(
      ...(['连续打卡', '完成率'].map((x, j) =>
        div(
          tile + 'width:48%',
          line(x, 13, 'color:#6b7495') + line(j ? '86%' : '12 天', 24, 'font-weight:700;margin-top:4px'),
        ),
      ) as [string, string]),
    ) +
    line('习惯明细', 17, 'font-weight:bold;margin:20px 0 10px') +
    items
      .slice(0, 2)
      .map(([name, , , col], j) =>
        row(
          name,
          row(
            div(
              'width:126px;height:8px;background:#e8ebf3;border-radius:5px',
              div('width:' + (j ? 66 : 92) + '%;height:8px;border-radius:5px;background:' + col, ''),
            ),
            j ? '66%' : '92%',
            'gap:10px',
          ),
          'padding:10px 0;font-size:14px',
        ),
      )
      .join('') +
    btn('查看周报', 'margin-top:16px')
  return div(
    'width:375px;height:706px;padding:14px 22px;background:' +
      ['#f5f8f6', 'linear-gradient(155deg,#484374,#23213f 68%)', '#f3f6fd'][i] +
      ';color:' +
      (focus ? 'white' : '#1f2936') +
      ';line-height:1.4',
    top + [a, b, c][i],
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
    { from: 'agent', text: '我准备了三个首屏方向。可以选一个继续设计，也可以勾选多个方案融合。' },
  ],
  refs: [],
  selected: '',
  rounds: [
    {
      id: 'sample',
      parent: '',
      depth: 1,
      kind: '探索方案',
      nodeId: '',
      version: 0,
      cards: examples,
      complete: true,
    },
  ],
  versions: [],
}
