import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { session, progressRatio, type Behavior } from '../studio/behavior'
import { assemble, type Selection } from '../studio/panorama'
import { initialSteps, setBranches } from '../studio/flow'
import { mock } from '../server/harness/mock.adapter'
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { W, H } from '../shared/layout'
import { grouping } from '../shared/grouping'

const dir = mkdtempSync(join(tmpdir(), 'protoflow-behavior-'))
process.env.PROTOFLOW_DATA = dir
after(() => rmSync(dir, { force: true, recursive: true }))
const { configure, settings, chromePath } = await import('../server/harness/registry')
const { interactions, revisePlan } = await import('../server/workflow/interactions')
const { validate } = await import('../server/config/loader')
configure({ ...settings, defaultAdapter: 'mock', agentOverrides: {}, fallback: '' })

function library() {
  const s = { steps: initialSteps() }
  setBranches(s, s.steps.first, [['book', '图书', '借阅']])
  function page(id: string, title: string, actions: Selection['actions']): Selection {
    const buttons = actions
      .map((a) => '<button data-action="' + a.actionId + '" style="height:44px">' + a.label + '</button>')
      .join('')
    return {
      id,
      step: s.steps[id],
      recipe: { layoutSkeleton: 'list', infoDimension: 'books', interactionModel: 'read' },
      htmlFragment: '<div><span>' + title + '</span>' + buttons + '</div>',
      actions,
    }
  }
  return assemble(
    '图书馆',
    [
      page('first', '还可借 3 本', [
        { actionId: 'open', label: '借阅', kind: 'navigate', suggestedTargetTitle: '图书', stateDesc: '' },
      ]),
      page(
        'book',
        '待借阅',
        ['确认', '笔记', '返回'].map((label, i) => ({
          label,
          actionId: 'k' + i,
          stateDesc: label,
          kind: 'inline-state',
          suggestedTargetTitle: '',
        })),
      ),
    ],
    1,
    false,
  )
}
const plan: Behavior = {
  initial: [
    { key: 'remaining', value: '3' },
    { key: 'stage', value: '待借阅' },
    { key: 'note', value: '笔记' },
  ],
  events: [
    {
      button: 'p2b1',
      feedback: '已借阅',
      steps: [
        { op: 'add', key: 'remaining', value: '-1', when: 'stage!=已借阅' },
        { op: 'set', key: 'stage', value: '已借阅' },
      ],
    },
    { button: 'p2b2', edit: 'note', feedback: '已记录', steps: [] },
  ],
  bindings: [
    { target: 'p1t1', property: 'text', value: '还可借 {remaining} 本' },
    { target: 'p2t1', property: 'text', value: '{stage}' },
    { target: 'p2t3', property: 'text', value: '{note}' },
  ],
  tests: [
    { name: '借阅后返回', clicks: ['p1b1', 'p2b1', 'p2b1', 'p2b3'], target: 'p1t1', contains: '2 本' },
    {
      name: '重新进入保留笔记',
      clicks: ['p1b1', 'p2b2', 'p2b3', 'p1b1'],
      input: '<i>第二章</i>',
      target: 'p2t3',
      contains: '<i>第二章</i>',
    },
  ],
}
test('进度百分比和图形共用实时分母，增量替换旧文字时不保留静态数字', () => {
  assert.equal(Math.round(progressRatio('5/8') * 100), 63)
  assert.equal(Math.round(progressRatio('5/9') * 100), 56)
  assert.equal(progressRatio('0/3'), 0)
  assert.equal(progressRatio('8/3'), 1)
  for (const s of ['3/0', '/9', '-1/Infinity', '1/3/7', 'a/b']) assert.throws(() => progressRatio(s))
  const updated = revisePlan(plan, {
    initial: [],
    events: [],
    bindings: [{ target: 'p1t1', property: 'fraction', value: '{remaining}/5' }],
    tests: plan.tests,
  })
  assert.deepEqual(
    updated.bindings.filter((b) => b.target === 'p1t1'),
    [{ target: 'p1t1', property: 'fraction', value: '{remaining}/5' }],
  )
})
test('跨页状态和撤销记录经过 JSON 往返仍可使用，不污染新演示', () => {
  const before = session(plan)
  before.fire(plan.events[0])
  before.fire(plan.events[1], '本地草稿')
  const saved = JSON.parse(JSON.stringify(before.snapshot()))
  const restored = session(plan, saved)
  assert.equal(restored.format('{remaining}/{note}'), '2/本地草稿')
  restored.fire({ button: 'undo', feedback: '', steps: [{ op: 'undo', key: '_', value: '' }] })
  assert.equal(restored.format('{remaining}/{note}'), '2/笔记')
  assert.deepEqual(before.snapshot(), saved)
  assert.equal(session(plan).format('{remaining}'), '3')
  assert.throws(() => session(plan, { ...saved, values: [] }))
  assert.throws(() => session(plan, { ...saved, history: [[['note', 2]]] }))
})
test('对象字段隔离、提交幂等、编辑安全、撤销及重新打开', () => {
  const state = session(validate('interactions', plan))
  const fire = (steps: Behavior['events'][0]['steps']) => state.fire({ button: 'x', feedback: 'ok', steps })
  state.fire(plan.events[0])
  state.fire(plan.events[0])
  assert.equal(state.format('{remaining}'), '2')
  assert.equal(session(plan).format('{remaining}'), '3')
  fire([
    { op: 'set', key: 'sel', value: 'a' },
    { op: 'set', key: 'title.a', value: '风' },
    { op: 'set', key: 'title.b', value: '雨' },
  ])
  const edit = { ...plan.events[1], edit: 'title.{sel}' }
  state.fire(edit, '{remaining}<b>雪</b>')
  assert.equal(state.format('{title.{sel}}'), '{remaining}<b>雪</b>')
  fire([{ op: 'cycle', key: 'sel', value: 'a|b' }])
  assert.equal(state.format('{title.{sel}}'), '雨')
  fire([{ op: 'undo', key: '_', value: '' }])
  assert.equal(state.read(edit), '{remaining}<b>雪</b>')
  assert.throws(
    () =>
      state.fire({
        ...edit,
        edit: undefined,
        steps: [
          { op: 'set', key: 'sel', value: 'b' },
          { op: 'add', key: 'title.b', value: '9' },
        ],
      }),
    /数值/,
  )
  assert.equal(state.format('{sel}'), 'a')
  assert.throws(() => validate('interactions', { ...plan, script: 'x' }))
})

