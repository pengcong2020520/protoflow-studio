import { imageMime } from '../../shared/inputs'
import { providerFailure } from '../errors'
import { childEnv } from './environment'
import { launchTool, localBins as bins } from './discovery'
import { execFile } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { schemas } from '../../shared/contracts'
import { check } from '../config/loader'
import type { HarnessAdapter, Request } from './types'

const execute = promisify(execFile)
const abortError = () => Object.assign(Error('已取消生成'), { name: 'AbortError' })
const usageLimit = /\busage limit (?:reached|exceeded)\b|\binsufficient_quota\b/i
// Provider output can include credentials, account names and private endpoint
// URLs. Only expose a small set of actionable failure categories.
export function cliFailure(bin: string, output: string) {
  if (bin === 'opencode' && usageLimit.test(output))
    return 'OpenCode 模型额度已用尽（429），请在 OpenCode 中切换模型或等待额度恢复'
  if (/\b403\b|access den(?:ied|y)|forbidden/i.test(output))
    return bin + ' 服务拒绝访问（403），请检查该 CLI 的账号权限和服务地址'
  if (
    /\b401\b|not logged in|unauthori[sz]ed|authentication required|unauthenticated|login required|invalid_grant/i.test(
      output,
    )
  )
    return bin === 'agy'
      ? 'agy 尚未授权，请在终端运行 agy login 后重试'
      : bin + ' 尚未授权，请先在本机 CLI 登录'
  if (/quota|429|rate.limit|resource_exhausted/i.test(output)) return '429 引擎额度不足或请求过快'
  if (/EAI_AGAIN|ENOTFOUND|ECONNREFUSED|network is unreachable|no such host|connection refused/i.test(output))
    return bin + ' 无法连接服务，请检查网络和代理后重试'
  return bin + ' 未响应，请检查登录、版本与网络'
}
// OpenCode can emit a failure event even if the process exits successfully.
// Only completed text parts belong in the JSON schema validator.
export function openCodeText(output: string) {
  const parts: string[] = []
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      throw providerFailure(cliFailure('opencode', line))
    }
    if (event?.type === 'error') throw providerFailure(cliFailure('opencode', line))
    if (event?.type === 'step_finish' && event.part?.reason === 'length')
      throw providerFailure('OpenCode 回复过长，内容被截断')
    if (event?.type === 'text' && typeof event.part?.text === 'string') parts.push(event.part.text)
  }
  const text = parts.join('').trim()
  check(text, 'OpenCode 未返回设计内容，请检查默认模型')
  return text
}

