import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromePath, launchRenderer } from '../server/harness/renderer'
import { clean } from '../server/graph/sanitize'
import { frameDoc } from '../shared/render'
import type { Behavior } from '../studio/behavior'

async function harness() {
  const bundle = await build({
    entryPoints: ['studio/behavior.ts'],
    format: 'iife',
    bundle: true,
    globalName: 'behavior',
    write: false,
  })
  const browser = await launchRenderer()
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const show = async (drawing: string) => {
    await page.evaluate(
      (src) => {
        const f = document.createElement('iframe')
        f.sandbox.add('allow-same-origin')
        f.width = '375'
        f.height = '706'
        f.srcdoc = src
        document.body.replaceChildren(f)
      },
      frameDoc(clean(drawing)),
    )
    await page.frameLocator('iframe').locator('body svg').first().waitFor()
  }
  return { browser, page, show }
}

const path = 'M 15 70 L 60 22 Q 82 20 98 53 C 124 67 150 30 167 61'
const line = 'M15,70 L60,22'
const backing = (d = path) => '<path d="' + d + '" fill="none" stroke="#c8cacc"></path>'
const svg = (children: string) =>
  '<svg role="img" viewBox="0 0 200 90" width="200" height="90">' + children + '</svg>'
const art = (d = path, extra = '', x = 0) =>
  '<div style="width:200px;height:90px;position:relative">' +
  svg(backing(d) + extra) +
  '<div data-part="indicator" style="position:absolute;left:' +
  x +
  'px;top:0;color:#156544">' +
  svg(
    '<path d="' +
      line +
      '" fill="none" stroke="currentColor"></path><circle cx="15" cy="70" r="4" fill="currentColor"></circle>',
  ) +
  '</div></div>'

test('曲线图的指示点只沿原图的线段切换，变色独立，重进、撤销、条件失效均恢复', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    const html = art(path, backing())
    await show(html)
    const plan: Behavior = {
      initial: [
        { key: 'index', value: '1' },
        { key: 'active', value: '1' },
      ],
      events: [],
      tests: [],
      bindings: [
        { target: 'p1s1', property: 'pathPoint', value: '{index}', when: 'active=1' },
        { target: 'p1s1', property: 'tint', value: '#a25411', when: 'index=4' },
      ],
    }
    const results = await page.evaluate((plan) => {
      const { bindPage, slots, session } = (window as any).behavior
      const body = document.querySelector('iframe')!.contentDocument!.body
      const model = session(plan)
      const render = bindPage(body, 0, [], plan, model)
      const wrap = body.querySelector('[data-part]')!
      const dot = wrap.querySelector('circle')!
      const points = slots(body, 'p1').tracks.get('p1s1')?.points
      const states = ['1', '2', '3', '4', 'undo', 'off'].map((v) => {
        model.fire({
          feedback: '',
          steps: [
            {
              op: v === 'undo' ? 'undo' : 'set',
              key: v === 'off' ? 'active' : 'index',
              value: v === 'off' ? '0' : v,
            },
          ],
        })
        render()
        return {
          pos: [dot.getAttribute('cx'), dot.getAttribute('cy')],
          d: wrap.querySelector('path')!.getAttribute('d'),
          color: getComputedStyle(wrap).color,
          original: body.querySelector('svg path')!.getAttribute('d'),
        }
      })
      return { points, states }
    }, plan)
    assert.deepEqual(results.points, [
      [15, 70],
      [60, 22],
      [98, 53],
      [167, 61],
    ])
    assert.deepEqual(
      results.states.map((z) => z.pos),
      [
        ['15', '70'],
        ['60', '22'],
        ['98', '53'],
        ['167', '61'],
        ['98', '53'],
        ['15', '70'],
      ],
    )
    assert.equal(results.states[0].d, line)
    assert.equal(results.states[2].d, 'M 60 22 Q 82 20 98 53')
    assert.equal(results.states[3].d, 'M 98 53 C 124 67 150 30 167 61')
    assert.equal(results.states[4].d, results.states[2].d)
    assert.equal(results.states[5].d, line)
    assert.equal(results.states[3].color, 'rgb(162, 84, 17)')
    assert.equal(results.states[4].color, 'rgb(21, 101, 68)')
    assert.ok(results.states.every((s) => s.original === path))
    await show(html)
    const check = await page.evaluate((plan) => {
      const { bindPage, session } = (window as any).behavior
      const body = document.querySelector('iframe')!.contentDocument!.body
      const model = session(plan)
      model.fire({ feedback: '', steps: [{ op: 'set', key: 'index', value: '4' }] })
      const restored = session(plan, model.snapshot())
      const draw = bindPage(body, 0, [], plan, restored)
      draw()
      const actual = body.querySelector('[data-part] path')!.getAttribute('d')
      const rejected = ['0', '-1', '5', '1.5', 'M 5 7', 'none'].map((value) => {
        restored.fire({ feedback: '', steps: [{ op: 'set', key: 'index', value }] })
        try {
          draw()
          return false
        } catch {
          return true
        }
      })
      return { actual, rejected }
    }, plan)
    assert.equal(check.actual, results.states[3].d)
    assert.ok(check.rejected.every(Boolean))
  } finally {
    await browser.close()
  }
})

