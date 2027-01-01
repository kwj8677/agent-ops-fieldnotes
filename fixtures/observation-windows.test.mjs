import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compareWindows } from './observation-windows.mjs'

const required = ['north', 'south']
const sample = (source, total = 50, failures = 0, coverage = 'complete') =>
  ({ source, total, failures, coverage })
const baseline = {
  start: 0, end: 60, metric: 'failed-jobs-v1', unit: 'job', policy: 'all-eligible-v1',
  sources: [sample('north', 50, 6), sample('south', 50, 2)]
}
const candidate = {
  ...baseline, start: 60, end: 120, sources: [sample('south'), sample('north')]
}

for (const [failures, decision] of [
  [0, 'LOWER_OBSERVED_RATE'], [2, 'LOWER_OBSERVED_RATE'],
  [8, 'UNCHANGED_OBSERVED_RATE'], [9, 'HIGHER_OBSERVED_RATE']
]) {
  test(`complete windows compare 8/100 to ${failures}/100`, () => {
    const sources = [sample('south', 50, failures), sample('north')]
    assert.deepEqual(compareWindows(required, baseline, { ...candidate, sources }), {
      decision, baseline: { failures: '8', total: '100' },
      candidate: { failures: String(failures), total: '100' }
    })
  })
}

for (const coverage of [
  'rotation', 'disappearance', 'truncation', 'unsupported-compression',
  'stale', 'invalid', 'missing', 'unavailable', 'unknown', 'unexpected', undefined
]) {
  test(`holds zero failures with ${coverage} coverage`, () => {
    const sources = [sample('north'), { ...sample('south'), coverage }]
    const expected = coverage === 'unexpected' || coverage === undefined ? 'unknown' : coverage
    assert.deepEqual(compareWindows(required, baseline, { ...candidate, sources }), {
      decision: 'HOLD', window: 'candidate', reason: expected
    })
  })
}

test('incomplete baseline also holds', () => {
  const sources = [sample('north'), sample('south', 50, 0, 'unavailable')]
  assert.deepEqual(compareWindows(required, { ...baseline, sources }, candidate), {
    decision: 'HOLD', window: 'baseline', reason: 'unavailable'
  })
})

for (const [name, patch, reason] of [
  ['absent source', { sources: [sample('north')] }, 'missing-source'],
  ['duplicate source', { sources: [sample('north'), sample('north')] }, 'source-set-mismatch'],
  ['unexpected source', { sources: [sample('north'), sample('west')] }, 'source-set-mismatch'],
  ['empty denominator', { sources: [sample('north', 0), sample('south', 0)] }, 'zero-denominator'],
  ['negative count', { sources: [sample('north', -1), sample('south')] }, 'invalid-counts'],
  ['fractional count', { sources: [sample('north', 50, 0.5), sample('south')] }, 'invalid-counts'],
  ['unsafe count', { sources: [sample('north', 2 ** 53), sample('south')] }, 'invalid-counts'],
  ['string count', { sources: [sample('north', '50'), sample('south')] }, 'invalid-counts'],
  ['excess failures', { sources: [sample('north', 50, 51), sample('south')] }, 'invalid-counts'],
  ['malformed source list', { sources: {} }, 'invalid-window'],
  ['empty label', { metric: '' }, 'invalid-window'],
  ['invalid interval', { end: 60 }, 'invalid-window'],
  ['overlap', { start: 59, end: 119 }, 'overlap-or-out-of-order'],
  ['reversed order', { start: 120, end: 180 }, 'overlap-or-out-of-order'],
  ['different duration', { end: 121 }, 'measurement-mismatch'],
  ['different metric', { metric: 'v2' }, 'measurement-mismatch'],
  ['different unit', { unit: 'attempt' }, 'measurement-mismatch'],
  ['different policy', { policy: 'sampled' }, 'measurement-mismatch'],
  ['different exposure', { sources: [sample('north', 49), sample('south')] }, 'exposure-mismatch'],
  ['same total, changed mix', { sources: [sample('north', 49), sample('south', 51)] }, 'exposure-mismatch']
]) {
  test(`holds ${name}`, () => {
    const changed = { ...candidate, ...patch }
    const result = name === 'reversed order'
      ? compareWindows(required, changed, baseline)
      : compareWindows(required, baseline, changed)
    assert.equal(result.decision, 'HOLD')
    assert.equal(result.reason, reason)
  })
}

test('requires an explicit, unique source contract', () => {
  for (const invalid of [undefined, [], ['north', 'north'], ['north', ' '], Array(1)]) {
    assert.deepEqual(compareWindows(invalid, baseline, candidate), {
      decision: 'HOLD', reason: 'invalid-required-sources'
    })
  }
})

test('preserves exact aggregate counts above the safe integer range', () => {
  const max = Number.MAX_SAFE_INTEGER
  const before = { ...baseline, sources: [sample('north', max, max), sample('south', max, max)] }
  const after = { ...candidate, sources: [sample('north', max, max - 1), sample('south', max, max)] }
  assert.deepEqual(compareWindows(required, before, after), {
    decision: 'LOWER_OBSERVED_RATE',
    baseline: { failures: '18014398509481982', total: '18014398509481982' },
    candidate: { failures: '18014398509481981', total: '18014398509481982' }
  })
})

test('demo prints a hold followed by two complete comparisons', () => {
  const path = fileURLToPath(new URL('./observation-windows-demo.mjs', import.meta.url))
  const lines = execFileSync(process.execPath, [path], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(lines.map(line => JSON.parse(line.slice(line.indexOf('{'))).decision), [
    'HOLD', 'LOWER_OBSERVED_RATE', 'LOWER_OBSERVED_RATE'
  ])
})
