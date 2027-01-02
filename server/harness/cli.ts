import { providerFailure } from '../errors'
import { childEnv } from './environment'
import { launchTool } from './discovery'
import { cliFailure } from './local-cli'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, extname } from 'node:path'
import { schemaPath } from '../config/loader'
import { schemas } from '../../shared/contracts'
import { stageLabel, type HarnessAdapter, type Request } from './types'
const abortError = () => Object.assign(Error('已取消生成'), { name: 'AbortError' })
const execute = promisify(execFile)
function agyFailure(output: string, probe: boolean, timedOut: boolean, code: number | null) {
  if (timedOut || /deadline exceeded|timed? ?out|timeout/i.test(output))
    return probe ? 'agy 连接验证超时，请检查网络或稍后手动重试' : 'agy 生成超时'
  if (/unknown flag|flag provided but not defined|unrecognized option|unsupported.*version/i.test(output))
    return 'agy CLI 不支持当前参数，请在终端运行 agy update 后重新连接'
  if (/\b403\b|access den(?:ied|y)|forbidden|permission_denied/i.test(output))
    return 'agy 服务拒绝访问（403），请检查账号权限与服务配置'
  if (
    /\b401\b|not logged in|unauthori[sz]ed|authentication required|unauthenticated|login required|invalid_grant|credential/i.test(
      output,
    )
  )
    return 'agy 尚未授权，请在终端运行 agy login 后重试'
  if (
    /\b503\b|\b529\b|overloaded|model[ _-]?busy|service unavailable|capacity|temporarily unavailable/i.test(
      output,
    )
  )
    return 'agy 模型当前繁忙，请稍后手动重试'
  if (/quota|\b429\b|rate[ ._-]?limit|resource_exhausted|too many requests/i.test(output))
    return '429 agy 额度不足或请求受限，请稍后手动重试'
  if (
    /EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|network is unreachable|no such host|connection refused|tls|certificate|proxy|socket hang up/i.test(
      output,
    )
  )
    return 'agy 无法连接网络服务，请检查网络或代理设置后重试'
  if (code !== null && code !== 0) return 'agy 异常退出，请检查登录、版本或网络后手动重试'
  return 'agy 未返回有效响应，请检查登录、版本与网络后重试'
}
export class Cli implements HarnessAdapter {
  constructor(readonly bin: 'agy' | 'codex') {}
  get id() {
    return this.bin === 'agy' ? ('agy-cli' as const) : ('codex-cli' as const)
  }
  async doctor() {
    try {
      const { command, args } = launchTool(this.bin)
      const context = { cwd: tmpdir(), env: childEnv(this.bin, tmpdir()), windowsHide: true }
      const version = (
        await execute(command, [...args, '--version'], { ...context, timeout: 5000 })
      ).stdout.trim()
      let authenticated = false
      try {
        const { stdout } = await execute(
          command,
          [...args, ...(this.bin === 'agy' ? ['usage', '--json'] : ['login', 'status'])],
          { ...context, timeout: 9000 },
        )
        authenticated = this.bin === 'codex' || JSON.parse(stdout).status === 'SUCCESS'
      } catch {}
      return {
        available: true,
        authenticated,
        detail: version + (authenticated ? ' · 已连接' : ' · 登录状态待验证'),
      }
    } catch {
      return { available: false, authenticated: false, detail: '未找到 ' + this.bin }
    }
  }
  async run(req: Request) {
    if (req.signal?.aborted) throw abortError()
    // Models only receive ephemeral copies of the supplied images, never the project store.
    const cwd = mkdtempSync(join(tmpdir(), 'protoflow-'))
    let onAbort: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let forceKill: ReturnType<typeof setTimeout> | undefined
    try {
      const agy = this.bin === 'agy',
        probe = req.schema === 'probe',
        schema = schemaPath(req.schema)
      const images = req.images.map((p, i) => {
        const dest = join(cwd, 'ref' + i + extname(p))
        copyFileSync(p, dest)
        return dest
      })
      const prompt = [
        req.instructions,
        req.prompt,
        ...(agy
          ? [
              '仅返回严格符合以下 JSON Schema 的纯 JSON，不要输出 Markdown 代码块或任何解释文字。',
              JSON.stringify(schemas[req.schema]),
            ]
          : []),
        images.length ? '仅允许读取以下参考图片 ' + images.join(' ') : '请勿调用任何工具。',
      ].join('\n')
      const args = agy
        ? [
            '--print=',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--disable-slash-commands',
            '--sandbox',
            // Only the connection handshake is trivial. Let the user's CLI
            // choose its configured effort for design, review and interaction.
            ...(probe ? ['--effort', 'low'] : []),
            '--add-dir',
            cwd,
            '--print-timeout',
            probe ? '120s' : '300s',
          ]
        : [
            'exec',
            '--ephemeral',
            '--skip-git-repo-check',
            '--json',
            '--sandbox',
            'read-only',
            '--output-schema',
            schema,
            '-C',
            cwd,
            ...images.flatMap((i) => ['-i', i]),
            '-',
          ]
      const tool = launchTool(this.bin)
      let timedOut = false
      const child = spawn(tool.command, [...tool.args, ...args], {
        cwd,
        env: childEnv(this.bin, cwd),
        ...(agy ? {} : { timeout: probe ? 65000 : 310000 }),
        stdio: 'pipe',
        windowsHide: true,
      })
      const stop = () => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGTERM')
          } catch {}
        }
        forceKill ??= setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            try {
              child.kill('SIGKILL')
            } catch {}
          }
        }, 1500)
      }
      if (agy) {
        timer = setTimeout(
          () => {
            timedOut = true
            stop()
          },
          probe ? 125000 : 310000,
        )
      }
      if (req.signal) {
        onAbort = stop
        req.signal.addEventListener('abort', onAbort, { once: true })
        if (req.signal.aborted) stop()
      }
      const exit = new Promise<number | null>((resolve, reject) => {
        child.on('error', reject)
        child.on('close', resolve)
      })
      let err = '',
        output: unknown,
        last = 0
      child.stderr.setEncoding('utf8').on('data', (s) => {
        err = (err + s).slice(-2000)
      })
      child.stdin.on('error', () => {})
      child.stdin.end(
        agy ? JSON.stringify({ event: 'user', message: { role: 'user', content: prompt } }) + '\n' : prompt,
      )
      const reader = createInterface({ input: child.stdout })
      reader.on('line', (line) => {
        try {
          const e = JSON.parse(line)
          if (e.event === 'result') {
            if (e.result.status === 'SUCCESS') output = e.result.structured_output ?? e.result.response
            else err += JSON.stringify(e.result.error || e.result.response || e.result.status)
          } else if (e.type === 'item.completed' && e.item.type === 'agent_message') output = e.item.text
          else if (e.type === 'error') err += e.message
          else if (Date.now() - last > 4000) {
            last = Date.now()
            req.step(stageLabel(req.schema))
          }
        } catch {}
      })
      let code: number | null
      try {
        code = await exit
      } catch {
        if (req.signal?.aborted) throw abortError()
        throw providerFailure(agy ? agyFailure(err, probe, timedOut, 1) : cliFailure(this.bin, err))
      } finally {
        reader.close()
      }
      if (req.signal?.aborted) throw abortError()
      if (timedOut || code !== 0 || !output) {
        if (agy) throw providerFailure(agyFailure(err, probe, timedOut, code))
        if (code === null || /deadline exceeded|timed? ?out|timeout/i.test(err))
          throw providerFailure(this.bin + (probe ? ' 连接验证超时，请检查网络后重试' : ' 生成超时'))
        throw providerFailure(cliFailure(this.bin, err))
      }
      return output
    } finally {
      if (onAbort && req.signal) req.signal.removeEventListener('abort', onAbort)
      if (timer) clearTimeout(timer)
      if (forceKill) clearTimeout(forceKill)
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
