const count = value => Number.isSafeInteger(value) && value >= 0
const label = value => typeof value === 'string' && value.trim().length > 0
const gaps = new Set([
  'rotation', 'disappearance', 'truncation', 'unsupported-compression',
  'stale', 'invalid', 'missing', 'unavailable', 'unknown'
])

function readWindow(window, required) {
  if (!count(window?.start) || !count(window.end) || window.start >= window.end ||
      !label(window.metric) || !label(window.unit) || !label(window.policy) ||
      !Array.isArray(window.sources)) {
    return { reason: 'invalid-window' }
  }

  const exposures = new Map()
  let total = 0n
  let failures = 0n
  for (const sample of window.sources) {
    if (!required.has(sample?.source) || exposures.has(sample.source)) {
      return { reason: 'source-set-mismatch' }
    }
    if (sample.coverage !== 'complete') {
      return { reason: gaps.has(sample.coverage) ? sample.coverage : 'unknown' }
    }
    if (!count(sample.total) || !count(sample.failures) || sample.failures > sample.total) {
      return { reason: 'invalid-counts' }
    }
    exposures.set(sample.source, sample.total)
    total += BigInt(sample.total)
    failures += BigInt(sample.failures)
  }
  if (exposures.size !== required.size) return { reason: 'missing-source' }
  if (total === 0n) return { reason: 'zero-denominator' }
  return { exposures, total, failures }
}

export function compareWindows(requiredSources, baseline, candidate) {
  if (!Array.isArray(requiredSources) || requiredSources.length === 0 ||
      !Array.from(requiredSources).every(label) ||
      new Set(requiredSources).size !== requiredSources.length) {
    return { decision: 'HOLD', reason: 'invalid-required-sources' }
  }

  const required = new Set(requiredSources)
  const before = readWindow(baseline, required)
  if (before.reason) return { decision: 'HOLD', window: 'baseline', reason: before.reason }
  const after = readWindow(candidate, required)
  if (after.reason) return { decision: 'HOLD', window: 'candidate', reason: after.reason }

  if (baseline.end > candidate.start) {
    return { decision: 'HOLD', reason: 'overlap-or-out-of-order' }
  }
  if (baseline.end - baseline.start !== candidate.end - candidate.start ||
      baseline.metric !== candidate.metric || baseline.unit !== candidate.unit ||
      baseline.policy !== candidate.policy) {
    return { decision: 'HOLD', reason: 'measurement-mismatch' }
  }
  for (const source of required) {
    if (before.exposures.get(source) !== after.exposures.get(source)) {
      return { decision: 'HOLD', reason: 'exposure-mismatch' }
    }
  }

  // Equal per-source exposure implies an equal, positive denominator.
  let decision = 'UNCHANGED_OBSERVED_RATE'
  if (after.failures < before.failures) decision = 'LOWER_OBSERVED_RATE'
  if (after.failures > before.failures) decision = 'HIGHER_OBSERVED_RATE'
  return {
    decision,
    baseline: { failures: String(before.failures), total: String(before.total) },
    candidate: { failures: String(after.failures), total: String(after.total) }
  }
}
