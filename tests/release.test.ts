import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { describeBuild, packaging } from '../scripts/build-info'
import {
  checkedMerge,
  installers,
  matchAssets,
  measure,
  origin,
  publisher,
  repository,
  sourceLine,
  validTag,
  verifyRelease,
} from '../scripts/release-guard'

const sha = 'a'.repeat(40)
const head = 'b'.repeat(40)
const tag = 'v0.3.0'
const version = tag.slice(1)
const team = 'TEAM000001'
const signer = 'f'.repeat(40)
const env = {
  PF_RELEASE_TAG: tag,
  GITHUB_SHA: sha,
  GITHUB_ACTIONS: 'true',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  RUNNER_ENVIRONMENT: 'github-hosted',
}

test('开发包标记提交号、未提交改动和源码快照，正式版只接受对应的主线构建', () => {
  const dev = describeBuild(version, sha, false, {})
  assert.equal(dev.version, '0.3.0-dev.gaaaaaaaaaa')
  assert.match(describeBuild(version, sha, true, {}).display, /\.dirty$/)
  assert.match(describeBuild(version, '', false, {}).display, /\.source$/)
  assert.equal(packaging(dev, 'darwin', {}).extraMetadata.version, dev.version)
  assert.equal(describeBuild(version, sha, false, env).version, version)
  for (const bad of [
    { GITHUB_SHA: head },
    { GITHUB_REF: 'refs/pull/1/merge' },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { PF_RELEASE_TAG: 'v0.2.0' },
    { GITHUB_EVENT_NAME: 'push' },
  ])
    assert.throws(() => describeBuild(version, sha, false, { ...env, ...bad }))
  assert.throws(() => describeBuild(version, sha, true, env))
  for (const bad of ['v0.2.0', '0.3.0', 'v0.3.0-beta', 'v0.03.0', '../main', 'v0.3.0\n'])
    assert.throws(() => validTag(bad, version))
})

test('正式打包同时要求发布者、证书与对应平台的验证配置', () => {
  const info = describeBuild(version, sha, false, env)
  const mac = {
    MAC_TEAM_ID: team,
    CSC_LINK: 'test',
    CSC_KEY_PASSWORD: 'test',
    APPLE_API_KEY: 'test',
    APPLE_API_KEY_ID: 'test',
    APPLE_API_ISSUER: 'test',
  }
  const win = { WINDOWS_SIGNER: signer, WIN_CSC_LINK: 'test', WIN_CSC_KEY_PASSWORD: 'test' }
  for (const [platform, values] of [
    ['darwin', mac],
    ['win32', win],
  ] as const) {
    const config = packaging(info, platform, values)
    assert.ok('forceCodeSigning' in config && config.forceCodeSigning)
    assert.ok(!JSON.stringify(config).includes('test'))
    if (platform === 'darwin')
      assert.ok('mac' in config && config.mac?.identity === team && config.mac.notarize && config.dmg?.sign)
    for (const k of Object.keys(values))
      assert.throws(() => packaging(info, platform, { ...values, [k]: '' }))
  }
  assert.throws(() => publisher('', signer))
  assert.throws(() => publisher(team, 'abc'))
  assert.throws(() => packaging(info, 'linux', win))
})

const pr = {
  number: 18,
  merged_at: '2026-09-01T12:00:00Z',
  head: { sha: head },
  merge_commit_sha: sha,
  base: { ref: 'main' },
}
const run = (id: number, event: string, revision: string, file: string) => ({
  id,
  event,
  head_sha: revision,
  head_branch: event === 'pull_request' ? 'fix/test' : 'main',
  path: '.github/workflows/' + file + '.yml',
  head_repository: { full_name: repository },
  run_attempt: 2,
  status: 'completed',
  conclusion: 'success',
  updated_at: '2026-09-01T11:55:00Z',
})
const jobs = (...names: string[]) =>
  names.map((name) => ({ name, conclusion: 'success', completed_at: '2026-09-01T11:55:00Z', run_attempt: 2 }))
function checks() {
  const pull = [run(1, 'pull_request', head, 'check'), run(2, 'pull_request', head, 'desktop')]
  const push = [run(3, 'push', sha, 'check'), run(4, 'push', sha, 'desktop')]
  const attempts = [
    jobs('verify'),
    jobs('installer', 'mac-universal'),
    jobs('verify'),
    jobs('installer', 'mac-universal'),
  ]
  const api = (path: string) => {
    if (path === 'commits/' + sha + '/pulls') return [pr]
    if (path === `actions/runs?event=pull_request&head_sha=${head}&per_page=100`)
      return { workflow_runs: pull }
    if (path === `actions/runs?event=push&head_sha=${sha}&per_page=100`) return { workflow_runs: push }
    const id = /^actions\/runs\/([1-4])\/attempts\/2\/jobs\?per_page=100$/.exec(path)
    assert.ok(id, path)
    return { jobs: attempts[Number(id[1]) - 1] }
  }
  return { api, pull, push, attempts }
}

