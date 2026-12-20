import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { save } from '../server/config/loader'
import { settings } from '../server/harness/registry'
const dir = mkdtempSync(join(tmpdir(), 'protoflow-browser-'))
const port = process.env.PORT || '4389'
const env = {
  ...process.env,
  PORT: port,
  PROTOFLOW_DATA: dir,
  PROTOFLOW_OFFLINE_TEST: '1',
  BASE: 'http://127.0.0.1:' + port,
  EXPECT_ENGINE: '离线示例',
}
save(join(dir, '.local', 'settings.json'), {
  ...settings,
  defaultAdapter: 'mock',
  agentOverrides: {},
  fallback: '',
})
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--production'], {
  env,
  stdio: 'inherit',
})
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || server.signalCode !== null || i > 80) throw Error('本地测试服务启动失败')
    const response = await fetch(env.BASE + '/api/system/doctor').catch(() => undefined)
    if (response?.ok && (await response.json()).engines['agy-cli'].detail === '测试已禁用') break
    await wait(250)
  }
  const smoke = spawn(process.execPath, ['--import', 'tsx', 'tests/browser.ts', 'all'], {
    env,
    stdio: 'inherit',
  })
  const [code] = await once(smoke, 'close')
  if (code !== 0) throw Error('浏览器测试未通过')
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    server.kill()
    await once(server, 'close')
  }
  rmSync(dir, { recursive: true, force: true })
}
