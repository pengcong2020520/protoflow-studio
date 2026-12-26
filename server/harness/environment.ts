import type { tools } from './discovery'

type Tool = (typeof tools)[keyof typeof tools]
// CLI login/config directories belong to the chosen provider. Do not forward
// unrelated tokens, shell startup hooks, Electron/Node flags or project paths.
const system = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'USERPROFILE',
  'USERNAME',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PATHEXT',
  'COMSPEC',
]
const network = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'all_proxy',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_EXTRA_CA_CERTS',
]
const login: Record<Tool, string[]> = {
  agy: ['AGY_HOME', 'AGY_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_CLOUD_PROJECT'],
  codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'],
  opencode: ['OPENCODE_API_KEY'],
  claude: [
    'CLAUDE_CONFIG_DIR',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
  ],
  kimi: ['KIMI_HOME', 'KIMI_API_KEY', 'KIMI_BASE_URL', 'MOONSHOT_API_KEY'],
  pi: ['PI_CODING_AGENT_DIR', 'PI_API_KEY'],
}

export function childEnv(tool?: Tool, cwd?: string, source: NodeJS.ProcessEnv = process.env) {
  const env: Record<string, string> = {}
  for (const key of tool ? [...system, ...network, ...login[tool]] : system) {
    const value = source[key]
    if (value !== undefined) env[key] = value
  }
  if (cwd) env.PWD = cwd
  return env
}
