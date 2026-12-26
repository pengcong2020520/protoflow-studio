// Offline tutorial only. These pages have no model round IDs. They are never
// considered by the live generator or used as candidate styles for real projects.
import { demo } from '../shared/example'
import { faces, radii } from '../shared/visual'
import type { Variant, Visual } from '../shared/contracts'

const pages = {
  'habit-locked': {
    title: '今天的习惯',
    caption: '周五 · 早上好',
    value: '2 / 3',
    detail: '今天还有一项习惯',
    rows: [
      ['07:30　晨间喝水', '已完成'],
      ['12:15　午间散步', '已完成'],
      ['20:00　睡前阅读', '待完成'],
    ],
  },
  record: {
    title: '睡前阅读',
    caption: '习惯详情 · 每晚 20:00',
    value: '5 天',
    detail: '本周已经完成的天数',
    rows: [
      ['每次目标', '25 分钟'],
      ['本周累计', '125 分钟'],
      ['今天计划', '20:00 – 20:25'],
    ],
  },
  timer: {
    title: '专注计时',
    caption: '睡前阅读 · 今日计划',
    value: '25:00',
    detail: '用一段安静的时间读书',
    rows: [
      ['计划开始', '20:00'],
      ['预计结束', '20:25'],
      ['完成后', '记录本次阅读'],
    ],
  },
  week: {
    title: '每周报告',
    caption: '最近七天 · 上周六至今天',
    value: '17 次',
    detail: '三项习惯累计打卡',
    rows: [
      ['晨间喝水', '7 次'],
      ['午间散步', '5 次'],
      ['睡前阅读', '5 次'],
    ],
  },
}
type Sample = keyof typeof pages
function actions(key: Sample): Variant['actions'] {
  const go = (actionId: string, label: string) => ({
    actionId,
    label,
    kind: 'navigate' as const,
    suggestedTargetTitle: label,
    stateDesc: '',
  })
  if (key === 'habit-locked') return [go('record', '习惯详情'), go('week', '每周报告')]
  const back = {
    actionId: 'back',
    kind: 'back' as const,
    label: '返回',
    suggestedTargetTitle: '',
    stateDesc: '回到上一级',
  }
  if (key === 'record') return [back, go('timer', '专注计时')]
  const timer = key === 'timer'
  return [
    back,
    {
      actionId: 'details',
      kind: 'inline-state',
      label: timer ? '查看计时说明' : '查看统计说明',
      suggestedTargetTitle: '',
      stateDesc: timer
        ? '示例计时为 25 分钟，结束后记录一次睡前阅读。'
        : '统计最近七天完成的习惯，同一习惯每天最多记录一次。',
    },
  ]
}

function page(key: Sample, index: number, visual: Visual, buttons: Variant['actions']) {
  const { title, caption, value, detail, rows } = pages[key]
  const { canvas, surface, primary, onPrimary, ink, display, corners } = visual
  const render = (i: number, filled = false) => {
    const action = buttons[i]
    return `<button data-action="${action.actionId}" style="flex:1;border:0;min-height:48px;font-weight:600;font-size:15px;border-radius:${radii[corners]}px;color:${filled ? onPrimary : ink};background:${filled ? primary : surface}">${action.label}</button>`
  }
  const home = key === 'habit-locked'
  const lead = home
    ? '<span>' + caption + '</span><b>日常</b>'
    : '<div style="display:flex;width:44px">' + render(0) + '</div><span>' + caption + '</span>'
  const header =
    '<header style="display:flex;min-height:44px;align-items:center;justify-content:space-between;font-size:13px">' +
    lead +
    '</header>'
  const summary = `<strong style="display:block;font-size:54px;line-height:1.2;color:${primary}">${value}</strong><span style="font-size:14px">${detail}</span>`
  const list = rows
    .map(
      ([label, text], i) =>
        `<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid ${ink}26;min-height:58px;gap:8px"><span>${index === 2 ? '0' + (i + 1) + '　' : ''}${label}</span><b>${text}</b></div>`,
    )
    .join('')
  const layouts = [
    `<section style="margin:38px 0 30px;padding-left:16px;border-left:4px solid ${primary}">${summary}</section>${list}`,
    `<section style="margin:20px auto;width:208px;height:208px;display:flex;flex-direction:column;gap:6px;justify-content:center;align-items:center;border:5px solid ${primary};border-radius:50%">${summary}</section>${list}`,
    `<section style="margin:18px 0">${list}</section><section style="margin-top:18px;padding:20px 0;border-top:3px solid ${primary};text-align:right">${summary}</section>`,
  ]
  return `<main style="width:375px;height:706px;display:flex;flex-direction:column;padding:24px;font-size:15px;line-height:1.5;background:${canvas};color:${ink};font-family:${faces[display]}">${header}<h1 style="margin:28px 0 0;font-size:30px">${title}</h1>${layouts[index]}<footer style="display:flex;gap:12px;margin-top:auto">${home ? render(0, true) + render(1) : render(1, true)}</footer></main>`
}

export function samplePages() {
  return Object.keys(pages).map((id) => {
    const key = id as Sample
    const round = structuredClone(demo.rounds[0])
    round.id = 'offline-' + id
    round.cards.forEach((card, i) => {
      const visual = round.visuals?.[card.variantKey]
      if (!visual) throw Error('示例缺少视觉规范')
      const layout = ['进度摘要', '环形焦点', '清单优先'][i]
      card.title = layout + ' · ' + pages[key].title
      card.recipe = {
        layoutSkeleton: ['summary', 'dial', 'list'][i],
        infoDimension: pages[key].title,
        interactionModel: '示例导航',
      }
      card.designRationale = [
        '先看摘要，顺序查看明细。',
        '用环形仪表突出当前进度。',
        '先核对每项记录，再查看汇总。',
      ][i]
      card.actions = actions(key)
      card.htmlFragment = page(key, i, visual, card.actions)
    })
    return { id, round }
  })
}
