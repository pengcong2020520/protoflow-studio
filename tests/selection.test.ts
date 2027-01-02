import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromePath, launchRenderer } from '../server/harness/renderer'

test('选项外部同级容器的单边选中线随选择移动，名称、坐标和单独的内容色不动', async (t) => {
  if (!chromePath) return t.skip()
  const bundle = await build({
    entryPoints: ['studio/behavior.ts'],
    format: 'iife',
    globalName: 'actions',
    write: false,
    bundle: true,
  })
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ offline: true })
    const labels = ['校准', '测量', '复核']
    await page.setContent(
      '<section style="position:relative">' +
        labels
          .map(
            (title, i) =>
              '<div data-part="unit-' +
              i +
              '" style="position:absolute;left:' +
              (i % 2 ? 22 : 142) +
              'px;top:' +
              i * 95 +
              'px;width:130px;border-left:2px solid ' +
              (i ? '#ddd' : '#234f3e') +
              '">' +
              '<button data-action="u' +
              i +
              '" style="background:transparent;border:none"><b style="font-weight:' +
              (i ? 450 : 600) +
              ';font-size:' +
              (i ? 14 : 16) +
              'px">0' +
              (i + 1) +
              '</b> ' +
              title +
              '</button>' +
              '<div style="color:' +
              ['red', 'blue', 'green'][i] +
              '">说明</div></div>',
          )
          .join('') +
        '</section>',
    )
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const states = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const plan = {
        initial: [{ key: 'index', value: '0' }],
        events: [],
        bindings: [0, 1, 2].map((i) => ({
          target: 'p1b' + (i + 1),
          property: 'active',
          value: 'index=' + i,
        })),
      }
      const model = session(plan)
      const render = bindPage(document.body, 0, ['u0', 'u1', 'u2'], plan, model)
      return [0, 1, 2, 0].map((i, n) => {
        if (n) model.fire({ feedback: '', steps: [{ op: 'set', key: 'index', value: String(i) }] })
        render()
        return [...document.querySelectorAll('button')].map((el) => {
          const box = el.parentElement!,
            rect = box.getBoundingClientRect()
          return {
            text: el.innerText,
            selected: el.getAttribute('aria-pressed'),
            edge: getComputedStyle(box).borderLeft,
            size: getComputedStyle(el.firstElementChild!).fontSize,
            ink: getComputedStyle(box.lastElementChild!).color,
            xy: [rect.x, rect.y],
          }
        })
      })
    })
    assert.notEqual(states[0][0].edge, states[0][1].edge)
    for (const [k, rows] of states.entries())
      for (const [id, row] of rows.entries()) {
        const selected = k % 3 === id
        assert.equal(row.text, '0' + (id + 1) + ' ' + labels[id])
        assert.deepEqual(row.xy, states[0][id].xy)
        assert.equal(row.ink, states[0][id].ink)
        assert.equal(row.selected, String(selected))
        assert.equal(row.edge, states[0][selected ? 0 : 1].edge)
        assert.equal(row.size, selected ? '16px' : '14px')
      }
  } finally {
    await browser.close()
  }
})

test('单个展开说明与对勾跟随选项，固定标题、按钮标识、正文绑定保留，重进能恢复', async (t) => {
  if (!chromePath) return t.skip()
  const bundle = await build({
    entryPoints: ['studio/behavior.ts'],
    format: 'iife',
    globalName: 'actions',
    write: false,
    bundle: true,
  })
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ offline: true })
    await page.setContent(
      '<section>' +
        ['小型', '标准', '加长']
          .map(
            (label, i) =>
              '<div data-part="option-' +
              i +
              '" style="' +
              (i ? '' : 'background:#efeeed;border-left:2px solid green;padding:4px') +
              '"><button data-action="type' +
              i +
              '" style="border:none;height:' +
              (i ? 60 : 44) +
              'px">' +
              label +
              '<i data-icon="' +
              (i ? 'next' : 'check') +
              '"></i></button>' +
              (i ? '' : '<div data-part="note">规格</div>') +
              '</div>',
          )
          .join('') +
        '</section>',
    )
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const rows = await page.evaluate(() => {
      const { session, bindPage, slots } = (window as any).actions
      const plan = {
        initial: [{ key: 'pick', value: '0' }],
        events: [],
        bindings: [
          ...[0, 1, 2].map((i) => ({ target: 'p1b' + (i + 1), property: 'active', value: 'pick=' + i })),
          { target: 'p1t2', property: 'text', value: '规格 {pick}' },
        ],
      }
      const model = session(plan)
      const first = document.querySelector('section')!.innerHTML
      let draw = bindPage(document.body, 0, ['type0', 'type1', 'type2'], plan, model)
      const panel = document.querySelector('[data-part=note]')!
      const state = [0, 1, 1, 2, 0, 2, 1].map((i) => {
        model.fire({ feedback: '', steps: [{ op: 'set', key: 'pick', value: String(i) }] })
        draw()
        const body = slots(document.body, 'p1')
        return {
          connected: panel.isConnected,
          sameTarget: body.texts.get('p1t2').parentElement === panel,
          title: panel.textContent,
          at: panel.parentElement?.getAttribute('data-part'),
          actions: [...document.querySelectorAll('button')].map((el) => [
            el.dataset.action,
            el.innerText,
            el.querySelector('i')?.getAttribute('data-icon'),
            el.offsetHeight,
            getComputedStyle(el.parentElement!).backgroundColor,
          ]),
        }
      })
      const clean = document.createElement('body')
      clean.innerHTML = '<section>' + first + '</section>'
      document.body.replaceWith(clean)
      draw = bindPage(document.body, 0, ['type0', 'type1', 'type2'], plan, model)
      draw()
      return {
        state,
        restored: document.querySelector('[data-part=note]')?.parentElement?.getAttribute('data-part'),
      }
    })
    for (const [n, row] of rows.state.entries()) {
      const index = [0, 1, 1, 2, 0, 2, 1][n]
      assert.ok(row.connected && row.sameTarget)
      assert.equal(row.title, '规格 ' + index)
      assert.equal(row.at, 'option-' + index)
      assert.deepEqual(
        row.actions,
        ['小型', '标准', '加长'].map((label, i) => [
          'type' + i,
          label,
          i === index ? 'check' : 'next',
          i === index ? 44 : 60,
          i === index ? 'rgb(239, 238, 237)' : 'rgba(0, 0, 0, 0)',
        ]),
      )
    }
    assert.equal(rows.restored, 'option-1')
  } finally {
    await browser.close()
  }
})

