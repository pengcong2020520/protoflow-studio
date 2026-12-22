import { createModels, createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { check } from '../config/loader'
import { runPi } from './pi-sdk.adapter'
import type { HarnessAdapter } from './types'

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
  const models = createModels()
  const provider = 'studio-compatible'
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
  return {
    id: 'compatible',
    async doctor() {
      return { available: true, authenticated: true, detail: model + ' · ' + url.host }
    },
    run: (req) =>
      runPi(req, models, provider, model, async (input, init) => {
        const dest = new URL(input instanceof Request ? input.url : String(input))
        check(dest.origin === url.origin, '请求地址异常')
        return fetch(input, { ...init, redirect: 'error' })
      }),
  }
}
