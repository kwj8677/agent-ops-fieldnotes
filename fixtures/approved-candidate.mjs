import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

// This fixed snapshot and the interpreter define the scope of fixture approvals.
const rows = ['amber', 'blue', 'amber']
const baseline = rows.flatMap((color, index) => color === 'amber' ? [index] : [])

const { artifact, approval, now } = JSON.parse(readFileSync(0, 'utf8'))
const state = process.argv[2]
const digest = createHash('sha256').update(artifact, 'utf8').digest('hex')

function decide() {
  if (!approval || approval.digest !== digest ||
      !Number.isFinite(now) || !Number.isFinite(approval.expiresAt) ||
      now >= approval.expiresAt) {
    return { path: 'baseline', reason: 'ineligible', result: baseline }
  }
  if (readdirSync(state).includes(digest)) {
    return { path: 'baseline', reason: 'veto', result: baseline }
  }

  let reason = 'error'
  try {
    const { positions } = JSON.parse(artifact)
    if (!Array.isArray(positions) ||
        !positions.every(n => Number.isInteger(n) && n >= 0 && n < rows.length)) {
      throw new Error('invalid positions')
    }
    if (isDeepStrictEqual(positions, baseline)) {
      return { path: 'candidate', reason: 'match', result: positions }
    }
    reason = 'mismatch'
  } catch {
    // A failed candidate follows the same write-before-return path as a mismatch.
  }

  mkdirSync(join(state, digest))
  return { path: 'baseline', reason, result: baseline }
}

console.log(JSON.stringify(decide()))
