// Maintainer-only projection. Print a reviewable Markdown snapshot to stdout.
// The app never has to discover an installed skill or run any of its programs.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) throw Error('请指定本机 cleverless-prototype-design 目录')
function read(name) {
  const lines = readFileSync(join(root, name + '.md'), 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
  return (...starts) =>
    starts
      .map((start) => {
        const rows = lines.filter((line) => line.startsWith(start))
        if (rows.length !== 1) throw Error(name + ' 中规则发生变化，请人工核对「' + start + '」')
        const text = rows[0].replace(/^(\d+\. |\- )/, '')
        if (/https?:|\/Users\/|\.mjs|\.py|\]\(|^#/i.test(text))
          throw Error('请核对包含外部引用的规则 ' + start)
        return '- ' + text
      })
      .join('\n')
}
const base = read('SKILL')
base('name: cleverless-prototype-design')
const style = read('references/style-and-motion')
const flow = read('references/interaction-taste')
const review = read('references/independent-review')
const output = [
  '# cleverless-prototype-design',
  '项目与用户的明确要求、品牌规范、已确认的选择优先。下列偏好仅用于本次任务，遵循本次输出契约。',
  base('- **首屏与排版效用**', '- **能力边界优先**'),
  '## 视觉方向',
  style('2. **一句设计北极星**', '- 首屏直接露出', '- 标题、范围、状态'),
  base('- **版面比例与质感表达**'),
  '## 绘制细节',
  style('- **色彩分层**', '- **字阶与数字**', '- **真实设计亮点**'),
  '留意以下可能影响主次与阅读的现象，结合任务与品牌判断。',
  style('- 同屏 ≥3', '- 同屏/同列表', '- 正文与列表', '- 装饰性彩底'),
  base('- **层级分明与组件复用**'),
  '## 操作连续',
  flow('- 契约复用', '- 尊重真实业务差异', '- 状态强一致'),
  base('- **模式身份与去向反馈**', '- **联动同步与实体隔离**'),
  '## 跨页事实',
  base('- **语义精准性**', '- **合法修改权**'),
  flow('- 作用域不同不得随意混淆'),
  '## 实图观察',
  review('1. **三秒第一眼判断**', '4. **可执行问题清单**'),
]
process.stdout.write(output.join('\n\n') + '\n')
