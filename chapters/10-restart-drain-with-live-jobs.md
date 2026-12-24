---
title: "Restart drain with live jobs"
chapter: 10
part: "III"
symptom: "Live work disappears while a service is replaced"
tags: ["restart", "drain", "recovery"]
status: "generalized-from-production"
---

A service can start its replacement cleanly and still lose work that was active at the transition. A process health check tells an operator that the new process can answer. It does not tell them whether a session survived or whether an interrupted job can be found and resumed.

This chapter develops a drain protocol for replacing a service while long-running work exists. It covers the admission boundary, the inventory of live work, the decision at a drain deadline, and verification after the replacement. Examples use a synthetic worker and a disposable queue.

## The symptom

**Observed.** A release transition had to account for active sessions and jobs. Replacing the serving process while work was still in flight created a risk that a client would lose its connection or its ability to find the work. A successful start of the replacement provided no evidence by itself that existing sessions had been preserved.

Consider the order of signals. A service accepts a long job. A release begins while the job remains active. A supervisor starts the replacement and the new process responds to a health probe. The earlier client tries to recover the job. The operator must now establish whether the old job completed, remains active elsewhere, can be resumed from durable state, or has an unknown outcome. An absent client connection is insufficient evidence for any of these conclusions.

A particularly confusing case occurs when admission stays open during shutdown. The release logic sees no active jobs and proceeds. A request arrives after that observation but before the old process stops. The service accepts the request, then exits before handing it to durable storage or finishing it. The inventory was accurate when read, yet the transition was unsafe because the set of accepted work was still changing.

The opposite ordering is also dangerous. The old process stops, the new process starts, and a client retries because its connection dropped. If the first attempt already caused an external effect, a blind retry can duplicate it. Recovery must distinguish the state of the client connection, the durable job, and any external effect. A health endpoint covers only the serving process unless it explicitly verifies the other records.

## What was happening

A ferry cannot account for every passenger if it keeps boarding while pulling away from the dock. The passenger list can be correct at the moment it is printed and incomplete by departure. A drain closes boarding first, then reconciles the people already aboard before the transition.

A service has the same ordering problem. Admission and inventory must share a synchronization boundary. Once the gate closes, a new request is either rejected with a retryable response or durably queued for a later owner. An accepted request must appear in the live-work inventory before the drain is allowed to conclude that the service is idle. If admission checks a flag and later records the job without coordination, the gate can close between those operations and the missing-work race remains.

The inventory must represent all relevant forms of work. A session may exist without a currently executing request. A job may be running without an attached client. An accepted item may wait in a queue while a worker has already acknowledged it. The release mechanism needs a defined owner and recovery path for each state. Counting open connections alone overlooks disconnected jobs. Counting only active processes overlooks work waiting to be claimed.

Durable state and execution are also distinct. A job record may survive while the process that was working on it disappears. Recovery requires a checkpoint or a safe way to restart the work. Where an external effect has an uncertain result, the new owner must reconcile with the destination before retrying. Merely restoring a job identifier does not establish that the work is safe to repeat.

A drain deadline is a decision point, not evidence that work is finished. When the deadline arrives with live work, the system must apply a defined policy. It can abort the release and reopen admission, or proceed only after preserving and explicitly handing off or safely stopping the remaining work. A forced stop without a verified recovery path creates an unknown outcome. The operator needs to see that state and the identities of affected synthetic or opaque job records.

## How to tell it is this

1. Identify the old and new service versions using their runtime-reported identifiers. Record the time at which admission closes, the time inventory is read, and the time the old process stops.
2. List accepted jobs and sessions from the authoritative store. Compare those records with active workers, waiting items, and any available session-preservation record. Investigate differences rather than assuming the smallest count is correct.
3. Test an arrival at the gate boundary. Arrange for a request to race with gate closure and check that it is either rejected or durably represented in the inventory. A request must not be acknowledged in between those outcomes.
4. Pause a synthetic long-running job, initiate the transition, and inspect the release decision at the deadline. Confirm whether the transition waits, aborts, or uses a documented handoff with recoverable state.
5. After replacement, reconnect using the durable job identity. Check the running version, session state, job state, and any external effect independently. A restored connection without the expected job state is incomplete recovery.

A diagnostic query can compare synthetic accepted work with its latest state in a disposable relational store. Schema details vary, so the example is deliberately minimal. It reports missing state rows without exposing request content.

```bash
sqlite3 synthetic.db <<'SQL'
SELECT a.job_id
FROM accepted_jobs AS a
LEFT JOIN job_state AS s ON s.job_id = a.job_id
WHERE s.job_id IS NULL;
SQL
```

An empty result supports only the comparison represented by these tables. It does not prove that a worker can resume an interrupted job or that an external effect did not occur. Test those claims separately.

One common misdiagnosis is a bad health check. A health probe may accurately report that the new service is responsive while saying nothing about preserved sessions. Add a session recovery check rather than treating a green probe as proof of preservation. Another is a slow job. A job that remains active can be healthy, and an apparently idle service can have accepted work that has not yet reached a worker. Reconcile the inventory before changing a timeout. A third is a client network failure. Reconnection may restore access, but it cannot reconstruct state that was never persisted or safely handed off.

