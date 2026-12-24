---
title: "The multi-agent wake loop"
chapter: 18
part: "V"
symptom: "Workers keep waking each other"
tags: ["orchestration", "retries"]
status: "generalized-from-production"
---

A delivery receipt can prove that a message reached a worker. It cannot by itself prove that the worker owns the task, completed it or needs another wake. Treating those answers as interchangeable can duplicate a job or keep a group of agents waking one another.

This chapter follows an event from delivery through claim, work and completion. It shows how to inspect the latest evidence before retrying, bound the retry loop and leave unresolved work visible for an operator.

## The symptom

**Observed.** Agent coordination had to distinguish a sleeping worker that needed attention from work already claimed or successfully handled. Repeated wake attempts and reciprocal messages could create extra activity without advancing the original task. The investigation needed the latest state for each event, rather than a count of messages alone.

A generalized sequence starts with an event assigned to a worker. The coordinator sends a wake and waits for a receipt. The receipt is delayed, so the coordinator sends another wake. The worker starts work for both deliveries or interprets the second delivery as a new task. Meanwhile a second agent sees the first agent's message and sends its own wake. The agents exchange acknowledgments that each side interprets as fresh work.

The visible signals can be misleading. A queue may show successful delivery while the task has no active owner. A worker can hold a valid claim while its last status message looks old. A successful completion may exist after an earlier failure in the event history. Looking at the first matching receipt or the most recent network acknowledgment alone can lead to a bad retry decision.

A different failure has the same quiet surface. A worker may have received a wake and then stopped before claiming the event. Suppressing every later wake forever leaves the task abandoned. The coordinator needs enough durable evidence to tell a live owner, an unclaimed delivery, a completed event and an unresolved outcome apart.

## What was happening

Imagine a front desk with a doorbell and a work ledger. Ringing the bell tells a person to check the desk. Writing a name beside a job grants responsibility for it. If every bell ring is treated as a new job, ringing again creates duplicate work. If each person rings another bell to acknowledge hearing one, the room stays noisy while the ledger remains unchanged.

Delivery, ownership and completion are separate state transitions. A delivery record describes a message attempt. A claim associates a worker with an event for a bounded interval. A completion receipt records the result for that event and attempt. None should be inferred solely from the existence of another. Their identities and ordering must allow the coordinator to reconstruct the current state after a restart or delayed message.

An append-only history can contain several statuses for the same event. The state used for a decision must account for the newest authoritative transition, including lease expiry and terminal outcomes. Arrival order is not always event order. A late acknowledgment for an older attempt should not replace a newer completion. Use a monotonic generation or another authoritative ordering mechanism, and reject updates from an attempt that has lost authority.

A timeout is a reason to investigate. It does not prove that the worker stopped. The worker may be slow, disconnected or still performing an external effect. Expiring its claim allows another worker to make progress, but an old worker may continue running. A generation check at the protected destination or a reconciliation step is needed where concurrent effects matter. A coordinator that simply sends another wake after each timeout can amplify uncertainty.

## How to tell it is this

1. Select one event and identify its stable event ID, origin and intended result. Group its deliveries, attempts, claims, renewals and receipts by that ID. Avoid grouping unrelated events merely because they target the same worker.
2. Order transitions using their authoritative generation or sequence. Mark when each record was created and when it arrived. Identify late updates from earlier attempts.
3. Check the latest successful completion receipt. Confirm that it applies to the same event and intended result. A successful message delivery is a different receipt from successful task completion.
4. Inspect the current claim and its expiry. Confirm whether the claimant has renewed it and whether the protected resource recognizes its generation. An expired claim indicates that ownership needs resolution, not that an external action definitely failed.
5. Trace the origin of each wake. Look for a cycle in which an acknowledgment or status message itself becomes a new actionable event. Compare event IDs and parent IDs across the chain.
6. Inspect retries against the configured grace period and attempt limit. For a sanitized local log, this example displays selected event records. Fields and file format must match the system under investigation.

```bash
jq 'select(.event_id == "event-a") | {event_id, attempt, kind, generation}' events.ndjson
```

7. Reconstruct the latest state from the full history and compare it with the scheduler's cached decision. Then simulate a delayed completion, an expired claim and a duplicate delivery in a disposable fixture.

**Common misdiagnoses.** A slow worker can look stuck while it is legitimately renewing a claim. Inspect the lease and the work itself before launching another attempt. Duplicate log delivery can make a single execution look like several executions. Compare attempt identities and destination records. A completed event can appear unfinished when a dashboard displays an older failure. Rebuild state from ordered authoritative transitions before intervening.

## The fix pattern

**Reference default.** One reference implementation uses a 15-second grace period and a maximum of 40 wake attempts. It calculates the latest state for each event and checks claims before retrying. These are defaults in that implementation, not benchmarks or universal timing choices.

**Generalized.** Give each logical event a stable identity. Store message delivery attempts separately from the task's claim and completion records. A retry carries the original event identity and a distinct attempt identity. Workers use the event identity to recognize repeated delivery. The coordinator reads the latest successful receipt and current claim before deciding to wake again.

| State or signal | Meaning | Next decision |
| --- | --- | --- |
| Delivery acknowledged | The message reached a delivery boundary | Check claim and completion |
| Claim active | A worker currently owns the attempt | Wait or inspect renewal |
| Success receipt current | The event reached its defined result | Mark complete and stop waking |
| Claim expired | Ownership may be reassigned | Reconcile effects before retry |
| Attempts exhausted | Automatic retries reached their limit | Stop and expose unresolved work |
| Status event received | An observation arrived | Update evidence without creating new work |

