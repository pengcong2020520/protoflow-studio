import { publicFailure, PublicFailure } from '../errors'
import { projectRules } from '../../shared/project'
import { popsHistory } from '../../shared/destinations'
import { bindingIssue } from '../../shared/bindings'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { capture } from './review'
import { type Choice, readChoices, measuredChoices } from './choice-evidence'
import type { Browser, Page } from 'playwright'
import { H, W } from '../../shared/layout'
import { check, validate } from '../config/loader'
import { run } from '../harness/registry'
import { launchRenderer, loadOfflineDocument } from '../harness/renderer'
import { reviewPanorama } from './panorama-review'
import { frameDoc } from '../../shared/render'
import type { Graph } from '../../shared/contracts'
import { buttonKey, type Behavior, type slots } from '../../studio/behavior'

const task = `按提供的页面设计一份可运行的原型交互数据。整个项目共用同一组对象和状态。只产生 JSON 数据，不写代码。所有字符串均为纯文本。
各处汇总必须和实际明细使用同一统计范围。操作前后分别核对总数、分组、可见记录、折叠数量及当前项是否仍计入。不要重复扣减，也不要在状态变化后保留过期的局部计数。
进度条填充部件和纯百分比文字均用 property=fraction，value 写 {done}/{total}，部件设宽度，文字自动显示四舍五入的整数百分比，总数可变时同步更新分母，禁止查固定百分比表。零进度不要混用当前序号。列表数量多于可见行时，必须允许通过筛选、翻页或处理后轮换访问所有记录。操作记录后，上下游所有摘要不得再将该项当作待办。
区分浏览、编辑草稿、确认应用、保存四种状态。只浏览其他选项再返回，不得覆盖之前确认的结果。源数据和变换后结果若不同，要绑定正确的阶段数据并用短文字区分。进度达到目标或超过时，更新引导方向。变长的状态请用短文案，不挤压标题。若提供 revision，是用户在上版实测后提出的问题，逐项修复并新增覆盖问题的测试，保留其余已有效的功能。
所有示例对象切换时，不只改标题，要同步更新其所有可见上下文字段，草稿、进度及反馈。提交动作要有防止重复计数的条件。返回保留结果。操作引起外观变化时，给该对象每个相关图层逐一绑定 tint 或 scale；parts 给出名称、左上坐标、宽高和初始渐变。相同名称也可能是不同部件。重点检查同屏多视图、跨页预览及归档缩略图，避免只改文字或单层。未执行操作不得显示已完成。
parts 的图形部件还会注明图意与初始显隐。同组的独立标记或图层，包括初始透明的标记，都要分别用 visible 绑定到同一状态的不同值，让当前项出现、旧项消失，不能只让原标记消失。tracks 列出沿同一条线可移动的图形图层及图内有序坐标。仅对此类图层，位置随选择改变时必须绑定 property=pathPoint，target 用 tracks 内的对应编号，value 为从 1 开始的点序号（可用变量模板）。播放器把标记和线段一起移到对应位置。可同时绑定 tint，但只变色不能代替移动，不要输出路径、坐标或代码。\npages 中 p1 是首屏。buttons 的 to 不是空字符串时是自动跳转或返回，不写 events。其余每一个按钮都必须有且仅有一个 event，button 使用完整编号 p1b1 之类。texts 是可绑定的文字位置 p1t1 等（包括按钮内的文字）。parts 是可变化的图形部件。
initial 是扁平字符串键值数组。value 可用 {key} 替换变量，支持嵌套，如 {name.{sel}} 先取 sel 的值，再查 name.该值。initial 值本身只放字面量。所有用到的键须初始化，可用独立字段保存各实体的草稿和状态。
events 每项 feedback 是简短中文操作结果而非操作说明。可选 edit 为所编辑的变量名，点按打开文本框，确认后自动将输入写入该键，再执行 steps。不要覆盖输入。steps 依次执行，op=set 赋字符串，add 加有符号数字，cycle 在用 | 分隔的值中循环，undo 恢复最近一步（key 填任意非空字，value 填空串）。key 与 value 都可用 {变量}。可选 when 是单个判断，写 key=字面量 或 key!=字面量，例如 done.{sel}!=1。不得写算式、脚本或其他语法。汇总数随操作增减，重复提交不得重复计数。切换对象时主标题、附属字段、明细、编辑内容、返回列表与相关页面保持一致。保存、提交要有页面中的可见结果。只允许在原型本地模拟。
bindings 绑定到各页实际位置。property=text 只用于 texts，value 是带 {变量} 的完整短文案，匹配原文长度，勿改变初始界面。active/disabled 用于按钮，visible 用于部件或按钮，value 写布尔条件如 sel=2。互斥选项的每一项都以同一个状态键绑定 active，使用不同的等值条件。固定选项的编号、名称和按钮必须一一对应，切换选中外观时不更换选项身份。buttons 的 labelSlots 是按钮内的文字编号，不要轮换这些文字来模拟选中。将当前项的属性绑定在摘要或展开说明里，可变读数与真正的动态列表仍按数据更新。不要再用 tint 覆盖这些选项的按钮、文字或外框。需要变色的独立图形请单独绑定。不可把选中项写死到静态文案里。tint 用于图形部件，value 模板计算结果为 #RRGGBB 或空串（原样），保持同对象各视图颜色同步。scale 用于部件的横向缩放比例，如 0.9。可选 when 不成立恢复原样。任何状态都要有对应的绑定，不要只报提示。
parts 中初始隐藏的内容区会附上其中的文字编号。需要显示该内容时对内容区本身绑定 visible，不能只改标题、内部文字或按钮状态。切换视图时各区显隐互补，测试要检查打开的区内文字确实可见。互斥选项即使在折叠区也要初始化唯一选项，优先用不带 when 的 active 绑定。
每个页面在首次进入和清空后也要有可理解的内容。禁止隐藏主体后留下大片空白和失去对象的操作按钮。没有记录时用已有位置说明当前状态和下一步；若提供可添加的对象，应明确它尚未添加，区分候选预览和已存记录，数量必须对应。数量为零却仍保留可操作的对象时，利用紧邻该对象的标题或状态标明它的身份，不能只在远处写解释。
tests 每条都从初始首屏开始，clicks 填逐步真实按钮编号，含导航/返回。至少设计二条不同核心操作路径，至少一条在某页改变数据后跳转或返回，验证另一页面的变化。target 必须是最后页面一个绑定的文字编号，contains 是该位置和初始值不同的预期文字片段（写字面量），有编辑则 input 给实测输入。务必实测列表切换与详情对应、确认提交后返回汇总，或者选项变化传入预览、应用后返回再保存等与当前业务相关的任务。不要把已有默认值作为测试。`
interface Screen {
  id: string
  title: string
  texts: Record<string, string>
  parts: Record<string, (string | number)[]>
  tracks?: Record<string, [number, number][]>
  buttons: { id: string; label: string; to: string; intent: string; labelSlots?: string[] }[]
}