function openCodeEnv(cwd: string) {
  const permission = { '*': 'deny' }
  return {
    ...childEnv('opencode', cwd),
    OPENCODE_DISABLE_AUTOUPDATE: 'true',
    OPENCODE_PERMISSION: JSON.stringify(permission),
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      permission,
      share: 'disabled',
      agent: { protoflow: { mode: 'primary', permission } },
    }),
  }
}
export class LocalCli implements HarnessAdapter {
  constructor(readonly id: keyof typeof bins) {}
  async doctor() {
    try {
      const tool = launchTool(bins[this.id])
      const result = await execute(tool.command, [...tool.args, '--version'], {
        windowsHide: true,
        timeout: 5000,
        cwd: tmpdir(),
        env: childEnv(bins[this.id], tmpdir()),
        maxBuffer: 8192,
      })
      const version = result.stdout.match(/\d+\.\d+(?:\.\d+)?/)?.[0]
      return {
        available: true,
        authenticated: false,
        detail: (version ? 'v' + version + ' · ' : '') + '已安装，待验证',
      }
    } catch (e) {
      return {
        available: false,
        authenticated: false,
        detail: (e as NodeJS.ErrnoException).code === 'ENOENT' ? '未安装' : '版本检查失败',
      }
    }
  }
  async run(req: Request) {
    if (req.signal?.aborted) throw abortError()
    // No executable, arguments, working directory or agent definitions from the web client.
    const bin = bins[this.id]
    const cwd = mkdtempSync(join(tmpdir(), 'protoflow-design-'))
    let onAbort: (() => void) | undefined
    let forceKill: ReturnType<typeof setTimeout> | undefined
    try {
      const files = req.images.map((p, i) => {
        const name = 'ref' + i + extname(p)
        copyFileSync(p, join(cwd, name))
        return name
      })
      const schema = JSON.stringify(schemas[req.schema])
      const prompt = [req.instructions, '仅返回符合此 JSON Schema 的 JSON', schema, req.prompt].join('\n')
      let input = prompt,
        args: string[]
      switch (bin) {
        case 'pi':
          args = [
            '--print',
            '--no-session',
            '--no-tools',
            '--no-extensions',
            '--no-skills',
            '--no-prompt-templates',
            '--no-context-files',
            ...files.map((f) => '@' + f),
          ]
          break
        case 'claude':
          args = [
            '-p',
            '--no-session-persistence',
            '--output-format',
            'json',
            '--strict-mcp-config',
            '--setting-sources',
            '',
            '--permission-mode',
            'dontAsk',
            '--tools',
            files.length ? 'Read' : '',
          ]
          if (files.length) {
            args.push('--allowedTools', ...files.map((f) => 'Read(./' + f + ')'))
            input += ' \n只允许读取以下图片 ' + files.join(' ')
          }
          break
        case 'opencode':
          args = [
            'run',
            '--pure',
            '--print-logs',
            '--log-level',
            'ERROR',
            '--agent',
            'protoflow',
            '--format',
            'json',
            '--title',
            'ProtoFlow Studio',
            ...files.flatMap((f) => ['--file', f]),
          ]
          break
        case 'kimi':
          writeFileSync(
            join(cwd, 'designer.yaml'),
            'version: 1\nagent:\n  name: protoflow\n  system_prompt_path: ./system.md\n  tools: []\n',
          )
          writeFileSync(join(cwd, 'system.md'), req.instructions)
          args = [
            '--agent-file',
            join(cwd, 'designer.yaml'),
            '--print',
            '--final-message-only',
            '--input-format',
            'stream-json',
            '--output-format',
            'text',
          ]
          input = JSON.stringify({
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              ...files.map((f) => ({
                type: 'image_url',
                image_url: {
                  url: 'data:' + imageMime(f) + ';base64,' + readFileSync(join(cwd, f), 'base64'),
                },
              })),
            ],
          })
          break
      }
      const tool = launchTool(bin)
      const result = await new Promise<string>((resolve, reject) => {
        let quotaReached = false
        const child = execFile(
          tool.command,
          [...tool.args, ...args],
          {
            cwd,
            windowsHide: true,
            env: bin === 'opencode' ? openCodeEnv(cwd) : childEnv(bin, cwd),
            timeout: req.schema === 'probe' ? 60000 : 300000,
            maxBuffer: 4 * 1024 * 1024,
          },
          (error, out, err) => {
            if (req.signal?.aborted) return reject(abortError())
            if (error || quotaReached) return reject(providerFailure(cliFailure(bin, err + '\n' + out)))
            resolve(out)
          },
        )
        if (req.signal) {
          onAbort = () => {
            child.kill('SIGTERM')
            forceKill ??= setTimeout(() => {
              if (child.exitCode === null) child.kill('SIGKILL')
            }, 1500)
          }
          req.signal.addEventListener('abort', onAbort, { once: true })
          if (req.signal.aborted) onAbort()
        }
        // OpenCode retries an exhausted free plan internally, often past the probe timeout.
        // Stop on a definitive quota error. Never relay provider logs to the browser.
        if (bin === 'opencode') {
          let tail = ''
          child.stderr?.setEncoding('utf8').on('data', (chunk) => {
            if (!quotaReached && usageLimit.test(tail + chunk)) {
              quotaReached = true
              child.kill()
            }
            tail = chunk.slice(-64)
          })
        }
        child.stdin?.on('error', () => {})
        child.stdin?.end(input + '\n')
      })
      if (bin === 'pi' || bin === 'kimi') return result
      if (bin === 'opencode') return openCodeText(result)
      let record
      try {
        record = JSON.parse(result)
      } catch {
        throw providerFailure(bin + ' 未返回 JSON')
      }
      const value = record.result
      check(!record.is_error && value, cliFailure(bin, result))
      return value
    } finally {
      if (onAbort && req.signal) req.signal.removeEventListener('abort', onAbort)
      if (forceKill) clearTimeout(forceKill)
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
