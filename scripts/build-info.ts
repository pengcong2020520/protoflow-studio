import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Only a clean, tagged build from the hosted release workflow may use the
// plain package version. Source archives need to work without .git or git.
export function describeBuild(version: string, commit: string, dirty: boolean, env: NodeJS.ProcessEnv) {
  if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) throw Error('版本号无效')
  const sha = /^[a-f0-9]{40}$/.test(commit) ? commit : ''
  const release = Boolean(env.PF_RELEASE_TAG)
  if (
    release &&
    (!sha ||
      dirty ||
      env.GITHUB_SHA !== sha ||
      env.PF_RELEASE_TAG !== 'v' + version ||
      env.GITHUB_ACTIONS !== 'true' ||
      env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      env.RUNNER_ENVIRONMENT !== 'github-hosted')
  )
    throw Error('正式打包需要主分支已核验的干净提交和匹配的版本号')
  const short = sha ? 'g' + sha.slice(0, 10) : 'source'
  const packaged = release ? version : version + '-dev.' + short + (dirty ? '.dirty' : '')
  return { version: packaged, commit: sha, release, display: release ? version + ' · ' + short : packaged }
}

export function buildInfo() {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  let commit = ''
  let dirty = false
  try {
    if (git('rev-parse', '--show-prefix')) throw Error('Not a project checkout')
    dirty = Boolean(git('status', '--porcelain'))
    commit = git('rev-parse', '--verify', 'HEAD')
  } catch {
    /* source archive */
  }
  return describeBuild(version, commit, dirty, process.env)
}

// electron-builder loads this file after the application build. Preserve the
// development version in the packaged manifest, including the actual revision.
export function packaging(
  info: ReturnType<typeof buildInfo>,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
) {
  const base = { extends: 'desktop/builder.yml', extraMetadata: { version: info.version } }
  if (!info.release) return base
  const keys =
    platform === 'darwin'
      ? ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
      : ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD']
  if (keys.some((key) => !env[key]?.trim())) throw Error('缺少签名或公证配置')
  if (platform === 'darwin' && /^[A-Z0-9]{10}$/.test(env.MAC_TEAM_ID || '')) {
    return {
      ...base,
      forceCodeSigning: true,
      mac: { identity: env.MAC_TEAM_ID, notarize: true, hardenedRuntime: true },
      dmg: { sign: true },
    }
  }
  if (platform === 'win32' && /^[A-Fa-f0-9]{40}$/.test(env.WINDOWS_SIGNER || '')) {
    return {
      ...base,
      forceCodeSigning: true,
      win: { signtoolOptions: { signingHashAlgorithms: ['sha256'] } },
    }
  }
  throw Error('未指定受信发布者或不支持当前签名平台')
}
