import assert from 'node:assert/strict'
import { test } from 'node:test'
import { examples } from '../shared/example'
import { acceptedRound, passedReview, redrawProblem, type Round } from '../shared/project'
import { conflicts } from '../server/workflow/local-review'
import {
  avoidanceFeedback,
  conflictSource,
  redrawFailure,
  reviewInputs,
  verifiedNeighbours,
} from '../server/workflow/redraw-review'

const passed = (pair: string) => ({
  pair,
  similarLayout: false,
  similarStyle: false,
  evidence: '原图审核记录 ' + pair,
})

function accepted(id: string, history: Round[] = []): Round {
  const labels = history.flatMap((r) => r.cards).map((_, i) => 'H' + (i + 1))
  const pairs = ['A/B', 'A/C', 'B/C', ...labels.flatMap((h) => ['A/', 'B/', 'C/'].map((k) => k + h))]
  const r: Round = {
    id,
    parent: '',
    nodeId: '',
    depth: 0,
    kind: '认证样本',
    version: 1,
    visualMode: 'compare',
    cards: structuredClone(examples),
    complete: true,
    reviewState: 'done',
    comparedScreens: labels.length,
    reviews: [{ checks: pairs.map(passed), redraw: [] }],
  }
  r.reviewInputs = reviewInputs(r, history)
  assert.ok(acceptedRound(r))
  return r
}

test('重画退回原因定位到实际避让图，旧图、历史图与同组稿使用正确的编号', () => {
  const others = examples.filter((c) => c.variantKey !== 'B')
  const hits = ['A/B', 'B/C', 'B/H1', 'B/H4', 'B/H9', 'B/H10', 'B/OLD', 'B/LOCAL'].map(passed)
  const result = avoidanceFeedback(hits, 'B', 9, others, 'B/H10')
  assert.deepEqual(
    result.map((c) => ('avoidLabel' in c ? c.avoidLabel : null)),
    ['D7', 'D8', null, 'D1', 'D6', 'D9', 'D9', null],
  )
  assert.ok(hits.every((c) => !('avoidLabel' in c)))
})

test('在已有九稿的第一轮重画 B，沿用原图中另外 13 对证据并核对正反编号', () => {
  const first = accepted('first')
  const second = accepted('second', [first])
  const third = accepted('third', [first, second])
  const preserved = verifiedNeighbours(first, [second, third], 'B')
  assert.equal(preserved.checks.length, 13)
  assert.ok(preserved.checks.every((c) => !c.pair.split('/').includes('B')))
  assert.equal(preserved.reused['A/C'], 'A/C')
  assert.equal(preserved.reused['C/H4'], 'H3/A')
  assert.equal(preserved.checks.find((c) => c.pair === 'C/H4')?.evidence, passed('A/H3').evidence)
  // Historical labels are reassigned when the first batch is replaced.
  const flipped = verifiedNeighbours(second, [third, first], 'A')
  assert.equal(flipped.reused['C/H4'], 'C/H1')
  assert.equal(flipped.reused['C/H1'], 'H6/A')
})

test('换了文档、槽位、排版分组，缺失身份或曾经未通过，都必须重新读图', () => {
  const first = accepted('older')
  const next = accepted('next', [first])
  const lookup = (a: Round, b: Round) => verifiedNeighbours(a, [b], 'B').checks.map((c) => c.pair)
  assert.equal(lookup(first, next).length, 7)
  assert.deepEqual(lookup(first, { ...next, id: 'different' }), ['A/C'])
  assert.deepEqual(lookup(first, { ...next, reviewInputs: undefined }), ['A/C'])
  assert.deepEqual(lookup(first, { ...next, layoutGroup: 'another' }), ['A/C'])
  assert.deepEqual(lookup(first, { ...next, reviewState: 'failed' }), ['A/C'])
  assert.deepEqual(lookup({ ...first, reviewInputs: undefined }, { ...next, reviewInputs: undefined }), [])
  const edited = structuredClone(next)
  edited.cards[0].htmlFragment = '<div>未经过审核的新文档</div>'
  const unchanged = lookup(first, edited)
  assert.equal(unchanged.length, 5)
  assert.ok(unchanged.every((p) => !p.endsWith('/H1')))
  next.reviews![0].checks[0].similarStyle = true
  assert.deepEqual(lookup(first, next), ['A/C'])
})

test('原稿需要独立看图，遗漏、错号或相似不能靠其它三对通过覆盖', () => {
  const r = accepted('r')
  const proof = r.reviews![0]
  proof.replacement = passed('B/H1')
  assert.equal(passedReview([proof], 0), true)
  proof.replacement.pair = 'B/H2'
  assert.equal(acceptedRound(r), false)
  proof.replacement = { ...passed('B/H1'), similarLayout: true }
  assert.equal(acceptedRound(r), false)
  assert.deepEqual(conflicts(proof), [proof.replacement])
  proof.replacement = passed('B/H1')
  proof.checks.pop()
  assert.equal(acceptedRound(r), false)
})

test('不可动的非目标冲突指出实际方案，本机对照不带出项目内容', () => {
  const issue = { ...passed('A/H2'), similarStyle: true, evidence: '其他项目的私有内容' }
  assert.match(redrawFailure(issue, 'B'), /A 版.*H2.*风格.*先重画 A/)
  assert.match(redrawFailure({ ...issue, pair: 'B/H7' }, 'B', 'B/H7'), /原 B 版/)
  const local = redrawFailure({ ...issue, pair: 'B/LOCAL' }, 'B')
  assert.ok(local.includes('本机已有方案'))
  assert.doesNotMatch(local, /私有内容|LOCAL/)
})

test('历史图号按引用定位到图库轮次，过期引用与重画前的原稿不冒充其他页面', () => {
  const hit = { ...passed('A/H6'), similarLayout: true }
  const history = [accepted('next'), accepted('last')]
  const issue = conflictSource(hit, history)
  assert.deepEqual(issue, { label: 'H6', ref: 'last:C' })
  assert.equal(conflictSource({ ...hit, pair: 'B/H7' }, history), undefined)
  assert.equal(conflictSource({ ...hit, pair: 'B/LOCAL' }, history), undefined)
  const text = redrawFailure(hit, 'B')
  const job = { steps: [text], redrawConflict: issue }
  const cards = [accepted('initial'), ...history].flatMap((r) =>
    r.cards.map((c) => ({ ref: r.id + ':' + c.variantKey })),
  )
  assert.match(redrawProblem(job, cards), /A 版与第 3 轮 C 版的布局相似.*请先重画 A 版/)
  assert.match(redrawProblem(job, cards.slice(3)), /第 2 轮 C 版/)
  assert.equal(redrawProblem(job, cards.slice(0, 6)), text)
})