test('选项不借用其他色样、多按钮区域和独立插图的外框，单图标着色不涂底', async (t) => {
  if (!chromePath) return t.skip()
  const bundle = await build({
    entryPoints: ['studio/behavior.ts'],
    format: 'iife',
    globalName: 'actions',
    write: false,
    bundle: true,
  })
  const browser = await launchRenderer()
  try {
    const page = await browser.newPage({ offline: true })
    await page.setContent(
      '<div data-part="single"><i data-icon="check"></i></div><i data-part="pin" data-icon="next"></i>' +
        ['swatches', 'multiple', 'art']
          .map(
            (kind) =>
              '<section>' +
              [0, 1, 2]
                .map(
                  (i) =>
                    '<div style="border-left:3px solid ' +
                    (i === 0 ? 'green' : i === 1 || kind !== 'swatches' ? 'blue' : 'red') +
                    '">' +
                    '<button data-action="' +
                    kind +
                    i +
                    '"><span style="font-size:' +
                    (i ? 12 : 16) +
                    'px">编号 ' +
                    i +
                    '</span></button>' +
                    (kind === 'multiple'
                      ? '<button>信息</button>'
                      : kind === 'art'
                        ? '<svg role="img"></svg>'
                        : '') +
                    '</div>',
                )
                .join('') +
              '</section>',
          )
          .join(''),
    )
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const shots = await page.evaluate(() => {
      const { session, bindPage } = (window as any).actions
      const keys = ['swatches', 'multiple', 'art']
      const plan = {
        initial: keys.map((key) => ({ key, value: '0' })),
        events: [],
        bindings: [
          ...keys.flatMap((k, j) =>
            [0, 1, 2].map((i) => ({
              target: 'p1b' + (j * 3 + i + 1),
              property: 'active',
              value: k + '=' + i,
            })),
          ),
          ...[1, 2].map((i) => ({
            target: 'p1s' + i,
            property: 'tint',
            value: '#345678',
            when: 'swatches=1',
          })),
        ],
      }
      const model = session(plan)
      const draw = bindPage(
        document.body,
        0,
        keys.flatMap((k) => [0, 1, 2].map((i) => k + i)),
        plan,
        model,
      )
      return [0, 1, 2].map((i) => {
        model.fire({ feedback: '', steps: keys.map((key) => ({ op: 'set', key, value: String(i) })) })
        draw()
        return {
          edges: [...document.querySelectorAll('section > div')].map((el) => [
            getComputedStyle(el).borderLeft,
            getComputedStyle(el.querySelector('span')!).fontSize,
          ]),
          icons: [...document.querySelectorAll('i')].map((el) => [
            getComputedStyle(el).color,
            getComputedStyle(el).backgroundColor,
            getComputedStyle(el.parentElement!).backgroundColor,
          ]),
        }
      })
    })
    assert.deepEqual(shots[0].edges, shots[1].edges)
    assert.deepEqual(shots[0].edges, shots[2].edges)
    assert.deepEqual(
      shots[1].icons,
      Array(2).fill(['rgb(52, 86, 120)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']),
    )
    assert.deepEqual(shots[0].icons, shots[2].icons)
  } finally {
    await browser.close()
  }
})