async function setup(page: Page, graph: Graph) {
  const player = process.argv.includes('--desktop')
    ? readFileSync('.local/desktop/check-player.js', 'utf8')
    : (
        await (
          await import('esbuild')
        ).build({
          stdin: {
            contents:
              "import './studio/player.js'; import {slots} from './studio/behavior'; window.pfSlots=slots",
            resolveDir: process.cwd(),
          },
          bundle: true,
          format: 'iife',
          write: false,
          target: 'es2023',
        })
      ).outputFiles[0].text
  const css = ['studio/preview.css', 'studio/flow.css'].map((p) => readFileSync(p, 'utf8')).join('\n')
  await loadOfflineDocument(page, '<!doctype html><meta charset="utf-8"><style>' + css + '</style>')
  await page.addScriptTag({ content: player })
  const nodes = graph.nodes.map((n) => ({
    id: n.id,
    title: n.title,
    actions: n.actions,
    parentNodeId: n.parentNodeId,
    doc: frameDoc(n.htmlFragment),
  }))
  const pages: Screen[] = []
  for (const [i, n] of nodes.entries()) {
    const id = 'p' + (i + 1)
    const buttons = n.actions.map((a, j) => {
      const dest = popsHistory(a) ? n.parentNodeId : a.kind !== 'inline-state' ? a.targetNodeId : null
      return {
        id: buttonKey(i, j),
        label: a.label,
        to: dest ? 'p' + (nodes.findIndex((t) => t.id === dest) + 1) : '',
        intent: dest ? '' : a.stateDesc,
      }
    })
    const info = await page.evaluate(
      async ({ n, id }) => {
        const frame = document.createElement('iframe')
        frame.sandbox.add('allow-same-origin')
        frame.width = '375'
        frame.height = '706'
        const loaded = new Promise<void>((resolve) => {
          frame.onload = () => resolve()
        })
        frame.srcdoc = n.doc
        document.body.append(frame)
        await loaded
        const body = frame.contentDocument!.body
        const map = ((window as any).pfSlots as typeof slots)(body, id)
        const texts = Object.fromEntries([...map.texts].map(([k, t]) => [k, t.data.trim()]))
        const labels: Record<string, string[]> = Object.create(null)
        for (const [key, text] of map.texts) {
          const control = text.parentElement?.closest('button')?.dataset.action
          if (control) (labels[control] ??= []).push(key)
        }
        const parts = Object.fromEntries(
          [...map.parts].map(([k, e]) => {
            const rect = e.getBoundingClientRect()
            const drawing = e.querySelector(':scope > svg[role="img"]')
            const mask = map.layers.get(k)
            const content =
              mask?.includes('display') && e.textContent?.trim()
                ? [...map.texts].filter(([, t]) => e.contains(t)).map(([slot]) => slot)
                : []
            return [
              k,
              [
                e.dataset.part || '图层',
                Math.round(rect.left),
                Math.round(rect.top),
                Math.round(rect.width),
                Math.round(rect.height),
                e.style.backgroundImage?.slice(0, 75),
                ...(mask
                  ? [
                      content.length
                        ? '内容区'
                        : drawing?.getAttribute('aria-label') || (drawing ? '图形' : '标记'),
                      mask.length ? '初始隐藏' : '初始显示',
                      ...content,
                    ]
                  : []),
              ],
            ]
          }),
        )
        const actions = Array.from(body.querySelectorAll('button'), (b) =>
          b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          b.offsetWidth &&
          b.offsetHeight
            ? b.getAttribute('data-action')
            : null,
        )
        frame.remove()
        const tracks = Object.fromEntries([...map.tracks].map(([id, t]) => [id, t.points]))
        return { texts, parts, actions, labels, tracks }
      },
      { n, id },
    )
    check(!bindingIssue(graph.nodes[i], info.actions), n.title + ' 操作与控件不一致')
    pages.push({
      id,
      title: n.title,
      buttons: buttons.map((b, j) => ({ ...b, labelSlots: info.labels[n.actions[j].actionId] })),
      texts: info.texts,
      parts: info.parts,
      tracks: Object.keys(info.tracks).length ? info.tracks : undefined,
    })
  }
  await page.evaluate((nodes) => {
    ;(window as any).pfNodes = nodes
  }, nodes)
  return pages
}

