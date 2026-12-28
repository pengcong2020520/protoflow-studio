// Maintainer-only, reproducible projection. Never run upstream code in the app.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) throw Error('请指定已安装的 ui-ux-pro-max 技能目录')
const revision = '336a501bafa5d34c3d91f39b45d35636d410252b'
function read(file, expected) {
  const text = readFileSync(join(root, file), 'utf8').replace(/\r\n?/g, '\n')
  if (createHash('sha256').update(text).digest('hex') !== expected)
    throw Error(file + ' 与审核版本不符，请先核对上游规则与许可')
  return text.split('\n')
}
read('SKILL.md', 'da9076af213b8cf93043cd80501dc45845713e9ba83dec2c1b4bdf797188e6df')
const quick = read(
  'references/quick-reference.md',
  '96abf9945ed3f0b14a304d45a4d0a1453cce37f8130977caad0940415167eb3c',
)
const pro = read(
  'references/pro-rules.md',
  'a70245dd2ddd295d363cb162269aa692fae82ace82f435caf91ef79f5433565f',
)
function rule(key) {
  const prefix = '- `' + key + '` - '
  const rows = quick.filter((line) => line.startsWith(prefix))
  if (rows.length !== 1) throw Error(key)
  return rows[0]
}
function polish(key) {
  const rows = pro.filter((line) => line.startsWith('| **' + key + '** |'))
  if (rows.length !== 1) throw Error(key)
  return '- ' + key + ' — ' + rows[0].split('|')[2].trim()
}
const output = [
  '# ui-ux-pro-max',
  '<!-- nextlevelbuilder/ui-ux-pro-max-skill@' + revision + ' · MIT · UI-UX-LICENSE.txt -->',
  '## 设计系统',
  ['visual-hierarchy', 'whitespace-balance', 'font-pairing', 'color-semantic', 'effects-match-style']
    .map(rule)
    .join('\n'),
  '## 触达与可读性',
  [
    'color-contrast',
    'color-not-decorative-only',
    'weight-hierarchy',
    'number-tabular',
    'line-height',
    'touch-target-size',
    'touch-spacing',
    'hover-vs-tap',
  ]
    .map(rule)
    .join('\n'),
  [
    'Section spacing hierarchy',
    'Vector-Only Assets',
    'Stroke Consistency',
    'Icon Alignment',
    'Icon Contrast',
    'Scroll and fixed element coexistence',
  ]
    .map(polish)
    .join('\n'),
  '## 状态与导航',
  ['state-preservation', 'error-feedback', 'success-feedback', 'progressive-disclosure'].map(rule).join('\n'),
]
process.stdout.write(output.join('\n\n') + '\n')
