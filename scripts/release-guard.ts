// Run directly on Node 24. No dependency installation or application code
// execution is needed in the job that authorizes a public download.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const repository = 'pengcong2020520/protoflow-studio'
export const installers = ['ProtoFlow-Studio.dmg', 'ProtoFlow-Studio-Setup.exe'] as const
const manifest = 'SHA256SUMS.txt'
const names = [...installers, manifest]
const signedWorkflow = '.github/workflows/signed-draft.yml'
const shaPattern = /^[a-f0-9]{40}$/
const positive = (n: number) => Number.isSafeInteger(n) && n > 0

type Run = {
  id: number
  event: string
  path: string
  head_sha: string
  head_branch: string
  head_repository: { full_name: string }
  run_attempt: number
  conclusion: string
  status: string
  updated_at: string
}
type Job = { name: string; conclusion: string; completed_at: string; run_attempt: number }
type Pull = {
  number: number
  merged_at: string
  merge_commit_sha: string
  head: { sha: string }
  base: { ref: string }
}
type Asset = { name: string; size: number; digest: string }
type Release = {
  tag_name: string
  draft: boolean
  prerelease: boolean
  body: string
  assets: (Asset & { state: string })[]
}
type Identity = { tag: string; sha: string; pr: number; run: number; attempt: number }
type Signers = { mac: string; windows: string }
type Evidence = Identity & { repository: string; signers: Signers; assets: Asset[] }
type Api = (path: string) => unknown

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message)
}
export function validTag(tag: string, version?: string) {
  requireThat(
    /^v(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(tag) && (version === undefined || tag === 'v' + version),
    '正式标签与包版本不符',
  )
}
function gh(...args: string[]) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
}
const github: Api = (path) => JSON.parse(gh('api', 'repos/' + repository + '/' + path))
function checkRun(
  run: Run,
  sha: string,
  event: string,
  path: string,
  required: string[],
  api: Api,
  before?: number,
) {
  requireThat(
    run?.head_sha === sha &&
      run.head_repository?.full_name === repository &&
      run.path === path &&
      run.event === event &&
      (event === 'pull_request' || run.head_branch === 'main') &&
      positive(run.id) &&
      positive(run.run_attempt) &&
      run.status === 'completed' &&
      run.conclusion === 'success',
    '未找到通过检查的工作流 ' + path,
  )
  const { jobs } = api(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`) as {
    jobs: Job[]
  }
  for (const name of required) {
    const matching = jobs.filter((job) => job.name === name)
    const job = matching[0]
    requireThat(
      matching.length === 1 &&
        job.run_attempt === run.run_attempt &&
        job.conclusion === 'success' &&
        Number.isFinite(Date.parse(job.completed_at)) &&
        (before === undefined || Date.parse(job.completed_at) <= before),
      '未通过指定轮次或合并前检查 ' + name,
    )
  }
}

// Check the PR head before merge and the exact merge commit on main. A green
// status with a matching name posted by a different workflow is insufficient.
export function checkedMerge(sha: string, api: Api = github) {
  requireThat(shaPattern.test(sha), '提交号无效')
  const matches = (api('commits/' + sha + '/pulls') as Pull[]).filter(
    (p) =>
      p.base.ref === 'main' &&
      p.merge_commit_sha === sha &&
      Number.isFinite(Date.parse(p.merged_at)) &&
      shaPattern.test(p.head.sha),
  )
  const pr = matches[0]
  requireThat(matches.length === 1 && positive(pr.number), '需要已合并到 main 的 PR')
  for (const event of ['pull_request', 'push']) {
    const revision = event === 'push' ? sha : pr.head.sha
    const { workflow_runs: runs } = api(`actions/runs?event=${event}&head_sha=${revision}&per_page=100`) as {
      workflow_runs: Run[]
    }
    for (const [file, jobs] of [
      ['check', ['verify']],
      ['desktop', ['installer', 'mac-universal']],
    ] as const) {
      const path = '.github/workflows/' + file + '.yml'
      const found = runs.filter((r) => r.path === path).sort((a, b) => b.id - a.id)[0]
      checkRun(
        found,
        revision,
        event,
        path,
        [...jobs],
        api,
        event === 'pull_request' ? Date.parse(pr.merged_at) : undefined,
      )
    }
  }
  return pr.number
}
export function publisher(mac: string, windows: string) {
  requireThat(
    /^[A-Z0-9]{10}$/.test(mac) && /^[a-f0-9]{40}$/i.test(windows),
    '缺少受信的 Mac 团队或 Windows 证书指纹',
  )
  return { mac, windows: windows.toUpperCase() }
}
export function origin(tag: string, sha: string, pr: number, run: number, attempt: number): Identity {
  validTag(tag)
  requireThat(shaPattern.test(sha) && [pr, run, attempt].every(positive), '构建来源无效')
  return { tag, sha, pr, run, attempt }
}
export function sourceLine(id: Identity) {
  return `ProtoFlow build ${id.run}/${id.attempt} · ${id.sha} · PR #${id.pr}`
}
function parseLine(body: string, tag: string) {
  const lines = body.split(/\r?\n/).filter((row) => row.startsWith('ProtoFlow build '))
  const m = /^ProtoFlow build ([1-9]\d*)\/([1-9]\d*) · ([a-f0-9]{40}) · PR #([1-9]\d*)$/.exec(lines[0])
  requireThat(lines.length === 1 && m, '缺少唯一的构建来源')
  return origin(tag, m[3], Number(m[4]), Number(m[1]), Number(m[2]))
}
async function hash(dir: string, name: string): Promise<Asset> {
  const file = join(dir, name)
  const digester = createHash('sha256')
  for await (const chunk of createReadStream(file)) digester.update(chunk)
  const size = statSync(file).size
  requireThat(positive(size), '空的发布文件')
  return { name, size, digest: 'sha256:' + digester.digest('hex') }
}
export async function measure(dir: string, expected: string[]) {
  const files = await Promise.all(installers.map((name) => hash(dir, name)))
  requireThat(
    files.every((f, i) => f.digest === 'sha256:' + expected[i]),
    '安装测试后文件发生变化',
  )
  writeFileSync(join(dir, manifest), files.map((f) => f.digest.slice(7) + '  ' + f.name + '\n').join(''), {
    flag: 'wx',
  })
  return [...files, await hash(dir, manifest)]
}
export function matchAssets(assets: Release['assets'], evidence: Asset[]) {
  requireThat(assets.length === names.length && evidence.length === names.length, '发布附件数量错误')
  return names
    .map((name) => {
      const item = assets.find((f) => f.name === name)
      const recorded = evidence.find((f) => f.name === name)
      requireThat(
        item?.state === 'uploaded' &&
          positive(item.size) &&
          /^sha256:[a-f0-9]{64}$/.test(item.digest) &&
          recorded?.digest === item.digest &&
          recorded.size === item.size,
        '附件与签名验收记录不匹配 ' + name,
      )
      return { name, size: item.size, digest: item.digest }
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
}

// A mutable release body is only an index. Fetch the evidence independently
// from the successful run on this repository and verify every field.
export function verifyRelease(tag: string, api: Api, readEvidence: (id: Identity) => Evidence) {
  validTag(tag)
  const release = api('releases/tags/' + tag) as Release
  requireThat(
    release.tag_name === tag && release.draft === false && release.prerelease === false,
    '仅同步正式发布',
  )
  const id = parseLine(release.body, tag)
  const { object } = api('git/ref/tags/' + tag) as { object: { sha: string; type: string } }
  requireThat(object.type === 'commit' && object.sha === id.sha, '标签与受检提交不一致')
  const run = api('actions/runs/' + id.run) as Run
  requireThat(run.id === id.run && run.run_attempt === id.attempt, '构建轮次不匹配')
  checkRun(
    run,
    id.sha,
    'workflow_dispatch',
    signedWorkflow,
    ['preflight', 'sign-mac', 'sign-windows', 'draft'],
    api,
  )
  const evidence = readEvidence(id)
  requireThat(
    evidence.repository === repository &&
      evidence.tag === tag &&
      evidence.sha === id.sha &&
      evidence.pr === id.pr &&
      evidence.run === id.run &&
      evidence.attempt === id.attempt,
    '不是同一已验收的构建',
  )
  publisher(evidence.signers.mac, evidence.signers.windows)
  return matchAssets(release.assets, evidence.assets)
}

function env(name: string) {
  const value = process.env[name]
  requireThat(value, '缺少环境变量 ' + name)
  return value
}
function preflight(tag: string) {
  const sha = env('GITHUB_SHA')
  validTag(tag, JSON.parse(readFileSync('package.json', 'utf8')).version)
  requireThat(
    env('GITHUB_EVENT_NAME') === 'workflow_dispatch' &&
      env('GITHUB_REF') === 'refs/heads/main' &&
      (github('git/ref/heads/main') as { object: { sha: string } }).object.sha === sha,
    '仅可构建最新主线提交',
  )
  const existing = github('git/matching-refs/tags/' + tag) as { ref: string }[]
  requireThat(!existing.some((ref) => ref.ref === 'refs/tags/' + tag), '标签已存在，请递增版本')
  const signers = publisher(env('MAC_TEAM_ID'), env('WINDOWS_SIGNER'))
  const id = origin(
    tag,
    sha,
    checkedMerge(sha),
    Number(env('GITHUB_RUN_ID')),
    Number(env('GITHUB_RUN_ATTEMPT')),
  )
  return { ...id, repository, signers }
}
if (import.meta.main) {
  requireThat(env('GITHUB_REPOSITORY') === repository, '来源仓库错误')
  const tag = env('TAG')
  const dir = env('RUNNER_TEMP')
  switch (process.argv[2]) {
    case 'check':
      console.log(sourceLine(preflight(tag)))
      break
    case 'assemble': {
      const info = preflight(tag)
      const assets = await measure(join(dir, 'installers'), [env('MAC_DIGEST'), env('WINDOWS_DIGEST')])
      writeFileSync(join(dir, 'evidence.json'), JSON.stringify({ ...info, assets } satisfies Evidence), {
        flag: 'wx',
      })
      writeFileSync(join(dir, 'notes.txt'), sourceLine(info) + '\n', { flag: 'wx' })
      break
    }
    case 'verify': {
      const expected = verifyRelease(tag, github, (id) => {
        const target = join(dir, 'proof')
        gh(
          'run',
          'download',
          String(id.run),
          '-R',
          repository,
          '--name',
          'release-evidence-' + id.attempt,
          '--dir',
          target,
        )
        return JSON.parse(readFileSync(join(target, 'evidence.json'), 'utf8'))
      })
      writeFileSync(join(dir, 'expected.json'), JSON.stringify(expected), { flag: 'wx' })
      break
    }
    default:
      throw Error('未知发布步骤')
  }
}