## The fix pattern

Place a drain gate at the same authority that accepts work. Closing the gate and recording accepted work must be coordinated so that every request falls on one side of the boundary. The gate should return an explicit retryable result for work it declines. A queue-based design may accept new work during a drain only when it is durable and clearly assigned to the replacement, with no ambiguity about which process owns it.

```mermaid
flowchart TD
  A["Close admission"] --> B["Read live inventory"]
  B --> C{"Active work remains"}
  C -->|"No"| D["Replace service"]
  C -->|"Yes"| E["Wait or prepare handoff"]
  E --> F{"Deadline reached"}
  F -->|"No"| B
  F -->|"Yes"| G{"Recovery proven"}
  G -->|"No"| H["Abort release and reopen"]
  G -->|"Yes"| D
  D --> I["Verify version and sessions"]
  I --> J["Reopen admission"]
```

The following is pseudocode for a conservative policy. The `close_and_snapshot` operation must synchronize with admission. The recovery proof is specific to the job type and must be checked at the storage or execution authority. It is not a Boolean guessed from process liveness.

```pseudo
gate.close_and_snapshot()
while before_deadline():
    work = inventory.read_authoritative()
    if work.is_empty():
        replace_service()
        verify_version_and_sessions()
        gate.open()
        return
    wait_for_state_change()
work = inventory.read_authoritative()
if recovery_proven_for_every_item(work):
    handoff_and_replace(work)
    verify_version_and_sessions()
    gate.open()
else:
    record_blocked_release(work)
    gate.open_on_old_service()
```

An implementation must define what happens if replacement or verification fails after the old service has stopped. Admission stays closed until an operator or an automated recovery procedure establishes a serving authority and reconciles the work. Reopening the old gate in the final branch is appropriate only while the old service remains the valid owner. A replacement that starts but cannot prove its version or recover sessions is not a completed transition.

| State at deadline | Available evidence | Release decision |
| --- | --- | --- |
| No accepted work remains | Consistent inventory after gate closure | Proceed with replacement |
| Work remains and is recoverable | Durable checkpoint and explicit handoff | Transfer ownership, then verify |
| Work remains with unknown effect | No authoritative outcome | Hold release or preserve the uncertainty |
| Inventory cannot be read | No reliable work count | Abort or remain drained |
| Replacement fails verification | Version or session check fails | Keep admission closed and recover |

For a session-preservation exercise, start a synthetic session, submit a job whose progress can be inspected, and begin a release while it is active. Confirm that the gate blocks a new request at the boundary. Finish the first job or hand it off through the intended mechanism. After replacement, reconnect to the same session identity and inspect the job record. Verify the running version independently. Repeat with a client disconnect and with a failure at each handoff boundary. The exercise needs an isolated destination so that retries can be counted without affecting real users.

A clean shutdown signal is an instruction to the process, not a receipt for every accepted job. The process should stop acquiring additional work, record checkpoints when supported, and report unresolved operations. The controller then compares that report with the durable inventory. If a worker fails before reporting, the controller still needs enough durable information to classify the work. For jobs without safe checkpointing, the conservative outcome may be a delayed release until the job finishes.

Make restart control observable without storing request bodies. Useful fields include the release identity, gate state, opaque job identity, job state, owner generation, and recovery category. Record each transition before depending on it. Protect against stale controllers by assigning the drain an ownership generation and requiring that generation to change the gate. This prevents a delayed controller from reopening admission during a later release.

## Prevention checklist

- [ ] Coordinate admission closure with durable acceptance of work.
- [ ] Return a clear retryable result for requests rejected by the gate.
- [ ] Inventory sessions, queued work, and active jobs separately.
- [ ] Verify that disconnected jobs remain visible in the inventory.
- [ ] Define a deadline policy for every class of live work.
- [ ] Prove checkpoint or handoff recovery before stopping a live owner.
- [ ] Reconcile uncertain external effects before retrying a job.
- [ ] Verify the runtime version after replacement.
- [ ] Run a session preservation exercise across the release boundary.
- [ ] Keep admission closed when replacement verification fails.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Live sessions and jobs require accounting at release | Observed | A process start alone leaves preservation unproven. |
| Gate, inventory, and deadline policy | Generalized | The admission authority must enforce the boundary. |
| Reference defaults, not benchmarks | Reference default | No numeric drain setting is asserted here. |
| Fewer lost jobs after adoption | Not measured | Requires a comparable interruption and recovery study. |

The procedure assumes the inventory is durable and complete for accepted work, the release controller can close admission, and every job type has a documented recovery decision. These assumptions must be tested in the actual deployment. A queue acknowledgement, a successful start, and a resumed session each support different claims. None alone proves that an external effect was applied exactly once.

A preservation test can establish that a particular synthetic session and job survive a particular transition. It cannot establish safety for every job type or every failure timing. Repeat the test with a missing inventory, a delayed worker, a lost handoff acknowledgement, and a replacement that fails to start. Record whether the controller waits, aborts, or preserves an unknown state. The correct result may be a held release when the available evidence cannot establish recovery.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
- [Chapter 9 — The observation to click race](09-observation-to-click-race.md)
