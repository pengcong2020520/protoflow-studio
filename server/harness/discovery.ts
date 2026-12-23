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
type Name = (typeof tools)[keyof typeof tools]
type Launch = { command: string; args: string[] }

function runnable(file: string) {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

// On Windows npm creates shell wrappers. Run known package entry points with
// Node and separate arguments. Never pass model or user input through cmd.exe.
const packages: Partial<Record<Name, string[]>> = {
  codex: ['@openai/codex/bin/codex.js'],
  claude: ['@anthropic-ai/claude-code/cli.js'],
  opencode: ['opencode-ai/bin/opencode'],
  pi: ['@earendil-works/pi-coding-agent/dist/cli.js', '@mariozechner/pi-coding-agent/dist/cli.js'],
}

export function findTool(name: Name, paths: string[], windows: boolean): Launch | undefined {
  const absolute = paths.filter(isAbsolute)
  for (const dir of absolute) {
    const file = join(dir, windows ? name + '.exe' : name)
    if (runnable(file)) return { command: file, args: [] }
    if (!windows || !runnable(join(dir, name + '.cmd'))) continue
    for (const relative of packages[name] || []) {
      const entry = join(dir, 'node_modules', relative)
      if (!runnable(entry)) continue
      const node = absolute.map((p) => join(p, 'node.exe')).find(runnable)
      if (node) return { command: node, args: [entry] }
    }
  }
}

function discover(name: Name) {
  const paths = new Set([...(process.env.PATH || '').split(delimiter), join(homedir(), '.local/bin')])
  if (process.platform === 'win32') {
    if (process.env.APPDATA) paths.add(join(process.env.APPDATA, 'npm'))
    if (process.env.LOCALAPPDATA) paths.add(join(process.env.LOCALAPPDATA, 'Microsoft/WinGet/Links'))
    paths.add(join(homedir(), '.bun/bin'))
  } else {
    paths.add('/opt/homebrew/bin')
    paths.add('/usr/local/bin')
    if (name === 'codex')
      paths.add('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS')
  }
  if (name === 'opencode') paths.add(join(homedir(), '.opencode/bin'))
  return findTool(name, [...paths], process.platform === 'win32')
}

export function launchTool(name: Name) {
  const tool = discover(name)
  if (!tool) throw Object.assign(Error('未找到 ' + name + '，请先安装并登录后重新扫描'), { code: 'ENOENT' })
  return tool
}

export function localTools(verified: ReadonlySet<string>) {
  return Object.fromEntries(
    Object.entries(tools).map(([id, name]) => {
      const available = !!discover(name)
      return [
        id,
        { available, authenticated: available && verified.has(id), detail: available ? '已安装' : '未安装' },
      ]
    }),
  )
}
