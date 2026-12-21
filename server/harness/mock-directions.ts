import type { Visual } from '../../shared/contracts'
import { sampleLooks, exampleHtml } from '../../shared/example'
import { faces, radii } from '../../shared/visual'

// Extra local examples for the same habit brief. The online workflow never
// reads these fixtures.
const looks: Record<
  string,
  [string, string, string, string, string, string, Visual['display'], Visual['corners']]
> = {
  dialogue: ['薄荷私语', '#EFFAF6', '#143C37', '#076A54', '#FFFFFF', '#C3EDDB', 'rounded', 'large'],
  rail: ['红黑标尺', '#FFFFFF', '#101112', '#DA2218', '#FFFFFF', '#FFCE29', 'sans', 'square'],
  deck: ['暮光唱片', '#29112F', '#FFF3F7', '#FFBBDC', '#421939', '#9F52BD', 'serif', 'pill'],
  console: ['磷光字符', '#061F17', '#A3E5A0', '#7CFF94', '#092319', '#54AB66', 'mono', 'square'],
  map: ['钴蓝坐标', '#153EA6', '#F3F8FF', '#FCF5DF', '#153EA6', '#F7D263', 'sans', 'small'],
  calendar: ['奶油月历', '#FCF1F4', '#402134', '#8B4178', '#FFFFFF', '#FFCCA0', 'rounded', 'large'],
  shelf: ['山野木刻', '#E7EACA', '#263518', '#3C5A21', '#FFFFFF', '#D6B87D', 'serif', 'small'],
  poster: ['鎏金舞台', '#15120D', '#FFF7E4', '#E0B163', '#17100A', '#C48930', 'sans', 'square'],
  accordion: ['彩虹折页', '#FFF4D8', '#1B1428', '#4B3097', '#FFFFFF', '#FFA27B', 'mono', 'large'],
}
export function sampleLook(i: number, d?: { key: string; brief: string; layout: string }): Visual {
  const choice = d && looks[d.key]
  if (!choice || !d) return sampleLooks[i]
  const [name, canvas, ink, primary, onPrimary, accent, display, corners] = choice
  return {
    name,
    canvas,
    ink,
    primary,
    onPrimary,
    accent,
    display,
    corners,
    surface: canvas,
    motif: d.layout,
    treatment: d.brief,
  }
}