test('错位、歧义、非连续路径不提供可选点，隐藏的替换图层可独立切换', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    for (const html of [
      art(path, '', 10),
      art(path, backing(line + ' L 140 40')),
      art(line + ' M 81 100 L 52 32'),
      art(line + ' l 80 0'),
      art(line + ' L15 70'),
      art(line),
    ]) {
      await show(html)
      assert.equal(
        await page.evaluate(() => {
          const body = document.querySelector('iframe')!.contentDocument!.body
          return (window as any).behavior.slots(body, 'p1').tracks.size
        }),
        0,
      )
    }
    await show(
      '<div data-part="a">' +
        svg(backing()) +
        '</div><div data-part="b" style="display:none">' +
        svg(backing(line)) +
        '</div>',
    )
    const result = await page.evaluate(() => {
      const { bindPage, session } = (window as any).behavior
      const body = document.querySelector('iframe')!.contentDocument!.body
      const plan = {
        initial: [{ key: 'v', value: '0' }],
        events: [],
        bindings: [0, 1].map((i) => ({ target: 'p1s' + (i + 1), property: 'visible', value: 'v=' + i })),
      }
      const model = session(plan),
        draw = bindPage(body, 0, [], plan, model)
      return ['0', '1', '0'].map((value) => {
        model.fire({ feedback: '', steps: [{ op: 'set', key: 'v', value }] })
        draw()
        return [...body.querySelectorAll('[data-part]')].map((e) => e.getBoundingClientRect().height > 0)
      })
    })
    assert.deepEqual(result, [
      [true, false],
      [false, true],
      [true, false],
    ])
  } finally {
    await browser.close()
  }
})

test('透明与隐藏的独立标记可反复切换，保留半透明绘制及未授权的隐藏层', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    await show(
      svg(backing()) +
        [
          'opacity:1',
          'opacity:0',
          'visibility:hidden;opacity:0;display:none',
          'opacity:.45;visibility:hidden',
          'opacity:0',
        ]
          .map(
            (style, i) =>
              '<div data-part="m' +
              i +
              '" style="width:20px;height:20px;border:1px solid green;' +
              style +
              '"></div>',
          )
          .join('') +
        '<div data-part="label" style="opacity:0">文字</div><div style="display:none"><div data-part="nested" style="height:20px;opacity:0"></div></div>',
    )
    const result = await page.evaluate(() => {
      const { bindPage, session, slots } = (window as any).behavior
      const body = document.querySelector('iframe')!.contentDocument!.body
      const masks = [...slots(body, 'p1').layers.values()]
      const plan = {
        initial: [{ key: 'v', value: '0' }],
        events: [],
        bindings: [0, 1, 2, 3, 5, 6].map((i) => ({
          target: 'p1s' + (i + 1),
          property: 'visible',
          value: 'v=' + [0, 1, 2, 2, 0, 2, 2][i],
        })),
      }
      const model = session(plan),
        draw = bindPage(body, 0, [], plan, model)
      const steps = ['0', '1', '2', '0', '2'].map((value) => {
        model.fire({ feedback: '', steps: [{ op: 'set', key: 'v', value }] })
        draw()
        return [...body.querySelectorAll('[data-part]')].map((e) =>
          e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
            ? getComputedStyle(e).opacity
            : '-',
        )
      })
      return { masks, steps }
    })
    assert.deepEqual(result.masks, [
      [],
      ['opacity'],
      ['display', 'visibility', 'opacity'],
      ['visibility'],
      ['opacity'],
      ['opacity'],
    ])
    const first = ['1', '-', '-', '-', '-', '-', '-']
    const last = ['-', '-', '1', '0.45', '-', '-', '-']
    assert.deepEqual(result.steps, [first, ['-', '1', '-', '-', '-', '-', '-'], last, first, last])
  } finally {
    await browser.close()
  }
})