test('联动增量修复按对象、操作和绑定组合更新，保留原用例与未变字段', () => {
  const before = structuredClone(plan)
  const patch: Behavior = {
    initial: [{ key: 'note', value: '借书笔记' }],
    events: [{ ...plan.events[0], feedback: '借阅成功' }],
    bindings: [
      { target: 'p2t1', property: 'text', value: '已确认', when: 'stage=已借阅' },
      { target: 'p2t1', property: 'text', value: '可借', when: 'stage!=已借阅' },
    ],
    tests: [{ ...plan.tests[0], name: '新路径' }],
  }
  const result = revisePlan(plan, patch)
  assert.deepEqual(plan, before)
  assert.equal(result.initial.length, 3)
  assert.equal(result.initial.at(-1)?.value, '借书笔记')
  assert.equal(result.events.length, 2)
  assert.equal(result.events.at(-1)?.feedback, '借阅成功')
  assert.deepEqual(
    result.bindings.filter((b) => b.target === 'p2t1'),
    patch.bindings,
  )
  assert.deepEqual(result.tests, [...before.tests, ...patch.tests])
  assert.deepEqual(revisePlan(result, patch), result)
})
test('浏览器点击真实控件，原值不变时拒绝，反馈交给适配器重新生成', async (t) => {
  if (!chromePath) return t.skip()
  let rounds = 0
  const offline = mock.run.bind(mock)
  const spy = t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema === 'interaction-review') {
      assert.equal(req.images.length, 1)
      return offline(req)
    }
    assert.equal(req.schema, 'interactions')
    assert.match(req.instructions, /联动同步/)
    const data = JSON.parse(req.prompt.split('素材 JSON\n').at(-1)!)
    if (rounds++ === 0) {
      const broken = structuredClone(plan)
      broken.bindings[0].value = '还可借 3 本'
      return broken
    }
    assert.match(data.repair.issue, /实际「还可借 3 本」/)
    return plan
  })
  const graph = library()
  graph.nodes[0].title += '\u{1f4da}'
  await assert.rejects(interactions(structuredClone(graph), '#166554', '图书馆自助借阅', true), /Emoji/)
  const result = await interactions(graph, '#166554', '图书馆自助借阅', true, undefined, [false, true, true])
  assert.equal(spy.mock.calls.length, 3)
  assert.equal(result?.inspected, true)
  assert.equal(result?.repairs, 1)
  assert.equal(result?.verified.length, 2)
})
test('新草稿移除重复边框和嵌套面板，保留主按钮、单边线和独立图形', async (t) => {
  if (!chromePath) return t.skip()
  const b = await chromium.launch({ executablePath: chromePath })
  try {
    const p = await b.newPage({ viewport: { width: 375, height: 706 } })
    const frame = 'border:1px solid grey;height:70px;width:210px'
    await p.setContent(
      '<main><div style="' +
        frame +
        '"><div style="' +
        frame +
        '">数量</div></div><div style="' +
        frame +
        '">标签</div><div style="' +
        frame +
        '">摘要</div><button style="' +
        frame +
        '">确认</button><div data-part="art" style="' +
        frame +
        '">插画</div><aside style="border-top:1px solid">分割</aside></main>',
    )
    const before = await p.evaluate(grouping, false)
    assert.equal(before.nested, 1)
    assert.equal(before.crowded, true)
    await p.evaluate(grouping, true)
    assert.equal((await p.evaluate(grouping, false)).changed, 0)
    assert.deepEqual(
      await p
        .locator('button,[data-part],aside')
        .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).borderTopWidth)),
      ['1px', '1px', '1px'],
    )
  } finally {
    await b.close()
  }
})