export function offlineLayout(i: number, v: Visual, key?: string) {
  if (!key || !looks[key]) return exampleHtml(i, v)
  const { canvas: bg, primary: fg, ink, onPrimary, accent } = v
  const text = faces[v.display],
    radius = radii[v.corners] + 'px'
  const panel = (css: string, html: string) => '<div style="' + css + '">' + html + '</div>'
  const btn = (css = '') =>
    '<button data-action="go" style="border:0;font-size:16px;font-weight:600;background:' +
    fg +
    ';color:' +
    onPrimary +
    ';border-radius:' +
    radius +
    ';padding:15px;' +
    css +
    '">' +
    ['查看习惯详情', '开始专注', '查看周报'][i] +
    '</button>'
  const list = ['晨间跑步', '补充水分', '静心阅读', '睡前冥想']
  const base =
    'height:706px;width:375px;position:relative;overflow:hidden;padding:22px;background:' +
    bg +
    ';color:' +
    ink +
    ';font-family:' +
    text +
    ';'
  const title = (s: string) => panel('font-size:30px;font-weight:800;margin-bottom:32px;', s)
  const bubbles = [
    '早安，今天想坚持什么？',
    '我想把每天的阅读坚持下去。',
    '好，先留出 20 分钟。',
    '还有哪些习惯？',
    '跑步、喝水已完成。\n接下来是阅读，晚上还有冥想。',
  ]
  switch (key) {
    case 'dialogue':
      return panel(
        base,
        title('习惯伙伴') +
          bubbles
            .map((s, j) =>
              panel(
                'width:76%;border-radius:22px;padding:17px;font-size:16px;white-space:pre-line;margin-bottom:30px;' +
                  (j % 2
                    ? 'margin-left:auto;background:' + fg + ';color:' + onPrimary
                    : 'background:' + accent),
                s,
              ),
            )
            .join('') +
          btn('position:absolute;bottom:24px;left:64px;right:64px'),
      )
    case 'rail':
      return panel(
        base + 'padding:0',
        panel(
          'position:absolute;inset:0 auto 0 0;width:85px;background:' +
            ink +
            ';color:' +
            bg +
            ';font-weight:800;padding:32px 12px;',
          list
            .map((s, j) =>
              panel('margin:18px 0 94px;opacity:' + (j === 2 ? 1 : 0.6), '0' + (j + 1) + '<br>' + s),
            )
            .join(''),
        ) +
          panel(
            'margin-left:85px;padding:30px 18px;',
            panel('font-size:94px;line-height:1;font-weight:900;color:' + fg, '03') +
              title('静心阅读') +
              panel(
                'padding:120px 0 30px;border-top:4px solid;font-weight:800;font-size:68px;letter-spacing:-4px',
                '20:00',
              ) +
              '每日目标　20 页' +
              btn('margin-top:110px;width:100%'),
          ),
      )
    case 'deck':
      return panel(
        base + 'background:radial-gradient(circle at 75% 40%,' + accent + ',transparent 56%),' + bg,
        title('我的一周') +
          [2, 1, 0]
            .map((j) =>
              panel(
                'position:absolute;left:40px;top:' +
                  (142 - j * 13) +
                  'px;width:288px;height:370px;padding:30px;border-radius:28px;transform:rotate(' +
                  (j * 6 - 3) +
                  'deg);background:#ffffff20;border:1px solid #ffffff70;backdrop-filter:blur(12px);',
                j ? '' : '本周累计' + panel('font-size:96px;margin:40px 0', '18') + '连续 12 天　完成率 86%',
              ),
            )
            .join('') +
          btn('position:absolute;bottom:50px;left:94px;width:188px'),
      )
    case 'console':
      return panel(
        base + 'font-size:16px;',
        panel('padding:12px 0;border-block:1px dashed', 'HABIT OS　 /　06.16　WED') +
          panel('margin:45px 0;color:' + fg, '&gt; status --today<br><br>[########--------]　50%') +
          list
            .map((m, j) =>
              panel(
                'border-bottom:1px dotted;padding:14px 0;',
                j + '　' + m + '　　 ' + (j < 2 ? '[ OK ]' : '[ -- ]'),
              ),
            )
            .join('') +
          panel('margin:50px 0 16px', '&gt; open _') +
          btn('width:75%'),
      )
    case 'map':
      return panel(
        base +
          'background:linear-gradient(#ffffff20 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,#ffffff20 1px,transparent 1px) 0 0/24px 24px,' +
          bg,
        title('今日路径') +
          panel(
            'position:absolute;top:163px;left:76px;width:200px;height:350px;border:3px dashed;border-right:0;transform:skewY(-12deg)',
            '',
          ) +
          list
            .map((m, j) =>
              panel(
                'position:absolute;top:' +
                  [104, 235, 380, 498][j] +
                  'px;left:' +
                  [185, 38, 38, 175][j] +
                  'px;background:' +
                  bg +
                  ';border:2px solid;padding:13px;border-radius:7px;',
                '0' + (j + 1) + ' / ' + m,
              ),
            )
            .join('') +
          btn('position:absolute;top:382px;right:34px'),
      )
    case 'calendar':
      return panel(
        base,
        title('六月　/　2026') +
          panel(
            'display:grid;grid-template-columns:repeat(7,1fr);gap:8px;text-align:center;',
            '一二三四五六日'
              .split('')
              .map((d) => panel('opacity:.6', d))
              .join('') +
              Array.from({ length: 30 }, (_, j) =>
                panel(
                  'padding:9px 0;border-radius:24px;' +
                    (j === 15 ? 'background:' + fg + ';color:' + onPrimary : 'background:#ffffff90'),
                  String(j + 1),
                ),
              ).join(''),
          ) +
          panel(
            'position:absolute;bottom:0;left:0;right:0;border-radius:34px 34px 0 0;background:white;box-shadow:0 -12px 35px ' +
              accent +
              '55;padding:26px;',
            title('第 3 周') + '18 次打卡　 ·　 连续 12 天' + btn('width:100%;margin-top:36px'),
          ),
      )
    case 'shelf':
      return panel(
        base,
        title('我的书架') +
          list
            .map((s, j) =>
              panel(
                'border-bottom:8px solid;padding:30px 5px 10px;margin-bottom:20px;',
                'VOL. ' + (j + 1) + '　 ' + s,
              ),
            )
            .join('') +
          btn('width:100%'),
      )
    case 'poster':
      return panel(
        base +
          'text-align:center;background:radial-gradient(ellipse at 50% 27%,' +
          accent +
          '99,transparent 50%),' +
          bg,
        panel('margin:220px 0 100px;font-size:48px;', '静心阅读<br>20:00') + btn(),
      )
    default:
      return panel(
        base,
        title('本周一览') +
          list
            .map((s, j) =>
              panel(
                'padding:30px 20px;background:' +
                  (j % 2 ? accent : '#ffffff') +
                  ';font-size:22px;border-radius:18px',
                s + (j === 2 ? panel('margin:36px 0', btn()) : ''),
              ),
            )
            .join(''),
      )
  }
}
