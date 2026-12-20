import { builtinModels } from '@earendil-works/pi-ai/providers/all'
import type { CredentialStore, Credential } from '@earendil-works/pi-ai'
import { read, save, local, check } from '../config/loader'
const file = local + '/auth.json'
const all = () => read<Record<string, Credential>>(file, {})
let tail = Promise.resolve()
function serialize<T>(f: () => Promise<T>) {
  const task = tail.then(f)
  tail = task.then(
    () => {},
    () => {},
  )
  return task
}
const credentials: CredentialStore = {
  async read(id) {
    return all()[id]
  },
  async list() {
    return Object.entries(all()).map(([providerId, c]) => ({ providerId, type: c.type }))
  },
  modify(id, fn) {
    return serialize(async () => {
      const store = all(),
        value = await fn(store[id])
      if (value) {
        store[id] = value
        save(file, store)
      }
      return store[id]
    })
  },
  delete(id) {
    return serialize(async () => {
      const store = all()
      delete store[id]
      save(file, store)
    })
  },
}
export const models = builtinModels({ credentials })
export const catalog = Object.fromEntries(
  models
    .getProviders()
    .map((p) => [p.id, models.getModels(p.id).map((m) => m.id)] as const)
    .filter(([, ids]) => ids.length),
)
export let oauthState = ''
export function login() {
  check(oauthState !== 'pending', '已有登录窗口，请先完成授权')
  oauthState = 'pending'
  const signal = AbortSignal.timeout(180000)
  return new Promise<string>((resolve, reject) => {
    models
      .login('openai-codex', 'oauth', {
        signal,
        notify(e) {
          if (e.type === 'auth_url') resolve(e.url)
        },
        async prompt(p) {
          if (p.type === 'select')
            return p.options.find((o) => /browser|local/i.test(o.id + ' ' + o.label))?.id ?? p.options[0].id
          if (p.type !== 'manual_code') throw Error('需要浏览器回调')
          return new Promise<string>((_, cancel) => {
            for (const s of [signal, p.signal])
              s?.addEventListener('abort', () => cancel(Error('回调结束')), { once: true })
          })
        },
      })
      .then(() => {
        oauthState = 'success'
        resolve('')
      })
      .catch(() => {
        oauthState = 'failed'
        reject(Error('授权失败，请检查本机回调端口并重试'))
      })
  })
}