test('反馈修复复核跳转前的页面，即使终点正确也会修复局部矛盾并重新走查', async (t) => {
  if (!chromePath) return t.skip()
  const changing = structuredClone(plan)
  changing.bindings.push({ target: 'p2t2', property: 'text', value: '已确认', when: 'stage=已借阅' })
  const sheets: { width: number; height: number; tasks: number }[] = []
  let reviews = 0
  const offline = mock.run.bind(mock)
  const issue = '重复点击确认只扣一次'
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    if (req.schema === 'interaction-review') {
      const { imageCode } = (await offline(req)) as { imageCode: string }
      const rows = JSON.parse(req.prompt.split('素材 JSON\n').at(-1)!)
      const png = readFileSync(req.images[0])
      sheets.push({ width: png.readUInt32BE(16), height: png.readUInt32BE(20), tasks: rows.length })
      const prior = rows.find((row: { phase: string }) => row.phase === '离开前')
      assert.equal(prior.page, '图书')
      assert.match(prior.actual, /已借阅/)
      assert.deepEqual(prior.steps, ['首屏 / 借阅', '图书 / 确认', '图书 / 已确认'])
      assert.deepEqual(rows[0].steps, [...prior.steps, '图书 / 返回'])
      assert.equal(rows[0].actual, '还可借 2 本')
      return { imageCode, problems: reviews++ ? [] : [{ row: prior.row, detail: '剩余数量有误' }] }
    }
    const data = JSON.parse(req.prompt.split('素材 JSON\n').at(-1)!)
    assert.equal(data.revision.issue, issue)
    if (!reviews) assert.deepEqual(data.revision.plan, changing)
    else {
      assert.deepEqual(data.repair.plan, changing)
      assert.match(data.repair.issue, /图书 离开前 剩余数量有误/)
    }
    return changing
  })
  const result = await interactions(library(), '#166554', '图书馆', true, { plan: changing, issue })
  assert.equal(result?.repairs, 1)
  assert.equal(reviews, 2)
  // Each task has two panels on the same row, including when multiple tasks share a sheet.
  assert.ok(sheets.some(({ tasks }) => tasks > 1))
  for (const { width, height, tasks } of sheets) {
    assert.equal(width, 2 * W + 48)
    assert.equal(height, 80 + tasks * (H + 58))
  }
})

