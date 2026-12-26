import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  archiveOrphans,
  initialSteps,
  liveBranches,
  setBranches,
  visitStep,
  resetPages,
} from '../studio/flow'
import { assemble, type Selection } from '../studio/panorama'
import { sampleLooks, examples } from '../shared/example'
import { layout } from '../shared/layout'
import { initialRules, projectRules } from '../shared/project'
import { lint } from '../shared/lint'
import { build } from 'esbuild'
import { chromium } from 'playwright'
const root = mkdtempSync(join(tmpdir(), 'protoflow-assemble-'))
process.env.PROTOFLOW_DATA = root
after(() => rmSync(root, { recursive: true, force: true }))
const { configure, settings, chromePath } = await import('../server/harness/registry')
const { reviewPanorama, checkedChanges } = await import('../server/workflow/panorama-review')
const { entryIssue } = await import('../server/workflow/explore')
const { validate } = await import('../server/config/loader')
configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })
const action = (
  actionId: string,
  label: string,
  suggestedTargetTitle: string,
  kind: 'navigate' | 'drawer' = 'navigate',
) => ({
  actionId,
  label,
  suggestedTargetTitle,
  kind,
  stateDesc: '',
})
function draft() {
  const s = { steps: initialSteps() }
  const first = s.steps.first
  const actions = [action('inbox', '打开', '收件箱'), action('plan', '打开', '排程', 'drawer')]
  setBranches(s, first, liveBranches(first, { actions }, []))
  const child = s.steps[first.children[0]]
  const more = [action('back', '返回', '工作台'), action('customer', '查看', '档案')]
  setBranches(s, child, liveBranches(child, { actions: more }, ['首屏']))
  function page(id: string, actions: Selection['actions']): Selection {
    const buttons = actions
      .map((a) => '<button data-action="' + a.actionId + '">' + a.label + '</button>')
      .join('')
    return {
      id,
      step: s.steps[id],
      recipe: examples[0].recipe,
      actions,
      htmlFragment:
        '<div style="background:white;padding:12px;width:375px;height:706px">' +
        s.steps[id].name +
        buttons +
        '</div>',
    }
  }
  return [
    page('first', actions),
    page(child.id, more),
    page(child.children[0], []),
    page(first.children[1], []),
  ]
}
test('旧版存档的位置编号已复用时，只有名称一致的要求留在目标页', () => {
  const steps = initialSteps()
  const s = {
    steps,
    archivedNotes: [] as { text?: string }[],
    notes: [
      { stepId: 'first-0', stepName: '路线详情', text: '旧要求' },
      { stepId: 'first-0', text: '无法确定' },
      { stepId: 'first-0', stepName: '天气详情', text: '新要求' },
    ],
  }
  steps['first-0'] = { ...steps.first, id: 'first-0', parent: 'first', name: '天气详情' }
  steps.first.children = ['first-0']
  archiveOrphans(s)
  assert.deepEqual(
    s.notes.map((m) => m.text),
    ['新要求'],
  )
  assert.deepEqual(
    s.archivedNotes.map((m) => m.text),
    ['旧要求', '无法确定'],
  )
})
test('换版按动作、页面和类型保留原分支，移除子树后归档要求、附件与草稿', () => {
  const steps = initialSteps()
  const archivedNotes: { stepId?: string; text?: string; img?: string }[] = []
  const s = {
    steps,
    at: 'first',
    series: {} as Record<string, unknown>,
    draft: '',
    img: '',
    notes: [{ stepId: 'style', text: '整体' }],
    archivedNotes,
  }
  const actions = [action('main', '详情', '路线详情'), action('saved', '收藏', '我的收藏')]
  setBranches(s, steps.first, liveBranches(steps.first, { actions }, []))
  const [route, fav] = steps.first.children.map((id) => steps[id])
  const detail = [action('deeper', '继续', '路线地图')]
  setBranches(s, route, liveBranches(route, { actions: detail }, []))
  const deep = steps[route.children[0]]
  for (const t of [route, deep, fav]) {
    t.selected = 2
    t.selectedRevision = t.name + '-v1'
    s.series[t.id] = [1, 2, 3]
    s.notes.push({ stepId: t.id, text: t.name })
  }
  visitStep(s, deep.id)
  s.draft = '未发送要求'
  s.img = '图'
  visitStep(s, 'first')
  assert.equal(s.img, '')
  assert.equal(s.draft, '')
  const reversed = liveBranches(steps.first, { actions: actions.slice().reverse() }, [])
  const keep = setBranches(s, steps.first, reversed)
  assert.deepEqual(keep.kept, ['我的收藏', '路线详情'])
  assert.deepEqual(steps.first.children, [fav.id, route.id])
  assert.equal(steps[deep.id].selected, 2)
  assert.equal(s.archivedNotes.length, 0)
  const swap = [action('main', '详情', '天气详情'), actions[1]]
  const plan = setBranches(s, steps.first, liveBranches(steps.first, { actions: swap }, []))
  assert.deepEqual(plan.kept, ['我的收藏'])
  assert.deepEqual(plan.added, ['天气详情'])
  assert.notEqual(steps.first.children[0], route.id)
  assert.equal(steps[route.id], undefined)
  assert.equal(steps[deep.id], undefined)
  assert.deepEqual(Object.keys(s.series), [fav.id])
  assert.deepEqual(
    s.notes.map((m) => m.text),
    ['整体', '我的收藏'],
  )
  assert.deepEqual(
    s.archivedNotes.map((m) => m.text),
    ['路线详情', '路线地图', '未发送要求'],
  )
  assert.equal(s.archivedNotes[2].img, '图')
  assert.equal(steps[fav.id].selectedRevision, '我的收藏-v1')
  const changes = [action('main', '详情', '天气详情', 'drawer'), action('saved', '其他', '我的收藏')]
  const changed = setBranches(s, steps.first, liveBranches(steps.first, { actions: changes }, []))
  assert.deepEqual(changed.kept, [])
  assert.deepEqual(changed.added, ['天气详情', '我的收藏'])
  s.notes.push({ stepId: 'first', text: '首屏要求' })
  resetPages(s)
  assert.deepEqual(
    s.notes.map((n) => n.text),
    ['整体'],
  )
  assert.equal(s.archivedNotes.at(-1)?.text, '首屏要求')
  assert.deepEqual(Object.keys(s.steps), ['style', 'first'])
})
test('相同动作编号的旧目标、抽屉类型不能沿用，返回舱与后退训练是正常目的地', () => {
  for (const patch of [{ suggestedTargetTitle: '另一页' }, { kind: 'drawer' as const }]) {
    const selected = draft()
    Object.assign(selected[0].actions[0], patch)
    assert.throws(() => assemble('测试', selected, 1, false), /唯一入口/)
  }
  const selected = draft()
  const actions = [
    action('back', '返回舱', '返回舱'),
    action('b', '后退训练', '后退训练'),
    { ...action('c', '离开', ''), kind: 'back' as const },
  ]
  assert.deepEqual(
    liveBranches(selected[0].step, { actions }, []).map((l) => l[1]),
    ['返回舱', '后退训练'],
  )
  selected[1].actions[0] = actions[2]
  selected[1].htmlFragment = selected[1].htmlFragment.replace('action="back"', 'action="c"')
  const g = assemble('测试', selected, 1, false)
  assert.equal(g.nodes[1].actions[0].kind, 'back')
  assert.equal(g.nodes[1].actions[0].targetNodeId, '')
  assert.equal(g.edges.length, 3)
})
test('全景复核、入口检查和 lint 一致拒绝重复、缺失、不可见和未绑定的控件', async () => {
  for (const html of [
    '<button data-action="inbox">再打开</button>',
    '<button data-action="void">多余</button>',
    '<button>无绑定</button>',
    '<aside style="display:none"><button data-action="inbox">隐藏</button></aside>',
    '<button hidden data-action="inbox">隐藏</button>',
  ]) {
    const selected = draft()
    const g = assemble('测试', selected, 1, false)
    const root = g.nodes[0]
    if (html.includes('隐藏'))
      root.htmlFragment = root.htmlFragment.replace(/<button data-action="inbox">.*?<\/button>/, '')
    root.htmlFragment += html
    selected[0].htmlFragment = root.htmlFragment
    assert.ok(entryIssue(selected[0], [], true))
    assert.ok(lint(g, initialRules).some((issue) => issue.rule === 'zero-orphan-actions'))
    assert.throws(() => assemble('测试', selected, 1, false, []))
    await assert.rejects(reviewPanorama(g, [], false, [false, false, false]), /按钮|绑定/)
  }
  const clean = draft()
  clean[0].htmlFragment += '<!--<button data-action="inbox">注释</button>-->'
  assert.equal(entryIssue(clean[0], [], true), '')
})
test('重绘后每个已选下级页必须恰有一个实际入口，重复目标不能被标题去重隐藏', () => {
  const [first, child] = draft()
  assert.equal(entryIssue(first, ['收件箱', '排程'], true), '')
  assert.equal(entryIssue(child, ['档案'], false), '')
  assert.match(entryIssue(child, ['列表'], false), /列表/)
  assert.match(entryIssue(child, [], true), /至少两个/)
  assert.match(entryIssue({ ...child, htmlFragment: '' }, ['档案'], false), /绑定唯一/)
  child.actions.push(action('other', '查看', '档案'))
  child.htmlFragment += '<button data-action="other">查看</button>'
  assert.match(entryIssue(child, ['档案'], false), /只能有一个/)
})
test('全景编排以实际按钮编号分叉，保留抽屉与返回，整图通过契约和入口校验', async () => {
  const selected = draft()
  const graph = assemble('顾客咨询', selected, 2, false)
  validate('panorama-graph', graph)
  assert.deepEqual(lint(graph, initialRules), [])
  assert.deepEqual(
    graph.nodes.map((n) => n.title),
    ['首屏', '收件箱', '档案', '排程'],
  )
  assert.deepEqual(
    graph.edges.map((e) => e.fromActionId),
    ['inbox', 'plan', 'customer'],
  )
  assert.equal(graph.nodes[0].actions[1].kind, 'drawer')
  assert.equal(graph.nodes[1].actions[0].stateDesc, '返回「首屏」')
  assert.equal(layout(graph).routes.filter((r) => r.kind === 'branch').length, 1)
  assert.equal(selected[1].actions[0].kind, 'navigate')
  const result = await reviewPanorama(graph, [[], ['收件箱'], ['档案'], ['排程']], !!chromePath)
  assert.deepEqual(result.changes, [])
})
test('先出现的快捷入口不挤占较长主链的首行', () => {
  const selected = draft()
  selected[0].step.children.reverse()
  const g = assemble('顾客咨询', selected, 1, false)
  assert.deepEqual(
    g.nodes.map((n) => n.title),
    ['首屏', '收件箱', '档案', '排程'],
  )
  assert.deepEqual(
    g.nodes.map((n) => n.placement),
    ['main-row', 'main-row', 'main-row', 'sub-row'],
  )
  assert.equal(layout(g).routes.filter((r) => r.kind === 'main').length, 2)
})
test('不拼接不存在的入口、未绑定的跳转和孤立的按钮', async () => {
  for (const key of ['ghost', 'id', 'action', 'orphan', 'extra']) {
    const selected = draft()
    if (key === 'ghost') selected[0].step.children.push('missing')
    if (key === 'id') selected[1].step.actionId = 'missing'
    if (key === 'action') selected[0].step.children.pop()
    if (key === 'orphan') selected[0].htmlFragment += '<button>未绑定</button>'
    if (key === 'extra') selected.push(selected[2])
    assert.throws(() => assemble('原型', selected, 1, false))
  }
  const graph = assemble('原型', draft(), 1, false)
  graph.edges[0].fromActionId = 'plan'
  await assert.rejects(reviewPanorama(graph, [], false), /入口/)
})
test('只准对照实际截图修正匹配的文本，不得改首屏、重复改、改错版本或写入脚本', () => {
  const base = { page: 'P2', index: 0, before: '三件', after: '两件', reason: '与首页一致' }
  const inspect = (...changes: (typeof base)[]) =>
    checkedChanges({ imageCode: '102030', changes }, '102030', [{ page: 'P2', texts: ['三件'] }])
  assert.deepEqual(inspect(base), [base])
  assert.throws(() => inspect(base, base))
  for (const item of [{ page: 'P1' }, { index: 2 }, { before: '两件' }, { after: '<script>' }])
    assert.throws(() => inspect({ ...base, ...item }))
  assert.throws(() => checkedChanges({ imageCode: '000000', changes: [] }, '654321', []), /校验码/)
})
test('项目规则保留自定义约束，校对和入口检查使用同一份开关', async () => {
  const { readRuleFlags } = await import('../server/project-rules')
  for (const bad of [null, [1, true, true], {}, [true], new Array(4).fill(true)])
    assert.throws(() => readRuleFlags(bad))
  const flags = readRuleFlags([false, false, false])
  const additional = { id: 'custom', label: '不使用行业缩写', enabled: true }
  const revised = projectRules(flags, [...initialRules, additional])
  assert.deepEqual(
    revised.map((rule) => rule.enabled),
    [false, true, true, true],
  )
  assert.deepEqual(projectRules(undefined, revised), revised)
  assert.equal(revised.at(-1)?.label, additional.label)
  assert.equal(initialRules[0].enabled, true)
  const change = { page: 'P2', index: 0, before: '完成', after: '完成\u{1f44d}', reason: '按项目要求' }
  const verify = (enabled: boolean, after: string) =>
    checkedChanges(
      { imageCode: '103244', changes: [{ ...change, after }] },
      '103244',
      [{ page: 'P2', texts: ['完成'] }],
      enabled,
    )
  assert.throws(() => verify(true, change.after))
  assert.deepEqual(verify(false, change.after), [change])
  assert.throws(() => verify(false, '<button>'))
  const graph = assemble('项目规则', draft(), 1, false)
  graph.nodes[1].title += ' \u{1f44d}'
  await assert.rejects(reviewPanorama(structuredClone(graph), [], false), /Emoji/)
  await reviewPanorama(structuredClone(graph), [], false, flags)
  graph.nodes[0].htmlFragment += '<button>多余</button>'
  await assert.rejects(reviewPanorama(graph, [], false, flags))
})
test('实机检查浅色切深色、控件继承、跨页文字修改和操作保护', async (t) => {
  if (!chromePath) return t.skip('缺少 Chromium')
  const bundle = await build({
    stdin: {
      contents: "export * from './studio/theme'; export * from './studio/panorama'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    globalName: 'ui',
    write: false,
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage({ offline: true })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const graph = assemble('原型', draft(), 1, false)
    const result = await page.evaluate(
      ({ graph, looks }) => {
        const ui = (window as any).ui as typeof import('../studio/theme') &
          typeof import('../studio/panorama')
        const from = { ...looks[0], surface: '#FFFFFF', onPrimary: '#FFFFFF' }
        const target = looks[1]
        const guide = ui.visualGuide(
          target,
          '<div><button style="background:' + target.primary + ';border-radius:18px">开始</button></div>',
        )
        const html =
          '<div style="background:' +
          from.canvas +
          '"><div style="display:flex;justify-content:space-between"><span>标题</span></div><b style="background:#fff">原值 #FFFFFF</b><button data-action="go" style="height:44px;background:' +
          from.primary +
          ';color:white">继续</button><button data-action="row" style="background:' +
          from.primary +
          '14;color:' +
          from.ink +
          '">选中行</button><span style="color:' +
          from.ink +
          '">正文</span><button data-action="all" style="background:' +
          from.ink +
          ';color:#FFFFFF"><span>全部 6</span></button></div>'
        const aligned = ui.withReturn(ui.alignPage(html, from, guide), [], guide)
        document.body.innerHTML = aligned.html
        const btn = document.querySelector<HTMLButtonElement>('[data-action="go"]')!
        const row = document.querySelector('b')!
        const tint = document.querySelector<HTMLButtonElement>('[data-action="row"]')!
        const inverse = document.querySelector<HTMLButtonElement>('[data-action="all"]')!
        const changes = [{ page: 'P2', index: 0, before: '收件箱', after: '漏看收件箱', reason: '名称一致' }]
        const copy = ui.reviewCopy(graph, { [graph.nodes[2].id]: '手改' })
        const updated = ui.withChanges(graph, changes)
        return [
          btn.style.borderRadius,
          btn.style.backgroundColor,
          btn.style.color,
          getComputedStyle(tint).color === getComputedStyle(tint.nextElementSibling!).color,
          getComputedStyle(inverse).backgroundColor !== getComputedStyle(inverse.firstElementChild!).color,
          row.style.backgroundColor,
          row.textContent,
          aligned.actions[0].actionId,
          copy[0],
          copy[1],
          copy[2],
          updated.nodes[1].htmlFragment.includes('漏看收件箱'),
          graph.nodes[1].htmlFragment.includes('漏看收件箱'),
        ]
      },
      { graph, looks: sampleLooks },
    )
    assert.deepEqual(result, [
      '18px',
      'rgb(162, 235, 255)',
      'rgb(6, 27, 44)',
      true,
      true,
      'rgb(28, 34, 62)',
      '原值 #FFFFFF',
      'pf-back',
      [],
      ['收件箱'],
      [],
      true,
      false,
    ])
  } finally {
    await browser.close()
  }
})
test('同令牌首屏和子页使用同一实际衬线字体、主按钮和语义色，嵌套分组阻止不合格画板生成', async (t) => {
  if (!chromePath) return t.skip('需要专用截图组件')
  const bundle = await build({
    stdin: {
      contents: "export * from './studio/theme'; export * from './studio/acceptance'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    globalName: 'ui',
    write: false,
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage({ offline: true })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const graph = assemble('原型', draft(), 1, false)
    const result = await page.evaluate(
      async ({ graph, visual }) => {
        const ui = (window as any).ui as typeof import('../studio/theme') &
          typeof import('../studio/acceptance')
        const main =
          '<main style="width:375px;height:706px"><button data-action="go" style="width:210px;height:44px;background:' +
          visual.primary +
          ';color:' +
          visual.onPrimary +
          ';border-radius:15px">提交更改</button></main>'
        const first = ui.alignPage(main, visual, ui.visualGuide(visual, main))
        const child = ui.alignPage(
          main.replace('15px', '3px').replace('<main style="', '<main style="font-family:monospace;'),
          visual,
          ui.visualGuide(visual, first),
        )
        const local = {
          actionId: 'go',
          label: '提交更改',
          kind: 'inline-state' as const,
          anchorYRatio: 0.5,
          stateDesc: '查看',
          targetNodeId: '',
        }
        graph.nodes.forEach((n, i) => {
          n.actions = [local]
          n.htmlFragment = i ? child : first
        })
        await ui.inspectTheme(graph, visual)
        const template = document.createElement('template')
        template.innerHTML = first
        const root = template.content.firstElementChild as HTMLElement
        const errors: string[] = []
        for (const html of [
          child.replace(/font-family:[^;]+;/, 'font-family: monospace;'),
          child.replace('border-radius: 15px', 'border-radius: 3px'),
          child.replace(
            '</main>',
            '<button data-action="other" style="width:210px;height:44px;background:#fe00fa;color:' +
              visual.onPrimary +
              '">第二项</button></main>',
          ),
          child.replace(
            '</main>',
            '<div style="border:1px solid;width:260px;height:88px"><div style="background:#eee;border-radius:10px;width:200px;height:50px">统计</div></div></main>',
          ),
          child.replace('width: 210px', 'width: 0px;padding:0;border:none;display:none'),
        ]) {
          graph.nodes[1].actions = html.includes('data-action="other"')
            ? [local, { ...local, actionId: 'other' }]
            : [local]
          graph.nodes[1].htmlFragment = html
          try {
            await ui.inspectTheme(graph, visual)
            errors.push('')
          } catch (e) {
            errors.push(String(e))
          }
        }
        return { font: root.style.fontFamily, errors, leaked: document.querySelectorAll('iframe').length }
      },
      { graph, visual: { ...sampleLooks[0], display: 'serif' as const } },
    )
    assert.match(result.font, /Georgia/)
    assert.match(result.errors[0], /基础字体/)
    assert.match(result.errors[1], /主按钮样式/)
    assert.match(result.errors[2], /主按钮样式/)
    assert.match(result.errors[3], /嵌套面板/)
    assert.match(result.errors[4], /不可见/)
    assert.equal(result.leaked, 0)
  } finally {
    await browser.close()
  }
})