Define the success receipt narrowly enough to settle the task. It should identify the event, authorized attempt, result category and any reference needed to reconcile the actual effect. If a destination is authoritative for the outcome, a worker's assertion alone may be insufficient. An ambiguous receipt should move the event to reconciliation rather than automatically causing another execution.

```mermaid
flowchart TD
  A["Event ready"] --> B["Read latest receipt"]
  B --> C{"Success recorded"}
  C -->|Yes| D["Stop and mark complete"]
  C -->|No| E["Check current claim"]
  E --> F{"Claim active"}
  F -->|Yes| G["Wait for update"]
  F -->|No| H{"Retry permitted"}
  H -->|No| I["Hold for review"]
  H -->|Yes| J["Reconcile uncertain effects"]
  J --> K["Send wake with event identity"]
  K --> G
  G --> B
```

The decision to wake needs a consistent view of the event. Two schedulers can both see an unclaimed event and send wakes at the same time. Use a conditional state update or transactional claim to reserve the next wake attempt. A worker then claims the event atomically before performing work. The reservation and the worker claim have different purposes and expiry rules. If sending fails after the reservation, recovery must be able to inspect and resolve the reserved attempt.

```pseudo
state = load_latest_authoritative_state(event_id)
if state.has_current_success:
    return complete
if state.has_live_claim:
    return wait
if state.has_uncertain_effect:
    return reconcile
if state.attempts >= retry_limit:
    return hold
if not state.grace_elapsed:
    return wait
attempt = reserve_wake_if_version_matches(event_id, state.version)
if attempt.was_reserved:
    send_wake(event_id, attempt.id)
return inspect_later
```

The reservation operation must compare the version read by the scheduler with the current version. If another scheduler changes the state first, reload and decide again. The worker claims with a similar conditional operation. Repeated delivery of the same wake should return the existing attempt state instead of launching another execution. Do not make an acknowledgment itself a new task unless the receiving contract explicitly defines it as one.

Claims need expiry for recovery and renewal for legitimate long work. Use a time source and lease rules shared by the authority making the decision. A worker that cannot renew should stop initiating new effects and report the lost claim. If it can still reach a destination after expiry, the destination must reject stale generations for strong exclusivity. Where that is unavailable, hold uncertain effects for reconciliation before allowing another attempt.

Use a terminal state for completion, cancellation and an exhausted retry budget. A failed attempt can lead to another attempt when policy permits, but a terminal event should ignore a late wake for the same generation. New work should get a new event identity or a deliberate new generation. Record why a terminal event was reopened. This preserves an audit trail and prevents old messages from silently reviving it.

Choose grace and retry limits based on local evidence. A grace period shorter than normal acknowledgment latency creates unnecessary wakes. An indefinitely long period leaves abandoned work waiting. Measure the distribution of delivery and claim latency, then test the chosen policy with delayed records. Track attempts per event, time to claim, time to completion and unresolved outcomes. These metrics describe different boundaries and should retain their event identities in a privacy-safe form.

Build a finite test scenario with two workers and a coordinator. Deliver one event twice, delay a claim acknowledgment and then allow one worker to complete. Verify a single active claim and one terminal result. Repeat with a worker losing its claim after starting an effect. Confirm that a replacement does not execute an uncertain effect until the authoritative destination has been checked. Finally inject reciprocal status messages and verify that they cannot create an unbounded chain of work.

An exhausted event deserves a visible handoff. Retain its latest claim, attempt history, receipt status and reason for stopping. An operator can then decide whether to reconcile, deliberately retry or close the event. Clearing the retry counter without inspecting this history can restart the same loop and erase the evidence needed to understand it.

## Prevention checklist

- [ ] Assign each logical event a stable identity across deliveries.
- [ ] Record delivery, claim and completion as distinct transitions.
- [ ] Rebuild the latest state using authoritative ordering.
- [ ] Check the latest successful receipt before each retry.
- [ ] Check active claims and their expiry before sending a wake.
- [ ] Race two schedulers and verify only one reserves an attempt.
- [ ] Deliver the same wake twice and verify one authorized claim.
- [ ] Delay an old receipt until after completion and inspect the state.
- [ ] Inject reciprocal status messages and verify a finite sequence.
- [ ] Exhaust the retry limit and inspect the unresolved handoff.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Repeated wakes require current claim and receipt checks | Observed | Coordination must distinguish duplication from abandoned work |
| Grace period of 15 seconds and limit of 40 attempts | Reference default | Values in one implementation, not benchmarks |
| Conditional reservation and generation fencing | Generalized | Requires a shared authority and destination support |
| Reduction in duplicate effects or completion time | Not measured | Requires a controlled local comparison |

These are reference defaults, not benchmarks. The proposed design assumes durable event identities and an authority that can make conditional state transitions. A claim cannot by itself stop an old worker from acting on a destination that ignores generations. A completion receipt settles only the result it actually verifies.

Test during a coordinator restart as well as in steady operation. Preserve the event history, restart the coordinator and compare the reconstructed state with the worker and destination. Include a delayed success arriving after the final retry. Record whether the event closes, stays unresolved or needs human reconciliation. The chapter does not measure production latency, wake volume or incident reduction.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 17 — Instruction drift](17-instruction-drift.md)
- [Chapter 20 — Remote job queue cancellation and expiry](20-remote-job-queue-cancel-expiry.md)
