import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, join, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
export const localBins = {
  'opencode-cli': 'opencode',
  'claude-cli': 'claude',
  'kimi-cli': 'kimi',
  'pi-cli': 'pi',
} as const
export const tools = { 'agy-cli': 'agy', 'codex-cli': 'codex', ...localBins } as const
export function executable(name: (typeof tools)[keyof typeof tools]) {
  const paths = new Set([
    ...(process.env.PATH || '').split(delimiter),
    join(homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])
  if (name === 'codex')
    paths.add('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS')
  if (name === 'opencode') paths.add(join(homedir(), '.opencode/bin'))
  for (const path of paths) {
    if (!isAbsolute(path)) continue
    const file = join(path, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch {}
  }
}
export function localTools(verified: ReadonlySet<string>) {
  return Object.fromEntries(
    Object.entries(tools).map(([id, name]) => {
      const available = !!executable(name)
      return [
        id,
        { available, authenticated: available && verified.has(id), detail: available ? '已安装' : '未安装' },
      ]
    }),
  )
}