test('互斥控件中只有一个同形外框可见，保留占位，忽略错误常显和标记次序', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    const check = async (mode: string) => {
      const rows = ['草稿', '排版', '提交']
        .map((name, i) => {
          const mark =
            '<span data-part="mark' +
            i +
            '" style="display:inline-block;width:16px;height:16px;border:1px solid ' +
            (mode === 'different' && i === 1 ? 'red' : 'green') +
            ';border-radius:40%;opacity:' +
            (i === 0 ? 1 : 0) +
            (mode === 'art' ? ';background:teal' : '') +
            '"></span>'
          const label = '<span>' + name + '</span>'
          return (
            '<button data-action="step' +
            i +
            '" style="display:flex;gap:8px">' +
            (i === 1 ? label + mark : mark + label) +
            '</button>'
          )
        })
        .join('')
      await show(svg(backing()) + rows)
      return page.evaluate((mode) => {
        const { bindPage, session } = (window as any).behavior
        const body = document.querySelector('iframe')!.contentDocument!.body
        const plan = {
          initial: [
            { key: 'v', value: '0' },
            { key: 'pinned', value: '1' },
          ],
          events: [],
          bindings: [0, 1, 2].flatMap((i) => [
            { target: 'p1b' + (i + 1), property: 'active', value: 'v=' + i },
            {
              target: 'p1s' + (i + 1),
              property: 'visible',
              value: i === 0 && mode !== 'moving' ? 'pinned=1' : 'v=' + i,
            },
          ]),
        }
        const runtime = session(plan)
        const draw = bindPage(body, 0, ['step0', 'step1', 'step2'], plan, runtime)
        return ['0', '2', '1', '0', '2'].map((value) => {
          runtime.fire({ feedback: '', steps: [{ op: 'set', key: 'v', value }] })
          draw()
          const list = [...body.querySelectorAll('[data-part]')]
          return {
            shown: list
              .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
              .map((e) => e.getAttribute('data-part')),
            width: list.map((e) => e.getBoundingClientRect().width),
            label: [...body.querySelectorAll('button span:not([data-part])')].map(
              (e) => e.getBoundingClientRect().left,
            ),
          }
        })
      }, mode)
    }
    for (const mode of ['fixed', 'moving']) {
      const rows = await check(mode)
      assert.deepEqual(
        rows.map((r) => r.shown),
        [0, 2, 1, 0, 2].map((i) => ['mark' + i]),
      )
      for (const row of rows) {
        assert.deepEqual(row.width, rows[0].width)
        assert.deepEqual(row.label, rows[0].label)
      }
    }
    for (const other of ['different', 'art']) {
      const rows = await check(other)
      assert.deepEqual(rows[1].shown, ['mark0', 'mark2'])
    }
  } finally {
    await browser.close()
  }
})

