import assert from 'node:assert/strict'
import test from 'node:test'
import { decideRestart } from './restart-reconciliation.mjs'

function recoveredSnapshot() {
  const current = { job: 'catalog', session: 'draft', ownerEpoch: 'epoch-a', checkpoint: 'page-four', revision: 'rev-two' }
  const intent = { ...current, id: 'planned-a', reason: 'planned_restart' }
  return {
    current, intent, cancelled: false, completion: null, stopReceipt: null,
    recovery: { ...current, intentId: intent.id, reason: intent.reason, outcome: 'paused',
      kind: 'recovered_stop', authoritative: true, durable: true, settled: true },
    effects: 'reconciled', budget: { limit: 12, used: 4 }, admission: { claimed: false, attempts: 0 }
  }
}

function receipt(snapshot) {
  return { ...snapshot.recovery, kind: 'stop_receipt' }
}

test('missing receipt with a matching recovered pause leaves one attempt eligible to claim', () => {
  const snapshot = recoveredSnapshot()
  const original = structuredClone(snapshot)
  assert.deepEqual(decideRestart(snapshot), { decision: 'ELIGIBLE_TO_CLAIM', remaining: 8 })
  assert.deepEqual(snapshot, original)
})

test('matching normal pause receipt is sufficient without fallback', () => {
  const snapshot = recoveredSnapshot()
  assert.equal(decideRestart({ ...snapshot, stopReceipt: receipt(snapshot), recovery: null }).decision, 'ELIGIBLE_TO_CLAIM')
})

test('two matching observations agree', () => {
  const snapshot = recoveredSnapshot()
  assert.equal(decideRestart({ ...snapshot, stopReceipt: receipt(snapshot) }).decision, 'ELIGIBLE_TO_CLAIM')
})

test('durable matching terminal completion still needs independent acceptance', () => {
  const snapshot = recoveredSnapshot()
  const completion = { ...snapshot.current, outcome: 'completed', authoritative: true, durable: true, settled: true }
  assert.deepEqual(decideRestart({ ...snapshot, recovery: null, completion }),
    { decision: 'RECORDED_COMPLETION', acceptance: 'UNVERIFIED' })
  assert.equal(decideRestart({ ...snapshot, completion }).decision, 'HOLD')
  assert.equal(decideRestart({ ...snapshot, recovery: null, completion: { ...completion, session: 'other' } }).decision, 'HOLD')
})

const holds = [
  ['no evidence', { recovery: null }, 'missing_stop_evidence'],
  ['missing receipt field', { stopReceipt: undefined }, 'stop_observation_conflict_or_unconfirmed'],
  ['missing completion field', { completion: undefined }, 'completion_conflict_or_unknown'],
  ['missing current checkpoint', { current: {} }, 'unknown_identity'],
  ['user cancellation', { cancelled: true }, 'cancelled_or_unknown'],
  ['unknown cancellation', { cancelled: undefined }, 'cancelled_or_unknown'],
  ['effects in flight', { effects: 'pending' }, 'effects_unconfirmed'],
  ['missing effect evidence', { effects: undefined }, 'effects_unconfirmed'],
  ['budget exhausted', { budget: { limit: 4, used: 4 } }, 'budget_exhausted_or_invalid'],
  ['budget overspent', { budget: { limit: 4, used: 5 } }, 'budget_exhausted_or_invalid'],
  ['infinite budget', { budget: { limit: Infinity, used: 4 } }, 'budget_exhausted_or_invalid'],
  ['string budget', { budget: { limit: '12', used: 4 } }, 'budget_exhausted_or_invalid'],
  ['negative consumption', { budget: { limit: 12, used: -1 } }, 'budget_exhausted_or_invalid'],
  ['fractional consumption', { budget: { limit: 12, used: 1.5 } }, 'budget_exhausted_or_invalid'],
  ['missing budget', { budget: undefined }, 'budget_exhausted_or_invalid'],
  ['already claimed', { admission: { claimed: true, attempts: 0 } }, 'attempt_used_or_unknown'],
  ['already attempted', { admission: { claimed: false, attempts: 1 } }, 'attempt_used_or_unknown'],
  ['unknown admission', { admission: { claimed: false } }, 'attempt_used_or_unknown'],
  ['malformed attempt count', { admission: { claimed: false, attempts: '0' } }, 'attempt_used_or_unknown'],
  ['missing intent', { intent: null }, 'restart_intent_mismatch']
]
for (const [name, patch, reason] of holds) {
  test(name, () => assert.deepEqual(decideRestart({ ...recoveredSnapshot(), ...patch }), { decision: 'HOLD', reason }))
}

const conflicting = [
  ['job', 'other'], ['session', 'other'], ['ownerEpoch', 'epoch-old'], ['checkpoint', 'page-three'],
  ['revision', 'rev-one'], ['intentId', 'planned-old'], ['reason', 'user_stop'], ['outcome', 'unknown'],
  ['authoritative', false], ['durable', false], ['settled', false], ['kind', 'stop_receipt']
]
for (const [field, value] of conflicting) {
  test('recovery conflict in ' + field, () => {
    const snapshot = recoveredSnapshot()
    const recovery = { ...snapshot.recovery, [field]: value }
    const expected = { decision: 'HOLD', reason: 'stop_observation_conflict_or_unconfirmed' }
    assert.deepEqual(decideRestart({ ...snapshot, recovery }), expected)
    assert.deepEqual(decideRestart({ ...snapshot, recovery, stopReceipt: receipt(snapshot) }), expected)
  })
}

test('restart intent must belong to the same session and have the right cause', () => {
  const snapshot = recoveredSnapshot()
  for (const patch of [{ session: 'other' }, { reason: 'worker_failure' }, { id: '' }]) {
    assert.deepEqual(decideRestart({ ...snapshot, intent: { ...snapshot.intent, ...patch } }),
      { decision: 'HOLD', reason: 'restart_intent_mismatch' })
  }
})
