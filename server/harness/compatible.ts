import { imageMime } from '../../shared/inputs'
import { providerFailure } from '../errors'
import { readFileSync } from 'node:fs'
import type { Models } from '@earendil-works/pi-ai'
import { schemas } from '../../shared/contracts'
import { check } from '../config/loader'
import { stageLabel, type HarnessAdapter, type Request as HarnessRequest } from './types'

// Load Pi Agent SDK only when the user actually connects via an LLM API key.
// Local CLI connections (agy, codex, claude, opencode, kimi, pi) never import it.
let sdk: Promise<{
  Agent: typeof import('@earendil-works/pi-agent-core').Agent
  createModels: typeof import('@earendil-works/pi-ai').createModels
  createProvider: typeof import('@earendil-works/pi-ai').createProvider
  openAICompletionsApi: typeof import('@earendil-works/pi-ai/api/openai-completions.lazy').openAICompletionsApi
}> | null = null

function loadPi() {
  sdk ??= Promise.all([
    import('@earendil-works/pi-agent-core'),
    import('@earendil-works/pi-ai'),
    import('@earendil-works/pi-ai/api/openai-completions.lazy'),
  ]).then(([agent, ai, api]) => ({
    Agent: agent.Agent,
    createModels: ai.createModels,
    createProvider: ai.createProvider,
    openAICompletionsApi: api.openAICompletionsApi,
  }))
  return sdk
}

async function runPi(
  AgentCtor: typeof import('@earendil-works/pi-agent-core').Agent,
  req: HarnessRequest,
  models: Models,
  piProvider: string,
  piModel: string,
  transport?: typeof fetch,
) {
  const abortError = () => Object.assign(Error('已取消生成'), { name: 'AbortError' })
  if (req.signal?.aborted) throw abortError()
  const model = models.getModel(piProvider, piModel)
  check(model, '请选择可用的 Pi 模型')
  const agent = new AgentCtor({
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
      req.step(stageLabel(req.schema))
      last = Date.now()
    }
  })
  const timer = setTimeout(() => agent.abort(), 300000)
  const onAbort = () => agent.abort()
  req.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await agent.prompt(
      req.prompt,
      req.images.map((p) => ({
        type: 'image',
        mimeType: imageMime(p),
        data: readFileSync(p).toString('base64'),
      })),
    )
    if (req.signal?.aborted) throw abortError()
    const msg = agent.state.messages.at(-1)
    check(msg?.role === 'assistant', 'Pi 无响应')
    if (msg.errorMessage)
      throw providerFailure(
        /quota|429|rate.limit/i.test(msg.errorMessage) ? '429 Pi 限流' : 'Pi 调用失败，请检查模型和凭据',
      )
    return msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  } finally {
    req.signal?.removeEventListener('abort', onAbort)
    clearTimeout(timer)
  }
}

// Only used by the loopback-bound local service. Never merge credentials into Settings.
export function customEndpoint(input: { baseUrl: string; apiKey: string; model: string }): HarnessAdapter {
  const { baseUrl, apiKey, model } = input
  check(typeof apiKey === 'string' && /^[!-~]{1,2048}$/.test(apiKey), '请填写有效的 API Key')
  check(typeof model === 'string' && /^[\w./:@-]{1,160}$/.test(model), '请填写模型 ID')
  check(typeof baseUrl === 'string' && URL.canParse(baseUrl), '请输入完整的 Base URL')
  const url = new URL(baseUrl)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  check(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' || (local && url.protocol === 'http:')),
    '请使用不含凭据、查询或片段的 HTTPS 地址，开发机可用本地 HTTP',
  )
  const base = url.href.replace(/\/+$/, '')
  const provider = 'studio-compatible'
  let ready: Promise<{ Agent: typeof import('@earendil-works/pi-agent-core').Agent; models: Models }> | null =
    null
  const init = () => {
    ready ??= loadPi().then(({ Agent, createModels, createProvider, openAICompletionsApi }) => {
      const models = createModels()
      models.setProvider(
        createProvider({
          id: provider,
          baseUrl: base,
          api: openAICompletionsApi(),
          auth: { apiKey: { name: 'API Key', resolve: async () => ({ auth: { apiKey } }) } },
          models: [
            {
              id: model,
              name: model,
              api: 'openai-completions',
              provider,
              baseUrl: base,
              input: ['text', 'image'],
              reasoning: false,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: 128000,
              maxTokens: 16384,
              compat: { supportsStore: false, supportsDeveloperRole: false },
            },
          ],
        }),
      )
      return { Agent, models }
    })
    return ready
  }
  const transport: typeof fetch = async (input, initOpts) => {
    const dest = new URL(input instanceof Request ? input.url : String(input))
    check(dest.origin === url.origin, '请求地址异常')
    return fetch(input, { ...initOpts, redirect: 'error' })
  }
  return {
    id: 'compatible',
    async doctor() {
      return { available: true, authenticated: true, detail: model + ' · ' + url.host }
    },
    run: async (req) => {
      const { Agent, models } = await init()
      return runPi(Agent, req, models, provider, model, transport)
    },
  }
}
