# agent-ops-fieldnotes

![MIT](https://img.shields.io/badge/license-MIT-blue) ![Chapters](https://img.shields.io/badge/chapters-23-brightgreen) ![Checks](https://img.shields.io/badge/checks-node%2022%20%7C%2024-informational)

[한국어](README.ko.md) · [Symptom index](#symptom-index) · [Architecture](#architecture) · [Evidence levels](#evidence-levels)

When a worker goes silent, how do you know whether repeating its last action is safe?

These fieldnotes draw on incidents running a self-hosted multi-agent AI system. Each chapter follows a symptom back to a specific decision and gives a way to test that decision with synthetic data.

The 23 chapters are for developers building agent harnesses, site reliability engineers and platform teams. Start with the symptom index or read by part.

## Symptom index

| Symptom | Likely cause | Chapter |
| --- | --- | --- |
| A job survives a reboot without a receipt | The reply may have been lost after commit | [01](chapters/01-unknown-outcome-after-reboot.md) |
| Cleanup picks a busy tab | The address substitutes for a claim | [02](chapters/02-browser-tab-ownership-before-cleanup.md) |
| One turn appears repeatedly in storage | Collectors assign local identities | [03](chapters/03-canonical-event-id-dedupe.md) |
| Status queries stall during builds | Execution competes with routing | [04](chapters/04-small-arm-vm-control-plane.md) |
| An older release lands last | Check completion determines delivery order | [05](chapters/05-parallel-checks-serialized-deploy.md) |
| An edited unit has no effect | The manager loaded a different definition | [06](chapters/06-systemd-dropins-symlink-cycles.md) |
| A registered tool is hard to find | Profile filters or ordering changed | [07](chapters/07-tool-list-first-screen-budget.md) |
| A late approval reaches another job | Consent lacks a target or expiry | [08](chapters/08-approval-ticket-lifetime.md) |
| Input lands in another window | Focus changed after observation | [09](chapters/09-observation-to-click-race.md) |
| Live work disappears during replacement | Admission stayed open during shutdown | [10](chapters/10-restart-drain-with-live-jobs.md) |
| Sensitive values surface in traces | Handlers serialize raw arguments | [11](chapters/11-logs-as-second-secret-store.md) |
| An old writer changes migrated data | The store accepts stale generations | [12](chapters/12-memory-authority-handover.md) |
| Private notes leave during search | Only incoming writes are filtered | [13](chapters/13-memory-search-egress-boundary.md) |
| Search waits for optional scoring | A downstream timeout exceeds the deadline | [14](chapters/14-reranker-circuit-breaker.md) |
| Smaller outputs lead to more calls | Compression removes decision evidence | [15](chapters/15-token-diet.md) |
| Cheaper calls cost more per completion | Retries disappear from accounting | [16](chapters/16-model-tier-routing.md) |
| Agents follow conflicting rules | Generated copies diverge | [17](chapters/17-instruction-drift.md) |
| Workers keep waking each other | Delivery doubles as assignment | [18](chapters/18-multi-agent-wake-loop.md) |
| Each repair starts another review | The bot accepts its own events | [19](chapters/19-pr-bot-self-reply-loop.md) |
| A frame appears after cancellation | Late results bypass generation checks | [20](chapters/20-remote-job-queue-cancel-expiry.md) |
| An approved candidate fails again after restart | Its exact version stayed eligible | [21](chapters/21-approved-candidate-quarantine.md) |
| A planned restart leaves no stop receipt | Continuation needs evidence tied to the original session | [22](chapters/22-bounded-restart-reconciliation.md) |
| A reported failure rate drops to zero | One or more sources have incomplete coverage | [23](chapters/23-incomplete-observation-windows.md) |

## Architecture

```mermaid
flowchart TD
  A["Control host [Ch. 4, 6, 7, 15, 16, 17]"] --> B["Job and event queues [Ch. 18, 20]"]
  B --> C["Workers [Ch. 10]"]
  C --> D["Browser and GUI actions [Ch. 2, 8, 9]"]
  D --> E["Effect journal [Ch. 1]"]
  E --> A
  C --> F["Collectors [Ch. 3, 11]"]
  F --> G["Canonical event [Ch. 3]"]
  G --> H["Store [Ch. 12]"]
  H --> I["Read paths [Ch. 13, 14, 21]"]
  I --> A
  J["PR and deployment loop [Ch. 5, 19]"] --> A
```

## Part I — Recovering from failure

- [01 · Unknown outcome after reboot](chapters/01-unknown-outcome-after-reboot.md) — Check the destination before replaying a write.
- [02 · Browser tab ownership before cleanup](chapters/02-browser-tab-ownership-before-cleanup.md) — Separate idle selection from permission to close.
- [03 · Canonical event ID dedupe](chapters/03-canonical-event-id-dedupe.md) — Commit the event before advancing the read position.

## Part II — Control plane and delivery

- [04 · A small ARM VM as control plane](chapters/04-small-arm-vm-control-plane.md) — Budget resident memory and move heavy work to workers.
- [05 · Parallel checks, serialized deploy](chapters/05-parallel-checks-serialized-deploy.md) — Read the target again inside the deployment lock.
- [06 · systemd drop-ins, symlink cycles and stale units](chapters/06-systemd-dropins-symlink-cycles.md) — Compare generated files with installed and loaded settings.

## Part III — Acting on the real world

- [07 · The first screen of tools is a budget](chapters/07-tool-list-first-screen-budget.md) — Track visibility and test server permissions separately.
- [08 · How long does an approval ticket live?](chapters/08-approval-ticket-lifetime.md) — Bind approval to the intended change and time.
- [09 · The observation to click race](chapters/09-observation-to-click-race.md) — Lease the display and inspect it again before input.
- [10 · Restart drain with live jobs](chapters/10-restart-drain-with-live-jobs.md) — Close admission and check session recovery.

## Part IV — Memory, search and logs

- [11 · When logs become a second secret store](chapters/11-logs-as-second-secret-store.md) — Bound structured fields and redact before writing.
- [12 · Handing over memory write authority](chapters/12-memory-authority-handover.md) — Require proof when transferring write authority.
- [13 · Where memory search crosses a boundary](chapters/13-memory-search-egress-boundary.md) — Check authority and mask outgoing candidates.
- [14 · A search deadline and a reranker circuit breaker](chapters/14-reranker-circuit-breaker.md) — Return lexical matches when time runs out.

## Part V — Many agents, one system

- [15 · The token diet that slowed work](chapters/15-token-diet.md) — Compare rework and final quality on repeat runs.
- [16 · Model tier routing with failure cost](chapters/16-model-tier-routing.md) — Count escalation against a fixed success test.
- [17 · Instruction drift](chapters/17-instruction-drift.md) — Check edits before rebuilding engine adapters.
- [18 · The multi-agent wake loop](chapters/18-multi-agent-wake-loop.md) — Read claims and receipts before another wake.
- [19 · The PR bot self-reply loop](chapters/19-pr-bot-self-reply-loop.md) — Pin review to a revision and bound repairs.
- [20 · Remote job queue cancellation and expiry](chapters/20-remote-job-queue-cancel-expiry.md) — Test job cancellation and frame disposal independently.
- [21 · Quarantine a regressed approval by digest](chapters/21-approved-candidate-quarantine.md) — Keep the baseline available and retain a veto for the failing version.
- [22 · Reconcile a missing restart receipt before resuming](chapters/22-bounded-restart-reconciliation.md) — Match recovered evidence, remaining budget and continuation admission.
- [23 · Zero is not evidence of improvement](chapters/23-incomplete-observation-windows.md) — Hold the comparison when a collection gap hides outcomes.

## How to read this

Start with the closest symptom. Follow the diagnostic steps before trying a fix. Use the last table to check which assumptions need local evidence.

## Evidence levels

| Level | Meaning |
| --- | --- |
| Observed | An operational observation in the author’s system. |
| Reference default | A setting or limit in one implementation. |
| Generalized | A design proposal to test locally. |
| Not measured | An outcome without a verified measurement. |

[Evidence rules](docs/verification-levels.md)

## Using these notes

1. Identify the record that can settle the disputed outcome.
2. Reproduce the interruption on a disposable fixture.
3. Run the proposed decision in read-only mode and examine disagreements.
4. Test rollback and define a stop condition before enabling writes.

## Run the restart decision demo

Run from the repository root with Node 22. The first snapshot has matching recovery evidence. The second changes the observed session.

```bash
node --input-type=module <<'JS'
import { decideRestart } from './fixtures/restart-reconciliation.mjs'
const current = { job: 'catalog', session: 'draft', ownerEpoch: 'epoch-a', checkpoint: 'page-four', revision: 'rev-two' }
const intent = { ...current, id: 'planned-a', reason: 'planned_restart' }
const recovery = { ...current, intentId: intent.id, reason: intent.reason, kind: 'recovered_stop',
  outcome: 'paused', settled: true, durable: true, authoritative: true }
const snapshot = { current, intent, recovery, stopReceipt: null, completion: null, cancelled: false,
  effects: 'reconciled', budget: { used: 4, limit: 12 }, admission: { claimed: false, attempts: 0 } }
console.log(decideRestart(snapshot))
console.log(decideRestart({ ...snapshot, recovery: { ...recovery, session: 'older-draft' } }))
JS
```

Expect `ELIGIBLE_TO_CLAIM` with eight units remaining, then `HOLD`. The demo has no runtime actions.

## Run the observation-window demo

Compare three candidates against the same complete 8/100 baseline. Expect `HOLD` for the gap and `LOWER_OBSERVED_RATE` for 2/100 and 0/100 against 8/100.

```bash
npm run demo:observation-windows
```

## Contributing

Run `npm test` with Node 22 or 24. See the [contribution guide](CONTRIBUTING.md) and [reporting policy](SECURITY.md).

## License

[MIT](LICENSE)