test('显隐绑定恢复最初折叠的内容区，保留布局线索与独立遮挡', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    await show(
      svg(backing()) +
        '<div data-part="front">概况</div>' +
        '<div data-part="more" style="display:none"><span>明细</span></div>' +
        '<div data-part="none" style="display:none;flex-direction:column;justify-content:center"><span>暂无数据</span><span>可以添加</span></div>' +
        '<div data-part="grid" style="display:none;grid-template-columns:1fr 1fr">统计</div>' +
        '<button data-action="next" style="display:none;align-items:center"><span>继续</span></button>' +
        '<div data-part="other" style="display:none">其他内容</div>' +
        '<div style="display:none"><div data-part="inner" style="display:none">嵌套</div></div>' +
        '<div data-part="label" style="display:none;opacity:0">透明文字</div>' +
        '<div style="display:none">独立文字</div>',
    )
    const states = await page.evaluate(() => {
      const { bindPage, session } = (window as any).behavior
      const body = document.querySelector('iframe')!.contentDocument!.body
      const plan = {
        initial: [{ key: 'mode', value: 'base' }],
        events: [],
        bindings: [
          { target: 'p1s1', property: 'visible', value: 'mode=base' },
          ...['s2', 's3', 's4', 'b1', 's6', 's7', 't10'].map((k) => ({
            target: 'p1' + k,
            property: 'visible',
            value: 'mode=drill',
          })),
          { target: 'p1s3', property: 'visible', value: 'mode=base', when: 'mode=other' },
        ],
      }
      const model = session(plan),
        draw = bindPage(body, 0, ['next'], plan, model)
      return ['base', 'drill', 'other', 'drill', 'base'].map((value) => {
        model.fire({ feedback: '', steps: [{ op: 'set', key: 'mode', value }] })
        draw()
        return [...body.querySelectorAll('div,button')].map((e) =>
          e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
            ? getComputedStyle(e).display
            : '-',
        )
      })
    })
    const base = ['block', '-', '-', '-', '-', '-', '-', '-', '-', '-']
    const drill = ['-', 'block', 'flex', 'grid', 'flex', '-', '-', '-', '-', '-']
    assert.deepEqual(states, [base, drill, base.map(() => '-'), drill, base])
  } finally {
    await browser.close()
  }
})

test('同一显隐条件内的互斥控件恢复选中样式，条件不同或目标有多项绑定时互不借色', async (t) => {
  if (!chromePath) return t.skip()
  const { browser, page, show } = await harness()
  try {
    const check = async (scope: string) => {
      await show(
        svg(backing()) +
          ['left', 'right']
            .map(
              (name, i) =>
                '<button data-action="' +
                name +
                '" style="font-weight:' +
                (i ? 400 : 600) +
                ';border:none;border-left:3px solid ' +
                (i ? 'transparent' : '#224466') +
                '"><span>' +
                name +
                '</span></button>',
            )
            .join(''),
      )
      return page.evaluate((scope) => {
        const { session, bindPage } = (window as any).behavior
        const body = document.querySelector('iframe')!.contentDocument!.body
        const initial = [
          { key: 'pane', value: 'left' },
          { key: 'show', value: '0' },
          { key: 'ready', value: '1' },
        ]
        const bindings = [
          { target: 'p1b1', property: 'active', value: 'pane=left', when: 'show=1' },
          {
            target: 'p1b2',
            property: 'active',
            value: 'pane=right',
            when: scope === 'scope' ? 'ready=1' : 'show=1',
          },
        ]
        if (scope === 'several')
          bindings.push({ target: 'p1b1', property: 'active', value: 'pane=right', when: 'ready=0' })
        const plan = { initial, events: [], bindings }
        const model = session(plan),
          draw = bindPage(body, 0, ['left', 'right'], plan, model)
        return [
          ['1', 'right'],
          ['0', 'left'],
          ['1', 'left'],
          ['1', 'right'],
        ].map(([show, pane]) => {
          model.fire({
            feedback: '',
            steps: [
              { op: 'set', key: 'show', value: show },
              { op: 'set', key: 'pane', value: pane },
            ],
          })
          draw()
          return [...body.querySelectorAll('button')].map((b) => [
            b.getAttribute('aria-pressed'),
            getComputedStyle(b).borderLeftColor,
            getComputedStyle(b).fontWeight,
          ])
        })
      }, scope)
    }
    const off = ['rgba(0, 0, 0, 0)', '400'],
      on = ['rgb(34, 68, 102)', '600']
    const right = [
      ['false', ...off],
      ['true', ...on],
    ]
    assert.deepEqual(await check('together'), [
      right,
      [
        [null, ...on],
        [null, ...off],
      ],
      [
        ['true', ...on],
        ['false', ...off],
      ],
      right,
    ])
    for (const scope of ['scope', 'several'])
      assert.deepEqual((await check(scope))[0], [
        ['false', ...on],
        ['true', ...off],
      ])
  } finally {
    await browser.close()
  }
})
