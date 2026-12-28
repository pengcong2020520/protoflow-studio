import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromePath, launchRenderer } from '../server/harness/renderer'
import { H, W } from '../shared/layout'
import { frameDoc } from '../shared/render'
import { measuredChoices, readChoices } from '../server/workflow/choice-evidence'

test('看图时标明实线位置，读取同一张送审图的像素，不把选中语义当作颜色', async (t) => {
  if (!chromePath) return t.skip()
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-choices-'))
  const browser = await launchRenderer()
  try {
    const { capture } = await import('../server/workflow/review')
    const page = await browser.newPage({ offline: true })
    const html = (side: string, color: string, layer = '') =>
      '<div style="background:#fbfcfd;position:relative;width:375px;height:706px">' +
      '<div style="position:absolute;left:25px;top:68px;width:180px;height:64px;box-sizing:border-box;border-' +
      side +
      ':2px solid ' +
      color +
      '">' +
      '<button data-action="a" style="height:48px;border:none">项目一</button></div>' +
      '<button data-action="b" style="height:48px;border:1px solid #456789">项目二</button>' +
      '<button data-action="c" style="display:none">不可见</button>' +
      layer +
      '</div>'
    const sides = ['left', 'right', 'bottom', 'top']
    const colors = ['#156544', '#b5bcbd', '#195544', '#772034']
    const tiles = []
    const observations = []
    for (const [i, side] of sides.entries()) {
      // The last line is covered. Reading the style instead of the screenshot
      // would return the wrong color.
      const overlay =
        i === 3
          ? '<div style="position:absolute;left:24px;top:65px;width:200px;height:6px;background:#123456"></div>'
          : ''
      const htmlFragment = html(side, colors[i], overlay)
      await page.setContent('<iframe width="' + W + '" height="' + H + '"></iframe>')
      const frame = page.locator('iframe')
      await frame.evaluate((f: HTMLIFrameElement, src) => {
        f.srcdoc = src
      }, frameDoc(htmlFragment))
      await page.frameLocator('iframe').locator('button').first().waitFor()
      await frame.evaluate((f: HTMLIFrameElement) => {
        f.contentDocument!.querySelectorAll('button').forEach((el, j) =>
          el.setAttribute('aria-pressed', String(j === 1)),
        )
      })
      const choices = await frame.evaluate(readChoices)
      assert.deepEqual(
        choices.map((q) => [q.label, q.pressed]),
        [
          ['项目一', false],
          ['项目二', true],
        ],
      )
      assert.equal(choices[0].line?.side, side)
      assert.equal(choices[0].line?.width, 2)
      assert.equal(choices[1].line, undefined)
      tiles.push({
        label: String(i),
        card: { htmlFragment },
        samples: [
          ...choices.map((c) => c.line),
          { x: W, y: 0 },
          { x: 0, y: H },
          { x: 0, y: -100 },
          { x: -1, y: 60 },
          { x: 1.5, y: 16 },
        ],
      })
      observations.push(choices)
    }
    const samples = await capture(tiles, '654321', join(dir, 'review.png'), browser, 2)
    assert.equal(samples.length, sides.length)
    for (const [i, pixels] of samples.entries()) {
      const actual = i === 3 ? '#123456' : colors[i]
      assert.deepEqual(pixels, [actual, null, null, null, null, null, null])
      const data = measuredChoices(observations[i], pixels)
      assert.deepEqual(data[0], {
        ...observations[i][0],
        line: { ...observations[i][0].line, pixel: actual },
      })
      assert.ok(!('line' in data[1]))
    }
  } finally {
    await browser.close()
    rmSync(dir, { force: true, recursive: true })
  }
})