test('逐项核验 PR 合并时间和主线的同一提交，拒绝缺失、跳过、过期及其他工作流的结果', () => {
  assert.equal(checkedMerge(sha, checks().api), 18)
  assert.throws(() => checkedMerge(sha, () => []))
  const changes: ((s: ReturnType<typeof checks>) => unknown)[] = [
    (s) => (s.pull[0].head_sha = sha),
    (s) => (s.push[1].path = '.github/workflows/other.yml'),
    (s) => (s.push[0].conclusion = 'failure'),
    (s) => (s.attempts[0][0].completed_at = '2026-09-01T12:05:00Z'),
    (s) => (s.attempts[1][0].conclusion = 'skipped'),
    (s) => (s.attempts[2][0].run_attempt = 1),
    (s) => s.attempts[3].pop(),
    (s) => (s.push[0].head_repository.full_name = 'fork/other'),
  ]
  for (const change of changes) {
    const s = checks()
    change(s)
    assert.throws(() => checkedMerge(sha, s.api))
  }
})

function signed() {
  const id = origin(tag, sha, 18, 99, 2)
  const assets = [...installers, 'SHA256SUMS.txt'].map((name, i) => ({
    name,
    digest: 'sha256:' + String(i).repeat(64),
    size: i + 1,
  }))
  const proof = { ...id, repository, signers: publisher(team, signer), assets }
  const release = {
    tag_name: tag,
    draft: false,
    prerelease: false,
    assets: assets.map((a) => ({ ...a, state: 'uploaded' })),
    body: sourceLine(id),
  }
  const build = run(99, 'workflow_dispatch', sha, 'signed-draft')
  const steps = jobs('preflight', 'sign-mac', 'sign-windows', 'draft')
  const ref = { object: { type: 'commit', sha } }
  const api = (path: string) => {
    if (path === 'releases/tags/' + tag) return release
    if (path === 'git/ref/tags/' + tag) return ref
    if (path === 'actions/runs/99') return build
    if (path === 'actions/runs/99/attempts/2/jobs?per_page=100') return { jobs: steps }
    throw Error('Unexpected lookup ' + path)
  }
  return { build, release, proof, steps, ref, api }
}
test('公开同步只接收一次成功签名验收的三个原始附件，拒绝混用版本、工作流或重试轮次', () => {
  const good = signed()
  assert.equal(verifyRelease(tag, good.api, () => good.proof).length, 3)
  assert.throws(() =>
    verifyRelease(tag, good.api, () => {
      throw Error('验收记录已失效')
    }),
  )
  const changes: ((s: ReturnType<typeof signed>) => unknown)[] = [
    (s) => (s.ref.object.sha = head),
    (s) => (s.build.path = '.github/workflows/desktop.yml'),
    (s) => (s.build.run_attempt = 3),
    (s) => (s.build.head_sha = head),
    (s) => (s.steps[1].conclusion = 'failure'),
    (s) => (s.steps[2].conclusion = 'skipped'),
    (s) => (s.proof.run = 123),
    (s) => (s.proof.pr = 88),
    (s) => (s.proof.signers.windows = ''),
    (s) => (s.proof.sha = head),
    (s) => (s.release.draft = true),
    (s) => (s.release.prerelease = true),
    (s) => (s.release.body += '\n' + s.release.body),
    (s) => (s.release.assets[1].digest = s.release.assets[0].digest),
    (s) => (s.release.assets[2].size = 500),
    (s) => s.release.assets.push(s.release.assets[1]),
    (s) => (s.release.assets[1].state = 'new'),
    (s) => s.proof.assets.splice(0, 1),
  ]
  for (const change of changes) {
    const s = signed()
    change(s)
    assert.throws(() => verifyRelease(tag, s.api, () => s.proof))
  }
})

test('从经过安装测试的文件计算摘要，在制作草稿前拒绝被替换的文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'protoflow-release-'))
  try {
    const expected = installers.map((name) => {
      writeFileSync(join(dir, name), name)
      return createHash('sha256').update(name).digest('hex')
    })
    await assert.rejects(measure(dir, [expected[1], expected[0]]))
    const evidence = await measure(dir, expected)
    assert.equal(
      readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8'),
      installers.map((n, i) => expected[i] + '  ' + n + '\n').join(''),
    )
    assert.equal(
      matchAssets(
        evidence.map((a) => ({ ...a, state: 'uploaded' })),
        evidence,
      ).length,
      3,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
