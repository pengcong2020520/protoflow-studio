import { launchTool } from './discovery'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, extname } from 'node:path'
import { schemaPath, check } from '../config/loader'
import type { HarnessAdapter, Request } from './types'
const execute = promisify(execFile)
export class Cli implements HarnessAdapter {
  constructor(readonly bin: 'agy' | 'codex') {}
  get id() {
    return this.bin === 'agy' ? ('agy-cli' as const) : ('codex-cli' as const)
  }
  async doctor() {
    try {
      const { command, args } = launchTool(this.bin)
      const version = (
        await execute(command, [...args, '--version'], { timeout: 5000, windowsHide: true })
      ).stdout.trim()
      let authenticated = false
      try {
        const { stdout } = await execute(
          command,
          [...args, ...(this.bin === 'agy' ? ['usage', '--json'] : ['login', 'status'])],
          { timeout: 9000, windowsHide: true },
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
    // Models only receive ephemeral copies of the supplied images, never the project store.
    const cwd = mkdtempSync(join(tmpdir(), 'protoflow-'))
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
            '--effort',
            'low',
            '--json-schema',
            schema,
            '--add-dir',
            cwd,
            '--print-timeout',
            '300s',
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
        timeout: req.schema === 'probe' ? 60000 : 310000,
        stdio: 'pipe',
        windowsHide: true,
      })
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
            req.step('正在生成 · ' + req.schema)
          }
        } catch {}
      })
      const code = await exit
      if (/quota|429|rate.limit|resource_exhausted/i.test(err) && !output)
        throw Error('429 引擎额度不足或请求过快')
      check(code === 0 && output, this.bin + (code === null ? ' 超时' : ' 未返回有效结果，请检查登录与额度'))
      return output
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