test('首次进入时对比绑定前后的主体，避免仅核对终点而漏掉没有对象的操作', async (t) => {
  if (!chromePath) return t.skip()
  const graph = library()
  graph.nodes[1].htmlFragment += '<div data-part="cover" style="width:320px;height:240px">本次借阅书目</div>'
  const hidden = structuredClone(plan)
  hidden.bindings.push({ target: 'p2s1', property: 'visible', value: 'stage=已借阅' })
  const offline = mock.run.bind(mock)
  let rejected = false
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    const data = JSON.parse(req.prompt.split('素材 JSON\n').at(-1)!)
    if (req.schema === 'interactions') {
      if (!data.repair) return hidden
      assert.match(data.repair.issue, /图书 首次进入 缺少操作对象/)
      const fixed = structuredClone(hidden)
      fixed.bindings.at(-1)!.value = 'stage=待借阅'
      return fixed
    }
    const row = data.find((row: { phase: string }) => row.phase === '首次进入')
    const { imageCode } = (await offline(req)) as { imageCode: string }
    if (!row) return { imageCode, problems: [] }
    assert.equal(rejected, false)
    assert.equal(row.page, '图书')
    assert.deepEqual(row.steps, [])
    assert.doesNotMatch(row.actual, /本次借阅书目/)
    assert.match(row.actual, /确认/)
    rejected = true
    return { imageCode, problems: [{ row: row.row, detail: '缺少操作对象' }] }
  })
  const result = await interactions(graph, '#166554', '图书馆', true)
  assert.ok(rejected)
  assert.equal(result?.repairs, 1)
})

test('恢复选择会同步嵌套编号和标签，不把图形、不同开关与其他选项的颜色混在一起', async (t) => {
  if (!chromePath) return t.skip()
  const code = await build({
    entryPoints: ['studio/behavior.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'actions',
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage()
    await page.setContent(
      '<section>' +
        ['一楼', '二楼', '三楼']
          .map((title, i) => {
            const hue = i ? '#666666' : '#b64612'
            const heading = i ? 'span' : 'div'
            return (
              '<button data-action="floor' +
              i +
              '" style="border:none;border-left:3px solid ' +
              (i ? 'transparent' : hue) +
              '">' +
              '<div style="color:' +
              hue +
              '"><div>0' +
              (i + 1) +
              '</div></div>' +
              '<strong>' +
              title +
              '</strong><' +
              heading +
              ' style="color:' +
              hue +
              '">' +
              ['入口', '展厅', '书屋'][i] +
              '</' +
              heading +
              '>' +
              '<span style="display:block;background:' +
              ['gold', 'red', 'blue'][i] +
              ';width:20px;height:10px"></span></button>'
            )
          })
          .join('') +
        '<button data-action="audio" style="background:navy;color:white">音频</button></section>' +
        '<section><div><button data-action="near"><div style="color:green">附近</div></button></div>' +
        '<div><button data-action="all"><b style="color:gray">全部</b></button></div></section>',
    )
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const states = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const keys = ['floor0', 'floor1', 'floor2', 'audio', 'near', 'all']
      const plan = {
        initial: [
          { key: 'floor', value: '0' },
          { key: 'audio', value: '1' },
          { key: 'scope', value: 'near' },
        ],
        events: [],
        bindings: ['floor=0', 'floor==1', 'floor=2', 'audio=1', 'scope=near', 'scope=all'].map(
          (value, i) => ({ target: 'p1b' + (i + 1), property: 'active', value }),
        ),
      }
      // A restored state can be different from the authored state on the very first paint.
      const runtime = session(plan, {
        values: [
          ['floor', '2'],
          ['audio', '1'],
          ['scope', 'all'],
        ],
        history: [],
      })
      const draw = bindPage(document.body, 0, keys, plan, runtime)
      return ['2', '1', '0', '2'].map((step, index) => {
        if (index) runtime.fire({ feedback: '', steps: [{ op: 'set', key: 'floor', value: step }] })
        draw()
        const buttons = Array.from(document.querySelectorAll('button'))
        const cards = buttons.slice(0, 3).map((button) => ({
          active: button.getAttribute('aria-pressed'),
          colors: [
            getComputedStyle(button).borderLeftColor,
            getComputedStyle(button.firstElementChild!.firstElementChild!).color,
            getComputedStyle(button.children[2]).color,
          ],
          swatch: (button.lastElementChild as HTMLElement).style.backgroundColor,
        }))
        return {
          cards,
          audio: buttons[3].style.backgroundColor,
          scope: buttons.slice(4).map((b) => getComputedStyle(b.firstElementChild!).color),
        }
      })
    })
    for (const [i, state] of states.entries()) {
      const current = [2, 1, 0, 2][i]
      for (const [j, card] of state.cards.entries()) {
        assert.equal(card.active, String(j === current))
        assert.deepEqual(
          card.colors,
          j === current
            ? Array(3).fill('rgb(182, 70, 18)')
            : ['rgba(0, 0, 0, 0)', 'rgb(102, 102, 102)', 'rgb(102, 102, 102)'],
        )
      }
      assert.deepEqual(
        state.cards.map((c) => c.swatch),
        ['gold', 'red', 'blue'],
      )
      assert.equal(state.audio, 'navy')
      assert.deepEqual(state.scope, ['rgb(128, 128, 128)', 'rgb(0, 128, 0)'])
    }
    assert.deepEqual(states[0], states.at(-1))
  } finally {
    await browser.close()
  }
})

