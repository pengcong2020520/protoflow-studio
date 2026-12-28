import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { requestFor, settleNotes } from '../studio/requests'
import { projectTitle } from '../studio/flow'
import { imageSize, imageProblem, imageMime, inputLimits } from '../shared/inputs'
const root = mkdtempSync(join(tmpdir(), 'protoflow-request-'))
process.env.PROTOFLOW_DATA = root
after(() => rmSync(root, { force: true, recursive: true }))

test('从需求开头取得产品名，旧项目只补全被截断的默认名，不把控件名当项目名', () => {
  const brief = '为独自出游者做手机「在远处看风景」，入口是「收藏」。'
  assert.equal(projectTitle(brief), '在远处看风景')
  assert.equal(projectTitle(brief, Array.from(brief).slice(0, 14).join('')), '在远处看风景')
  assert.equal(projectTitle(brief, '已有「画册'), '已有「画册')
  assert.equal(projectTitle('设计一款移动端「记录」'), '记录')
  assert.equal(projectTitle('创建「首页」'), '首页')
  assert.equal(projectTitle('「馆藏」管理页'), '馆藏')
  assert.equal(projectTitle('按钮「查看」'), '按钮「查看」')
  assert.equal(projectTitle(''), '新项目')
})

test('重开后只给中断的普通生成保留重试入口，已完成批次、单条要求与其他页面不受影响', () => {
  const steps = { first: {}, detail: {} }
  const state = { steps, notes: [], pending: { step: 'detail' } }
  assert.equal(settleNotes(state), true)
  assert.deepEqual(steps, { first: {}, detail: { retryBatch: true } })
  const saved = JSON.parse(JSON.stringify(state))
  assert.equal(settleNotes(saved, 0), true)
  assert.deepEqual(saved.steps, { first: {}, detail: {} })
  assert.equal(settleNotes({ ...saved, pending: { step: 'first', noteId: 'n1' } }), false)
  assert.equal(settleNotes({ ...saved, pending: { step: '__proto__' } }), false)
  assert.deepEqual(saved.steps, { first: {}, detail: {} })
})

