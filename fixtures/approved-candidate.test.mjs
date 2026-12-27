import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const runner = fileURLToPath(new URL('./approved-candidate.mjs', import.meta.url))
const good = '{"positions":[0,2]}'
const wrong = '{"positions":[0,1]}'
const broken = '{"positions":[0,3]}'
const now = 100

function approve(artifact, expiresAt = now + 1) {
  const digest = createHash('sha256').update(artifact, 'utf8').digest('hex')
  return { digest, expiresAt }
}

function fixture(t) {
  const state = mkdtempSync(join(tmpdir(), 'approval-fixture-'))
  t.after(() => rmSync(state, { recursive: true, force: true }))

  function run(artifact, approval) {
    const child = spawnSync(process.execPath, [runner, state], {
      input: JSON.stringify({ artifact, approval, now }),
      encoding: 'utf8',
      timeout: 5000,
    })
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    return JSON.parse(child.stdout)
  }

  return { run, markers: () => readdirSync(state).sort() }
}

function baseline(reason) {
  return { path: 'baseline', reason, result: [0, 2] }
}

test('valid approval and exact result select the candidate', t => {
  const { run, markers } = fixture(t)
  assert.deepEqual(run(good, approve(good)), {
    path: 'candidate', reason: 'match', result: [0, 2],
  })
  assert.deepEqual(markers(), [])
})

for (const [artifact, reason] of [[wrong, 'mismatch'], [broken, 'error']]) {
  test(reason + ' returns baseline and records the exact veto across processes', t => {
    const { run, markers } = fixture(t)
    const approval = approve(artifact)
    assert.deepEqual(run(artifact, approval), baseline(reason))
    assert.deepEqual(markers(), [approval.digest])
    assert.deepEqual(run(artifact, approve(artifact, now + 2)), baseline('veto'))
    assert.deepEqual(markers(), [approval.digest])
  })
}

test('a different approval stays eligible alongside a veto', t => {
  const { run, markers } = fixture(t)
  const blocked = approve(wrong)
  assert.deepEqual(run(wrong, blocked), baseline('mismatch'))
  assert.deepEqual(run(good, approve(good)), {
    path: 'candidate', reason: 'match', result: [0, 2],
  })
  assert.deepEqual(run(wrong, blocked), baseline('veto'))
  assert.deepEqual(markers(), [blocked.digest])
})

for (const [label, approval] of [
  ['no approval', undefined],
  ['expiry at the decision time', approve(broken, now)],
  ['a mismatched digest', approve(good)],
  ['an invalid expiry', approve(broken, 'later')],
]) {
  test(label + ' selects baseline without running or vetoing the candidate', t => {
    const { run, markers } = fixture(t)
    assert.deepEqual(run(broken, approval), baseline('ineligible'))
    assert.deepEqual(markers(), [])
  })
}