test('选中时复用同组单边线，不重画外框，不改变独立主操作', async (t) => {
  if (!chromePath) return t.skip()
  const code = await build({
    entryPoints: ['studio/behavior.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'actions',
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage()
    await page.setContent(
      '<div><button data-action="a" style="border:none;border-left:3px solid green"><b style="color:green">A</b></button>' +
        '<button data-action="b" style="border:none;border-left:3px solid transparent"><b>B</b></button></div>' +
        '<button data-action="c" style="background:green;color:white">保存</button>' +
        '<div data-part="fill" style="width:25%"></div><div data-part="value" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100px">一段需要在确认前阅读完整的文字</div>',
    )
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const result = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const plan = {
        initial: [
          { key: 'tab', value: 'a' },
          { key: 'saved', value: '0' },
          { key: 'total', value: '4' },
        ],
        events: [],
        bindings: [
          ...['tab=a', 'tab=b', 'saved=1'].map((value, i) => ({
            target: 'p1b' + (i + 1),
            property: 'active',
            value,
          })),
          { target: 'p1s1', property: 'fraction', value: '{saved}/{total}' },
          { target: 'p1s2', property: 'tint', value: '#186232' },
        ],
      }
      const runtime = session(plan)
      const draw = bindPage(document.body, 0, ['a', 'b', 'c'], plan, runtime)
      draw()
      const progress = document.querySelector<HTMLElement>('[data-part="fill"]')!
      const label = document.querySelector<HTMLElement>('[data-part="value"]')!
      if (!label.style.color || label.style.backgroundColor) throw Error('文字状态不应额外添加底色')
      if (progress.style.width !== '0%') throw Error('初始进度没有归零')
      if (document.querySelector<HTMLElement>('[data-part="value"]')!.style.whiteSpace !== 'normal')
        throw Error('长文字未展开')
      runtime.fire({ feedback: '', steps: [{ op: 'set', key: 'tab', value: 'b' }] })
      draw()
      runtime.fire({ feedback: '', steps: [{ op: 'add', key: 'saved', value: '1' }] })
      draw()
      if (String(progress.style.width) !== '25%') throw Error('进度未按总数更新')
      runtime.fire({ feedback: '', steps: [{ op: 'set', key: 'saved', value: '0' }] })
      draw()
      return Array.from(document.querySelectorAll('button'), (el) => [
        el.style.borderLeftColor,
        el.style.boxShadow,
        el.style.backgroundColor,
        el.firstElementChild?.getAttribute('style'),
      ])
    })
    assert.equal(result[0][0], 'transparent')
    assert.deepEqual(result[1].slice(0, 2), ['green', ''])
    assert.match(result[1][3]!, /green/)
    assert.equal(result[2][2], 'green')
  } finally {
    await browser.close()
  }
})