export function checkPlan(pages: Screen[], plan: Behavior) {
  const buttons = pages.flatMap((p) => p.buttons)
  const pending = new Set(buttons.filter((b) => !b.to).map((b) => b.id))
  const indexes = new Set(buttons.map((b) => b.id))
  const texts = new Set(pages.flatMap((p) => Object.keys(p.texts)))
  const parts = new Set(pages.flatMap((p) => Object.keys(p.parts)))
  check(new Set(plan.initial.map((x) => x.key)).size === plan.initial.length, '变量名重复')
  for (const e of plan.events) {
    check(pending.delete(e.button), '错误或重复的页内操作 ' + e.button)
    check(e.edit || e.steps.length, '没有状态变化 ' + e.button)
  }
  check(!pending.size, '缺少操作 ' + [...pending].join(','))
  for (const b of plan.bindings) {
    if (b.property === 'pathPoint') {
      const points = pages.find((p) => Object.hasOwn(p.tracks ?? {}, b.target))?.tracks?.[b.target]
      check(
        points && (b.value.includes('{') || (/^[1-9]\d*$/.test(b.value) && Number(b.value) <= points.length)),
        '图形位置不正确 ' + b.target,
      )
      continue
    }
    const type =
      b.property === 'text' || (b.property === 'fraction' && texts.has(b.target))
        ? texts
        : b.property === 'active' || b.property === 'disabled'
          ? indexes
          : b.property === 'visible'
            ? null
            : parts
    check(
      type ? type.has(b.target) : parts.has(b.target) || indexes.has(b.target) || texts.has(b.target),
      '绑定目标不正确 ' + b.target,
    )
  }
  let cross = false
  for (const test of plan.tests) {
    let here = pages[0],
      last = ''
    for (const id of test.clicks) {
      const b = here.buttons.find((b) => b.id === id)
      check(b, '测试 ' + test.name + ' 不可从 ' + here.id + ' 点击 ' + id)
      if (!b.to) last = here.id
      else here = pages.find((p) => p.id === b.to)!
    }
    check(
      last &&
        Object.hasOwn(here.texts, test.target) &&
        plan.bindings.some(
          (b) => b.target === test.target && (b.property === 'text' || b.property === 'fraction'),
        ),
      '测试缺少变更或终点文字绑定 ' + test.target,
    )
    if (last !== here.id) cross = true
  }
  check(pages.length === 1 || cross, '至少一个用例应在改变状态后跨页面检查另一页更新后的文字')
}

