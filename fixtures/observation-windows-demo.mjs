import { compareWindows } from './observation-windows.mjs'

const required = ['north', 'south']
const sample = (source, total, failures, coverage = 'complete') =>
  ({ source, coverage, total, failures })
const baseline = {
  start: 0, end: 60, metric: 'failed-jobs-v1', unit: 'job', policy: 'all-eligible-v1',
  sources: [sample('north', 50, 6), sample('south', 50, 2)]
}
const candidate = { ...baseline, start: 60, end: 120 }

const cases = [
  ['unread tail', [sample('north', 19, 0), sample('south', 21, 0, 'rotation')]],
  ['complete lower rate', [sample('north', 50, 1), sample('south', 50, 1)]],
  ['complete zero failures', [sample('north', 50, 0), sample('south', 50, 0)]]
]
for (const [name, sources] of cases) {
  console.log(name, JSON.stringify(compareWindows(required, baseline, { ...candidate, sources })))
}