test('选项切换后内层文字的背景与单边线同步还原，同一个按钮的色值绑定不能画出第二个选中块', async (t) => {
  if (!chromePath) return t.skip()
  const code = await build({
    entryPoints: ['studio/behavior.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'actions',
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage()
    await page.setContent(
      ['短篇', '中篇', '长篇']
        .map(
          (name, i) =>
            '<button data-part="option" data-action="story' +
            i +
            '" style="background:transparent;border:none">' +
            '<span style="' +
            (i
              ? 'background:rgba(255,255,255,.9);border-bottom:1px solid black;color:black'
              : 'background:#fcf3e5;border:1px solid gray;border-left:3px solid green;color:green') +
            '">' +
            name +
            '</span>' +
            '<i data-part="sample" style="display:block;width:12px;height:12px;background:' +
            ['purple', 'orange', 'teal'][i] +
            '"></i></button>',
        )
        .join(''),
    )
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const states = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const plan = {
        initial: [{ key: 'choice', value: '0' }],
        events: [],
        bindings: [
          ...[0, 1, 2].map((i) => ({ target: 'p1b' + (i + 1), property: 'active', value: 'choice=' + i })),
          { target: 'p1s1', property: 'tint', value: '#353535', when: 'choice!=0' },
          { target: 'p1s2', property: 'tint', value: '#276cd9', when: 'choice=1' },
        ],
      }
      const runtime = session(plan)
      const draw = bindPage(document.body, 0, ['story0', 'story1', 'story2'], plan, runtime)
      return [0, 1, 2, 0].map((i, index) => {
        if (index) runtime.fire({ feedback: '', steps: [{ op: 'set', key: 'choice', value: String(i) }] })
        draw()
        return [...document.querySelectorAll('button')].map((button) => {
          const label = getComputedStyle(button.querySelector('span')!)
          return {
            on: button.getAttribute('aria-pressed'),
            surface: getComputedStyle(button).backgroundColor,
            decoration: [label.backgroundColor, label.borderLeft, label.borderBottom, label.color],
            chip: getComputedStyle(button.querySelector('i')!).backgroundColor,
          }
        })
      })
    })
    assert.notDeepEqual(states[0][0].decoration, states[0][1].decoration)
    for (const [i, rows] of states.entries()) {
      for (const [j, row] of rows.entries()) {
        const active = i % 3 === j
        assert.equal(row.on, String(active))
        assert.equal(row.surface, 'rgba(0, 0, 0, 0)')
        assert.deepEqual(row.decoration, states[0][active ? 0 : 1].decoration)
        assert.equal(row.chip, i === 1 && j === 0 ? 'rgb(39, 108, 217)' : states[0][j].chip)
      }
    }
    assert.deepEqual(states.at(-1), states[0])
  } finally {
    await browser.close()
  }
})

test('独立开关保留设计的文字、图标和底色，同一行的不同状态不能互换外观', async (t) => {
  if (!chromePath) return t.skip()
  const code = await build({
    entryPoints: ['studio/behavior.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'actions',
  })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const page = await browser.newPage()
    await page.setContent(
      '<body style="color:#f4f5ec;background:#131617;--pf-active:#d5ec67">' +
        '<div><button data-action="pin" style="color:#14201d;background:#d5ec67;box-shadow:0 1px 2px black">' +
        '<svg width="12" height="12" fill="currentColor"><circle cx="6" cy="6" r="4"/></svg>固定</button></div>' +
        '<div><button data-action="sound" style="color:#fff;background:#145337">声音</button>' +
        '<button data-action="notice" style="color:#204715;background:#fff">提醒</button></div></body>',
    )
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const result = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const keys = ['pin', 'sound', 'notice']
      const plan = {
        initial: keys.map((key) => ({ key, value: key === 'sound' ? '1' : '0' })),
        events: [],
        bindings: keys.map((key, i) => ({ target: 'p1b' + (i + 1), property: 'active', value: key + '=1' })),
      }
      const runtime = session(plan)
      const draw = bindPage(document.body, 0, keys, plan, runtime)
      const [original, first, changed, repeated, restored] = ['before', 'first', 'on', 'repeat', 'reset'].map(
        (phase) => {
          if (phase === 'on') {
            runtime.fire({
              feedback: '',
              steps: keys.map((key) => ({ op: 'set', key, value: key === 'sound' ? '0' : '1' })),
            })
          }
          if (phase === 'reset')
            runtime.fire({
              feedback: '',
              steps: plan.initial.map(({ key, value }) => ({ op: 'set', key, value })),
            })
          if (phase !== 'before') draw()
          return Array.from(document.querySelectorAll('button'), (el) => {
            const s = getComputedStyle(el)
            const icon = el.querySelector('svg')
            return {
              pressed: el.getAttribute('aria-pressed'),
              paint: [s.color, s.backgroundColor, icon && getComputedStyle(icon).fill],
              shadow: s.boxShadow,
            }
          })
        },
      )
      return { original, first, changed, repeated, restored }
    })
    for (const view of [result.first, result.changed, result.restored]) {
      assert.deepEqual(
        view.map((x) => x.paint),
        result.original.map((x) => x.paint),
      )
    }
    assert.deepEqual(
      result.changed.map((x) => x.pressed),
      ['true', 'false', 'true'],
    )
    assert.match(result.changed[0].shadow, /inset/)
    assert.match(result.changed[0].shadow, /1px 2px/)
    assert.notEqual(result.changed[1].shadow, result.first[1].shadow)
    assert.deepEqual(result.changed, result.repeated)
    assert.deepEqual(result.restored, result.first)
  } finally {
    await browser.close()
  }
})

