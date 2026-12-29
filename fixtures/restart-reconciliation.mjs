// Evaluate a decoded, synthetic snapshot. The caller supplies the authoritative facts.
const identityFields = ['job', 'session', 'ownerEpoch', 'checkpoint', 'revision']
const present = value => typeof value === 'string' && value.trim() === value && value.length > 0
const count = value => Number.isSafeInteger(value) && value >= 0
const hold = reason => ({ decision: 'HOLD', reason })

export function decideRestart(snapshot) {
  const { current, intent, stopReceipt, recovery, completion, cancelled, effects, budget, admission } = snapshot ?? {}
  if (!identityFields.every(field => present(current?.[field]))) return hold('unknown_identity')
  if (cancelled !== false) return hold('cancelled_or_unknown')
  const matches = record => identityFields.every(field => record?.[field] === current[field])
  const settled = record => matches(record) && record.authoritative === true &&
    record.durable === true && record.settled === true

  if (completion !== null) {
    if (stopReceipt === null && recovery === null && settled(completion) &&
        completion.outcome === 'completed') {
      return { decision: 'RECORDED_COMPLETION', acceptance: 'UNVERIFIED' }
    }
    return hold('completion_conflict_or_unknown')
  }

  if (!matches(intent) || !present(intent.id) || intent.reason !== 'planned_restart') {
    return hold('restart_intent_mismatch')
  }
  if (stopReceipt === null && recovery === null) return hold('missing_stop_evidence')
  for (const [observation, expected] of [[stopReceipt, 'stop_receipt'], [recovery, 'recovered_stop']]) {
    if (observation === null) continue
    if (!settled(observation) || observation.kind !== expected || observation.outcome !== 'paused' ||
        observation.reason !== intent.reason || observation.intentId !== intent.id) {
      return hold('stop_observation_conflict_or_unconfirmed')
    }
  }

  if (effects !== 'reconciled') return hold('effects_unconfirmed')
  if (!count(budget?.used) || !count(budget?.limit) || budget.used >= budget.limit) {
    return hold('budget_exhausted_or_invalid')
  }
  if (admission?.claimed !== false || admission.attempts !== 0) return hold('attempt_used_or_unknown')
  return { decision: 'ELIGIBLE_TO_CLAIM', remaining: budget.limit - budget.used }
}
