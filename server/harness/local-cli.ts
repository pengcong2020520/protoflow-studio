import { executable } from './discovery'
import { execFile } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { schemas } from '../../shared/contracts'
import { check } from '../config/loader'
import type { HarnessAdapter, Request } from './types'

const execute = promisify(execFile)
// Provider output can include credentials, account names and private endpoint
// URLs. Only expose a small set of actionable failure categories.
export function cliFailure(bin: string, output: string) {
  if (/\b403\b|access den(?:ied|y)|forbidden/i.test(output))
    return bin + ' 服务拒绝访问（403），请检查该 CLI 的账号权限和服务地址'
  if (/\b401\b|not logged in|unauthori[sz]ed|authentication required/i.test(output))
    return bin + ' 尚未授权，请先在本机 CLI 登录'
  if (/quota|429|rate.limit/i.test(output)) return '429 引擎额度不足或请求过快'
  return bin + ' 未响应，请检查登录、版本与网络'
}
const bins = { 'gemini-cli': 'gemini', 'claude-cli': 'claude', 'kimi-cli': 'kimi', 'pi-cli': 'pi' } as const
export class LocalCli implements HarnessAdapter {
  constructor(readonly id: keyof typeof bins) {}
  async doctor() {
    try {
      const result = await execute(executable(bins[this.id]) ?? bins[this.id], ['--version'], {
        timeout: 5000,
        cwd: tmpdir(),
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
    // No executable, arguments, working directory or agent definitions from the web client.
    const bin = bins[this.id]
    const cwd = mkdtempSync(join(tmpdir(), 'protoflow-design-'))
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
        case 'gemini':
          writeFileSync(join(cwd, 'policy.toml'), '[[rule]]\ndecision = "deny"\npriority = 999\n')
          args = [
            '--policy',
            join(cwd, 'policy.toml'),
            '--output-format',
            'json',
            '-p',
            files.length ? files.map((f) => '@' + f).join(' ') : '请按输入的契约回复。',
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
                  url:
                    'data:image/' + extname(f).slice(1) + ';base64,' + readFileSync(join(cwd, f), 'base64'),
                },
              })),
            ],
          })
          break
      }
      const result = await new Promise<string>((resolve, reject) => {
        const child = execFile(
          executable(bin) ?? bin,
          args,
          { cwd, timeout: req.schema === 'probe' ? 60000 : 300000, maxBuffer: 4 * 1024 * 1024 },
          (error, out, err) => {
            if (error) return reject(Error(cliFailure(bin, err + '\n' + out)))
            resolve(out)
          },
        )
        child.stdin?.on('error', () => {})
        child.stdin?.end(input + '\n')
      })
      if (bin === 'pi' || bin === 'kimi') return result
      let record
      try {
        record = JSON.parse(result)
      } catch {
        throw Error(bin + ' 未返回 JSON')
      }
      const value = bin === 'claude' ? record.result : record.response
      check(!record.is_error && value, cliFailure(bin, result))
      return value
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