test('预览恢复操作路径和未提交输入，关闭、重置与独立导出互不影响', async (t) => {
  if (!chromePath) return t.skip()
  const code = await build({ entryPoints: ['studio/player.js'], bundle: true, format: 'iife', write: false })
  const browser = await chromium.launch({ executablePath: chromePath })
  try {
    const nodes = library().nodes.map((n, i) => ({
      ...n,
      doc: n.htmlFragment,
      behavior: i ? undefined : plan,
    }))
    const open = async (saved?: unknown, portable = false) => {
      const p = await browser.newPage()
      p.setDefaultTimeout(4500)
      await p.addScriptTag({ content: code.outputFiles[0].text })
      const blank = await p.evaluate(
        ({ nodes, saved, portable }) => {
          const w = window as any
          w.playPanorama(
            nodes,
            0,
            portable
              ? undefined
              : {
                  saved,
                  onChange(s: unknown) {
                    w.checkpoint = s
                  },
                },
          )
          return !!document.querySelector('.prototype-player[open]:not(:has(iframe[data-ready]))')
        },
        { nodes, saved, portable },
      )
      assert.equal(blank, false, '播放器不应先展示没有内容的弹窗')
      await p.locator('.prototype-player[open] iframe[data-ready]').waitFor()
      return p
    }
    const before = await open()
    const original = before.frameLocator('iframe')
    await original.locator('[data-action="open"]').click()
    await original.locator('[data-action="k0"]').click()
    await original.locator('[data-action="k1"]').click()
    await before.locator('textarea').fill('收藏第 17 页')
    const data = await before.evaluate(() => (window as any).checkpoint)
    await before.close()
    const after = await open(data)
    assert.equal(await after.locator('textarea').inputValue(), '收藏第 17 页')
    await after.locator('button[type="submit"]').click()
    const frame = after.frameLocator('iframe')
    assert.equal(await frame.locator('[data-action="k1"]').innerText(), '收藏第 17 页')
    await frame.locator('[data-action="k2"]').click()
    assert.equal(await frame.locator('span').innerText(), '还可借 2 本')
    await after.locator('.player-close').click()
    await after.waitForFunction(() => !(window as any).checkpoint.open)
    const closed = await after.evaluate(() => (window as any).checkpoint)
    const again = await open(closed)
    assert.equal(await again.frameLocator('iframe').locator('span').innerText(), '还可借 2 本')
    const standalone = await open(undefined, true)
    assert.equal(await standalone.frameLocator('iframe').locator('span').innerText(), '还可借 3 本')
    assert.equal(await standalone.locator('.player-reset').count(), 0)
    await again.locator('.player-reset').click()
    assert.equal(await again.frameLocator('iframe').locator('span').innerText(), '还可借 3 本')
  } finally {
    await browser.close()
  }
})

test('联动验收的引擎超时不会当成设计问题重复规划', async (t) => {
  if (!chromePath) return t.skip()
  const { providerFailure } = await import('../server/errors')
  const calls: string[] = []
  t.mock.method(mock, 'run', async (req: import('../server/harness/types').Request) => {
    calls.push(req.schema)
    if (req.schema === 'interaction-review') throw providerFailure('联动看图验收超时')
    return plan
  })
  await assert.rejects(interactions(library(), '#166554', '图书馆自助借阅', true), /联动看图验收超时/)
  assert.deepEqual(calls, ['interactions', 'interaction-review'])
})
