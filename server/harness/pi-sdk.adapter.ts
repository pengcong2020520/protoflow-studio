import { Agent } from '@earendil-works/pi-agent-core'
import { readFileSync } from 'node:fs'
import { models } from './pi-oauth-manager'
import { schemas } from '../../shared/contracts'
import { check } from '../config/loader'
import type { Models } from '@earendil-works/pi-ai'
import type { HarnessAdapter, Request } from './types'
export const pi: HarnessAdapter = {
  id: 'pi-sdk',
  async doctor(s) {
    const ok = !!(await models.checkAuth(s.piProvider))
    return { available: true, authenticated: ok, detail: s.piProvider + (ok ? ' · 已配置' : ' · 待授权') }
  },
  async run(req) {
    const { piProvider, piModel } = req.settings
    return runPi(req, models, piProvider, piModel)
  },
}
export async function runPi(
  req: Request,
  models: Models,
  piProvider: string,
  piModel: string,
  transport?: typeof fetch,
) {
  const model = models.getModel(piProvider, piModel)
  check(model, '请选择可用的 Pi 模型')
  const agent = new Agent({
    initialState: {
      model,
      tools: [],
      systemPrompt:
        req.instructions + '\n只返回符合以下 JSON Schema 的 JSON。' + JSON.stringify(schemas[req.schema]),
    },
    streamFn: (m, ctx, opts) => models.streamSimple(m, ctx, { ...opts, fetch: transport, maxRetries: 0 }),
  })
  let last = 0
  agent.subscribe((e) => {
    if (e.type === 'message_update' && Date.now() - last > 4000) {
      req.step('正在生成 · ' + piProvider)
      last = Date.now()
    }
  })
  const timer = setTimeout(() => agent.abort(), 300000)
  try {
    await agent.prompt(
      req.prompt,
      req.images.map((p) => ({
        type: 'image',
        mimeType: 'image/' + p.split('.').pop(),
        data: readFileSync(p).toString('base64'),
      })),
    )
    const msg = agent.state.messages.at(-1)
    check(msg?.role === 'assistant', 'Pi 无响应')
    if (msg.errorMessage)
      throw Error(
        /quota|429|rate.limit/i.test(msg.errorMessage) ? '429 Pi 限流' : 'Pi 调用失败，请检查模型和凭据',
      )
    return msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  } finally {
    clearTimeout(timer)
  }
}
