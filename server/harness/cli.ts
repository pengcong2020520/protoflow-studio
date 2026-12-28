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
// The multi-page plan and its screenshot review cover several screens per
// request. Keep a grace period for the CLI to flush the final JSON and exit.
export function cliBudget(bin: 'agy' | 'codex', schema: Request['schema']) {
  const probe = schema === 'probe'
  const linked = bin === 'agy' && (schema === 'interactions' || schema === 'interaction-review')
  const seconds = probe ? 60 : linked ? 600 : 300
  return { print: seconds + 's', timeout: (seconds + (probe ? 5 : 10)) * 1000 }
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
    let forceKill: ReturnType<typeof setTimeout> | undefined
    try {
      const agy = this.bin === 'agy',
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
      const budget = cliBudget(this.bin, req.schema)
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
            ...(req.schema === 'probe' ? ['--effort', 'low'] : []),
            '--add-dir',
            cwd,
            '--print-timeout',
            budget.print,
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
      const child = spawn(tool.command, [...tool.args, ...args], {
        cwd,
        env: childEnv(this.bin, cwd),
        timeout: budget.timeout,
        stdio: 'pipe',
        windowsHide: true,
      })
      const stop = () => {
        if (!child.killed) child.kill('SIGTERM')
        forceKill ??= setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL')
        }, 1500)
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
      const code = await exit
      if (req.signal?.aborted) throw abortError()
      if (code !== 0 || !output) {
        if (code === null || /deadline exceeded|timed? ?out|timeout/i.test(err))
          throw providerFailure(
            this.bin +
              (req.schema === 'probe'
                ? ' 连接验证超时，请检查网络后重试'
                : req.schema === 'interactions'
                  ? ' 跨页联动规划超时'
                  : req.schema === 'interaction-review'
                    ? ' 联动看图验收超时'
                    : ' 生成超时'),
          )
        if (agy && /unknown flag|flag provided but not defined|unrecognized option/i.test(err))
          throw providerFailure('agy CLI 不支持当前参数，请在终端运行 agy update 后重新连接')
        throw providerFailure(cliFailure(this.bin, err))
      }
      return output
    } finally {
      if (onAbort && req.signal) req.signal.removeEventListener('abort', onAbort)
      if (forceKill) clearTimeout(forceKill)
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
