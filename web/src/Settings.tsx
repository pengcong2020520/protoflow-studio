import { useState, useEffect, type ReactNode } from 'react'
import { X, LoaderCircle, CircleCheck, Settings2 } from 'lucide-react'
import type { Adapter, Doctor, Settings } from '../../shared/contracts'
import { api } from './api'
export const names = {
  'agy-cli': 'agy CLI',
  'pi-sdk': 'Pi SDK',
  'codex-cli': 'Codex CLI',
  mock: '离线示例',
  'gemini-cli': 'Gemini CLI',
  'claude-cli': 'Claude Code',
  'kimi-cli': 'Kimi Code',
  'pi-cli': 'Pi CLI',
  compatible: '自定义 API',
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [close])
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className="modal" role="dialog" aria-label={title}>
        <header className="row">
          <h2 className="grow">{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Engines({ info, update }: { info?: Doctor; update: (d: Doctor) => void }) {
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [note, set] = useState(''),
    [link, url] = useState('')
  const refresh = async () => {
    const d = await api<Doctor>('system/doctor')
    update(d)
    return d
  }
  useEffect(() => {
    refresh().catch((e) => set(e.message))
  }, [])
  useEffect(() => {
    if (!link) return
    const t = setInterval(
      () =>
        refresh().then((d) => {
          if (d.oauth !== 'pending') {
            url('')
            set(d.oauth === 'success' ? '授权成功' : '登录未完成，请重试')
          }
        }),
      4000,
    )
    return () => clearInterval(t)
  }, [link])
  async function perform(task: () => Promise<string>) {
    wait(true)
    set('')
    try {
      set(await task())
    } catch (e) {
      set(String(e))
    } finally {
      wait(false)
    }
  }
  function patch(v: Partial<Settings>) {
    perform(async () => {
      await api('system/harness', { ...info!.settings, ...v }, 'PATCH')
      await refresh()
      return '已保存'
    })
  }
  const s = info?.settings,
    id = s?.defaultAdapter
  const choices = (Object.keys(names) as Adapter[]).map((k) => (
    <option key={k} value={k}>
      {names[k]}
    </option>
  ))
  return (
    <>
      <button className="engine" onClick={() => show(true)} title="引擎设置">
        <i className={info && id && info.engines[id].authenticated ? 'online' : ''} />
        {id ? names[id] : '引擎设置'}
        <Settings2 />
      </button>
      {open && (
        <Modal title="引擎设置" close={() => show(false)}>
          {info && s && (
            <fieldset disabled={busy}>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(names) as Adapter[]).map((k) => (
                  <button
                    key={k}
                    className={'choice ' + (id === k ? 'active' : '')}
                    onClick={() => patch({ defaultAdapter: k })}
                  >
                    <b>{names[k]}</b>
                    {k === id && <CircleCheck />}
                    <small>{info.engines[k].detail}</small>
                  </button>
                ))}
              </div>
              <div className="row my-4">
                <select
                  aria-label="Pi 提供商"
                  value={s.piProvider}
                  onChange={(e) =>
                    patch({ piProvider: e.target.value, piModel: info.catalog[e.target.value][0] })
                  }
                >
                  {Object.keys(info.catalog).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <select
                  aria-label="Pi 模型"
                  className="grow"
                  value={s.piModel}
                  onChange={(e) => patch({ piModel: e.target.value })}
                >
                  {info.catalog[s.piProvider].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </div>
              {s.piProvider === 'openai-codex' && (
                <button
                  onClick={() =>
                    perform(async () => {
                      const r = await api('system/pi/oauth/openai-codex/start', {})
                      url(r.url)
                      return '请在浏览器完成授权'
                    })
                  }
                >
                  登录 OpenAI（ChatGPT Plus / Pro）
                </button>
              )}
              {link && (
                <a href={link} target="_blank" rel="noreferrer">
                  打开 OpenAI 授权页
                </a>
              )}
              <div className="row my-4">
                <span className="grow">限流时回退到</span>
                <select value={s.fallback} onChange={(e) => patch({ fallback: e.target.value as Adapter })}>
                  <option value="">关闭</option>
                  {choices.slice(0, 3)}
                </select>
              </div>
              <details>
                <summary>角色路由与版本 · {info.agents.length} 个角色</summary>
                {info.agents.map((a) => (
                  <div key={a.id} className="row my-3">
                    <div className="grow">
                      {a.title} · {a.version} · {a.hash.slice(0, 8)}
                      <small>{a.skills.map((k) => k + ' ' + a.skillHashes[k].slice(0, 6)).join(' / ')}</small>
                    </div>
                    <select
                      value={s.agentOverrides[a.id] || ''}
                      onChange={(e) => {
                        const map = { ...s.agentOverrides }
                        if (e.target.value) map[a.id] = e.target.value as Adapter
                        else delete map[a.id]
                        patch({ agentOverrides: map })
                      }}
                    >
                      <option value="">跟随默认</option>
                      {choices}
                    </select>
                  </div>
                ))}
                <button
                  onClick={() =>
                    perform(async () => {
                      await api('system/reload', {})
                      await refresh()
                      return '配置已重载'
                    })
                  }
                >
                  重载 Agent 配置
                </button>
              </details>
              <p className="my-4 muted">Chrome 截图与导出环境 · {info.chrome ? '就绪' : '未找到'}</p>
            </fieldset>
          )}
          <div className="row">
            <button
              onClick={() =>
                perform(async () => {
                  await refresh()
                  return '已刷新'
                })
              }
            >
              重新检测
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  const r = await api('system/probe', {})
                  return '结构化测试通过 · ' + r.status
                })
              }
            >
              {busy && <LoaderCircle className="animate-spin" />}测试当前引擎
            </button>
          </div>
          <p role="status" className="mt-2">
            {note}
          </p>
        </Modal>
      )}
    </>
  )
}