test('按消息编号重试，后来的、失败的、已停止和归档的要求不参与普通生成', () => {
  const notes = [
    { id: 'base', text: '已采用', img: '旧图', status: 'applied' },
    { id: 'first', text: '使用蓝色', img: '图一', status: 'error' },
    { id: 'second', text: '使用红色', img: '图二', status: 'applied' },
    { id: 'stop', text: '已取消', img: '图三', status: 'cancelled' },
    { id: 'draft', text: '未发送', img: '图四', status: 'pending' },
    { id: 'broken', text: '中断', img: '图五', status: 'interrupted' },
  ]
  assert.deepEqual(requestFor(notes, 'first'), {
    userRequest: '使用蓝色\n补充要求：已采用',
    referenceImages: ['图一'],
    trimmed: false,
  })
  assert.deepEqual(requestFor(notes), {
    userRequest: '使用红色\n补充要求：已采用',
    referenceImages: [],
    trimmed: false,
  })
  assert.throws(() => requestFor(notes, 'gone'), /移除/)
  assert.deepEqual(requestFor([]), { userRequest: '', trimmed: false, referenceImages: [] })
})
test('先保留本次完整输入，旧约束按整条截断，含表情也不拆分', () => {
  const notes = ['甲', '乙', '丙', '整'].map((text, j) => ({
    id: String(j),
    text: text.repeat(j === 3 ? 3 : 1000),
    status: 'applied',
  }))
  for (let j = 0; j < 4; j++) {
    const result = requestFor(notes.slice(0, j + 1), String(j))
    assert.ok(result.userRequest.startsWith(notes[j].text))
    assert.ok(result.userRequest.length <= inputLimits.request)
    assert.equal(result.trimmed, j >= 2)
  }
  const latest = '🧱'.repeat(600)
  const { userRequest, trimmed } = requestFor([...notes, { id: 'x', text: latest, status: 'pending' }], 'x')
  assert.ok(userRequest.startsWith(latest))
  assert.ok(trimmed)
  assert.ok(!userRequest.includes('甲'))
})
test('仅把对应任务、目标页面及消息标记为已应用，未完成的和无任务的只允许显式重试', () => {
  const notes = ['a', 'b', 'c', 'd'].map((id, i) => ({
    id,
    status: i === 3 ? 'cancelled' : 'generating',
    stepId: i === 2 ? 'other' : 'first',
    round: undefined,
  }))
  const pending = { step: 'first', noteId: 'a' }
  assert.equal(settleNotes({ notes, pending }, 2), true)
  assert.deepEqual(
    notes.map((n) => n.status),
    ['applied', 'interrupted', 'interrupted', 'cancelled'],
  )
  assert.equal(notes[0].round, 2)
  assert.equal(settleNotes({ notes }), false)
  notes[2].status = 'generating'
  settleNotes({ notes, pending: { step: 'first', noteId: 'c' } }, 3)
  assert.equal(notes[2].status, 'interrupted')
  notes[0].status = 'waiting-engine'
  settleNotes({ notes })
  assert.equal(notes[0].status, 'interrupted')
})
test('不接受伪装、超尺寸、损坏或无法解码的附图，JPEG 和 WebP 实际解码并移除元数据', async () => {
  const { launchRenderer } = await import('../server/harness/renderer')
  const { parseReferenceImages } = await import('../server/references')
  const browser = await launchRenderer()
  const images = await (async () => {
    try {
      const page = await browser.newPage({ offline: true })
      return await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 4
        canvas.height = 2
        canvas.getContext('2d')!.fillRect(0, 0, 4, 2)
        return ['image/png', 'image/jpeg', 'image/webp'].map((type) => canvas.toDataURL(type))
      })
    } finally {
      await browser.close()
    }
  })()
  const [png, jpg, webp] = images.map((s) => Buffer.from(s.split(',')[1], 'base64'))
  assert.deepEqual(imageSize(jpg, 'image/jpeg'), [4, 2])
  assert.deepEqual(imageSize(webp, 'image/webp'), [4, 2])
  assert.ok(imageProblem(jpg, 'image/png'))
  assert.ok(imageProblem(new Uint8Array(inputLimits.imageBytes + 1), 'image/jpeg'))
  const huge = Buffer.from(png)
  huge.writeUInt32BE(inputLimits.side, 16)
  huge.writeUInt32BE(inputLimits.side, 20)
  assert.match(imageProblem(huge, 'image/png'), /像素/)
  const broken = Buffer.concat([png.subarray(0, 33), png.subarray(-12)])
  assert.equal(imageProblem(broken, 'image/png'), '')
  await assert.rejects(
    parseReferenceImages(['data:image/png;base64,' + broken.toString('base64')]),
    /图片内容/,
  )
  const marker = Buffer.from('SIMULATED-METADATA')
  const comment = Buffer.concat([Buffer.from([255, 254, 0, marker.length + 2]), marker])
  const marked = Buffer.concat([jpg.subarray(0, 2), comment, jpg.subarray(2)])
  const refs = await parseReferenceImages(['data:image/jpeg;base64,' + marked.toString('base64'), images[2]])
  assert.deepEqual(
    refs.map((r) => imageMime('x.' + r.ext)),
    ['image/jpeg', 'image/webp'],
  )
  assert.equal(refs[0].data.includes(marker), false)
  assert.deepEqual(imageSize(refs[0].data, 'image/jpeg'), [4, 2])
  assert.deepEqual(imageSize(refs[1].data, 'image/webp'), [4, 2])
})
test('残缺 JSON、错误字段、未知适配器异常只暴露安全类别，修复提示中不回显正文', async () => {
  const { run, settings, parseJsonResponse } = await import('../server/harness/registry')
  const { publicFailure } = await import('../server/errors')
  const marker = 'SYNTHETIC-PRIVATE-NEVER-ECHO'
  const malformed = '{' + marker + '}'
  assert.throws(() => parseJsonResponse(malformed), /有效 JSON/)
  assert.deepEqual(parseJsonResponse('代码块 {"ok":true} 结束'), { ok: true })
  for (const code of ['MODEL_JSON', 'MODEL_SCHEMA', 'PROVIDER', 'RATE_LIMIT']) {
    const prompts: string[] = []
    const steps: string[] = []
    await assert.rejects(
      run(
        'architect-diverger',
        'probe',
        '仅测试',
        {},
        [],
        (s) => steps.push(s),
        { ...settings, defaultAdapter: 'compatible', fallback: '' },
        {
          id: 'compatible',
          doctor: async () => ({ available: true, authenticated: true, detail: '' }),
          run: async (req) => {
            prompts.push(req.prompt)
            req.step(marker)
            if (code === 'PROVIDER' || code === 'RATE_LIMIT')
              throw Error((code === 'RATE_LIMIT' ? '429 ' : '') + marker)
            return code === 'MODEL_JSON' ? malformed : { status: marker, [marker]: true }
          },
        },
      ),
      (err) => {
        const failure = publicFailure(err)
        assert.equal(failure.code, code)
        assert.ok(!String(err).includes(marker))
        return true
      },
    )
    assert.equal(prompts.length, code.startsWith('MODEL_') ? 2 : 1)
    assert.ok(!JSON.stringify({ steps, prompts }).includes(marker))
  }
  assert.ok(!publicFailure(new SyntaxError(marker)).message.includes(marker))
  assert.ok(!publicFailure(new Error(marker)).message.includes(marker))
})