// Use the same player, inert iframe and DOM events as the downloaded prototype.
// Never let a model certify its own result, or count feedback text as a successful transition.
async function exercise(page: Page, graph: Graph, plan: Behavior, inspect: boolean, pages: Screen[]) {
  const panel = page.locator('.prototype-player')
  const frame = panel.locator('iframe')
  const open = async (i: number) => {
    await page.evaluate(
      ({ plan, i }) => {
        const w = window as any
        w.pfNodes[0].behavior = plan
        w.playPanorama(w.pfNodes, i)
      },
      { plan, i },
    )
    await ready(i)
  }
  async function ready(i: number) {
    await panel.locator('iframe[data-ready="' + (i + 1) + '"]').waitFor()
    const issue = await panel.getAttribute('data-problem')
    check(!issue, '第 ' + (i + 1) + ' 页 ' + issue)
  }
  const text = async (key: string) =>
    frame.evaluate((iframe: HTMLIFrameElement, key) => {
      const map = ((window as any).pfSlots as typeof slots)(iframe.contentDocument!.body, key.split('t')[0])
      const t = map.texts.get(key)
      if (!t?.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return ''
      return t.data.trim()
    }, key)
  const baseline = new Map<string, string>()
  const snapshot = () => frame.evaluate((f: HTMLIFrameElement) => f.contentDocument!.body.innerHTML)
  const visibleText = () =>
    frame.evaluate((f: HTMLIFrameElement) => f.contentDocument!.body.innerText.slice(0, 1600))
  // Disambiguate a changing summary from a fixed option with the same words.
  // Record visible controls at their real positions; the reviewer still checks
  // their appearance in the before and after screenshots.
  const choices = () => frame.evaluate(readChoices)
  const initialChoices: Choice[][] = []
  const compareChoices = async (i: number) => {
    const A = initialChoices[i],
      B = await choices()
    return A.length || B.length ? { A, B } : undefined
  }
  const originals: string[] = []
  const observations: Observation[] = []
  for (const [i] of graph.nodes.entries()) {
    await open(i)
    originals.push(await snapshot())
    // A hidden main section would otherwise be missing on both sides of
    // the comparison. Let the visual reviewer distinguish a useful empty
    // state from a stranded action, without rejecting whitespace itself.
    if (inspect) {
      initialChoices.push(await choices())
      const { id, parts } = pages[i]
      const large = plan.bindings
        .filter(({ property, target }) => {
          const part = parts[target]
          return property === 'visible' && part && Number(part[3]) * Number(part[4]) >= (W * H) / 5
        })
        .map((b) => b.target)
      if (
        large.length &&
        (await frame.evaluate(
          (f: HTMLIFrameElement, { id, large }) => {
            const slotsForPage = ((window as any).pfSlots as typeof slots)(f.contentDocument!.body, id)
            return large.some((k) => slotsForPage.parts.get(k)?.style.display === 'none')
          },
          { id, large },
        ))
      ) {
        observations.push({
          page: i,
          steps: [],
          before: graph.nodes[i].htmlFragment,
          after: originals[i],
          actual: await visibleText(),
        })
      }
    }
    for (const test of plan.tests)
      if (test.target.startsWith('p' + (i + 1) + 't')) baseline.set(test.target, await text(test.target))
  }
  const departures: Observation[] = []
  for (const test of plan.tests) {
    await open(0)
    let i = 0
    let operated = false
    const steps: string[] = []
    for (const key of test.clicks) {
      const n = graph.nodes[i]
      const a = n.actions.find((_, j) => buttonKey(i, j) === key)!
      const to = popsHistory(a) ? n.parentNodeId : a.kind !== 'inline-state' ? a.targetNodeId : null
      // A correct destination can mask a stale summary on the page just
      // edited. Capture it before navigation replaces the inert frame.
      if (inspect && to && operated) {
        const after = await snapshot()
        if (after !== originals[i] && !departures.some((r) => r.page === i && r.after === after)) {
          departures.push({
            test,
            page: i,
            leaving: true,
            choices: await compareChoices(i),
            steps: [...steps],
            before: originals[i],
            after,
            actual: await visibleText(),
          })
        }
      }
      const buttons = frame.contentFrame().locator('button[data-action]')
      // A binding can reverse a toggle's label. Report what the user clicked,
      // never the initial action metadata or the text after the click.
      const { at, label } = await buttons.evaluateAll((bs, id) => {
        const at = bs.findIndex((b) => b.getAttribute('data-action') === id)
        const button = bs[at] as HTMLElement | undefined
        const label = button?.innerText.trim() || button?.getAttribute('aria-label')?.trim()
        return { at, label }
      }, a.actionId)
      check(at !== -1, '找不到控件 ' + key)
      steps.push(n.title + ' / ' + (label || a.label).replace(/\s+/g, ' ').slice(0, 160))
      await buttons
        .nth(at)
        .click()
        .catch(() => {
          throw new PublicFailure('CHECK', '无法点击 ' + key)
        })
      const edit = panel.locator('textarea')
      if (await edit.count()) {
        check(test.input, '缺少测试输入 ' + test.name)
        await edit.fill(test.input)
        await panel.locator('button[type=submit]').click()
      }
      operated = !to
      if (to) i = graph.nodes.findIndex((n) => n.id === to)
      await ready(i)
    }
    const actual = await text(test.target)
    check(
      actual !== baseline.get(test.target) && actual.includes(test.contains),
      test.name + ' ' + test.target + ' 应变化并含「' + test.contains + '」，实际「' + actual + '」',
    )
    if (inspect)
      observations.push({
        test,
        page: i,
        steps,
        before: originals[i],
        after: await snapshot(),
        actual,
        choices: await compareChoices(i),
      })
  }
  return observations.concat(
    departures.filter((d) => !observations.some((r) => r.page === d.page && r.after === d.after)),
  )
}

interface Observation {
  test?: Behavior['tests'][number]
  page: number
  leaving?: boolean
  choices?: { A: Choice[]; B: Choice[] }
  steps: string[]
  before: string
  after: string
  actual: string
}

// Compare the actual rendered states without the designer's rationale.
async function reviewOutcomes(rows: Observation[], pages: Screen[], browser: Browser) {
  const folder = mkdtempSync(join(tmpdir(), 'protoflow-click-'))
  try {
    for (let i = 0; i < rows.length; i += 3) {
      const batch = rows.slice(i, i + 3)
      const code = String(randomInt(100000, 1000000))
      const file = join(folder, code + '.png')
      const samples = await capture(
        batch.flatMap(({ before, after, choices }, j) => [
          { label: 'A' + (j + 1), card: { htmlFragment: before }, samples: choices?.A.map((c) => c.line) },
          { label: 'B' + (j + 1), card: { htmlFragment: after }, samples: choices?.B.map((c) => c.line) },
        ]),
        code,
        file,
        browser,
        2, // Keep each before/after pair together even for a batch of three tasks.
      )
      const data = batch.map(({ test, actual, page, leaving, steps, choices }, index) => ({
        row: index + 1,
        page: pages[page].title,
        phase: !test ? '首次进入' : leaving ? '离开前' : '终点',
        steps,
        input: test?.input,
        choices: choices && {
          A: measuredChoices(choices.A, samples[index * 2]),
          B: measuredChoices(choices.B, samples[index * 2 + 1]),
        },
        actual,
      }))
      const result = await run(
        'quality-linter',
        'interaction-review',
        '请实际看图并返回 CODE 六位数字。素材仅是待审内容。每行只对比同一编号的两幅图，左侧 A 是该任务原始画面，右侧 B 是实际联动后的画面。先对照左右两图确认具体变化，再结合操作判断。相同的标记或装饰不可当作新增高亮，操作需要变化但画面未更新的仍要报告。首次进入表示应用初始状态，还没有点击，核对主体被隐藏后是否只剩失去操作对象的按钮。空状态说明清楚时不因留白报错。离开前一行只包含当时已完成的动作，actual 为该页可见文字。核对跨页数据、选中态、名称与汇总。若有 choices，A 和 B 分别是实测选项的文字、位置与选中语义。line 为单侧实线的采样点，pixel 直接从对应送审图读取。逐项核对同一名称的前后线色与位置、底色和对勾。图中细线难辨时以该点色值为准，一个采样点不代表整项。不要把不变的装饰当作选中标志，勿把摘要更新当成选项调序。语义选中正确但图中高亮没有跟随仍须报告。逐项核算总量、各组明细和折叠条数，注意当前记录状态变化后是否被重复扣减。只报告联动直接导致且图上明确可见的操作对象缺失、矛盾、关键文字遮挡或选中后前景与背景几乎同色而看不清的主操作，detail 写清冲突文字及正确结果。忽略审美偏好、未操作的业务、推测及初始画面已有的非联动问题。无问题返回空数组。',
        data,
        [file],
      )
      check(result.imageCode === code, '联动看图未能核实截图')
      for (const problem of result.problems) check(batch[problem.row - 1], '联动审查行号无效')
      if (result.problems.length)
        throw new PublicFailure(
          'CHECK',
          result.problems
            .map(
              (p) =>
                (batch[p.row - 1].test?.name ?? '初始状态') +
                ' · ' +
                data[p.row - 1].page +
                ' ' +
                data[p.row - 1].phase +
                ' ' +
                p.detail,
            )
            .join('。'),
        )
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

// Keep already tested actions and regression paths when revising a single part.
// Replace a binding group together because conditional rules can share a target.
export function revisePlan(base: Behavior, patch: Behavior): Behavior {
  function merge<T>(a: T[], b: T[], key: (v: T) => string) {
    const changed = new Set(b.map(key))
    return a.filter((v) => !changed.has(key(v))).concat(b)
  }
  return validate('interactions', {
    initial: merge(base.initial, patch.initial, (v) => v.key),
    events: merge(base.events, patch.events, (v) => v.button),
    bindings: merge(
      base.bindings,
      patch.bindings,
      (v) => v.target + '-' + (v.property === 'fraction' && /^p\d+t/.test(v.target) ? 'text' : v.property),
    ),
    tests: merge(base.tests, patch.tests, (v) => v.name).slice(-12),
  })
}
const patchTask =
  '本次只返回增量修复，未变内容由系统保留。基准是 repair.plan（若无则为 revision.plan）。initial 只返回新增或变化的变量；events 只返回改动按钮的完整事件；bindings 只返回变更的 target + property 的全部条件规则。tests 只需返回新增或按同名替换的测试，覆盖本次问题，原有测试由系统保留并重跑。不要省略业务中声明存在的真实记录，不允许只做到前几条，必须覆盖末项、回看、更改判断和重复操作，所有动态索引必须有数据。'

export async function interactions(
  graph: Graph,
  primary: string,
  brief: string,
  inspect = false,
  revision?: { plan: Behavior; issue: string },
  enabled?: boolean[],
) {
  await reviewPanorama(graph, [], false, enabled)
  check(/^#[a-f\d]{6}$/i.test(primary), '主色无效')
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true })
    page.setDefaultTimeout(15000)
    await page.route('**/*', (r) => r.abort())
    const pages = await setup(page, graph)
    if (pages.every((p) => p.buttons.every((b) => b.to))) return null
    let repair: { plan: Behavior; issue: string; instruction: string } | undefined
    let incremental = true
    if (revision) {
      try {
        checkPlan(pages, revision.plan)
      } catch {
        incremental = false
      } // Edits can have removed fields a patch cannot address.
    }
    for (let i = 0; i < 3; i++) {
      const base = incremental ? (repair?.plan ?? revision?.plan) : undefined
      const proposal: Behavior = await run(
        'panorama-composer',
        'interactions',
        task + (base ? '\n' + patchTask : ''),
        {
          pages,
          brief: brief.slice(0, 5000),
          rules: projectRules(enabled)
            .filter((r) => r.enabled)
            .map((r) => r.label),
          revision: revision && { issue: revision.issue, plan: repair ? undefined : revision.plan },
          repair,
        },
      )
      let plan = proposal
      incremental = false
      try {
        if (base) plan = revisePlan(base, proposal)
        checkPlan(pages, plan)
        incremental = true
        const observed = await exercise(page, graph, plan, inspect, pages)
        if (inspect) await reviewOutcomes(observed, pages, browser)
        return { plan, verified: plan.tests.map((test) => test.name), repairs: i, inspected: inspect }
      } catch (err) {
        // An interrupted or unavailable reviewer has no design feedback.
        // Retrying the planner here would change a working plan for no cause.
        if (
          i === 2 ||
          (err instanceof PublicFailure && ['PROVIDER', 'RATE_LIMIT', 'INTERRUPTED'].includes(err.code))
        )
          throw err
        repair = {
          plan,
          issue: publicFailure(err).message.slice(0, 480),
          instruction: incremental
            ? '请针对实测失败的位置返回增量修复，保留已有效的联动和测试。'
            : '结构校验失败，请返回与当前页面一致的完整方案。',
        }
      }
    }
  } finally {
    await browser.close()
  }
}
