---
title: "Unknown outcome after reboot"
chapter: 1
part: "I"
symptom: "A job survives a reboot without a receipt"
tags: ["crash-recovery", "idempotency"]
status: "generalized-from-production"
---

A worker asks a service to publish a document. The machine reboots. The queue still holds the request, and the document may already be visible. Would you let a replacement worker publish it?

This chapter builds a recovery decision from evidence that survives the worker. You will learn where to record intent, how to distinguish a return from a verified effect, and when to leave a request open. Publishing is a synthetic example throughout.

## The symptom

**Observed.** After a reboot, work that had started under the previous boot appeared again during recovery. The supervisor could establish that the new process was alive. It could also see an unfinished item. It could not establish from those facts whether the earlier execution had changed anything outside the machine.

The order matters. A worker had accepted work. Communication ended before a conclusive result was available to the caller. The host came back, the supervisor inspected the saved work, and a decision about replay became necessary. By this point a perfectly healthy replacement process could perform the same action again. Its health check answered the easiest question in the incident.

In journal terminology, look for an old boot generation attached to a pending operation. Another possible signature is a return recorded with no subsequent verification. Those signatures describe what a recovery reader can see. They do not establish how far a request traveled. The observed problem was uncertainty at recovery time. Counting duplicate publications would require separate evidence from the destination.

## What was happening

Think of a parcel dropped through a mail slot just before the sender loses the collection receipt. Looking in the sender's empty bag cannot establish who took delivery. The useful record lives on the receiving side.

An external write crosses independent durability boundaries. The sender can commit an intent locally, transmit a request, receive a reply and commit a result locally. Meanwhile the destination decides when to accept the request and when to expose its effects. A host can lose power between any adjacent steps. The destination can continue processing while the sender is offline. Even a clean local database recovery only reconstructs what reached that database.

Consider two histories with identical local evidence. In the first, the machine stops after the intent commits but before transmission. In the second, the receiver commits the publication and the machine stops before recording the acknowledgment. Both leave a pending row. Replaying helps the first history and can create a second publication in the other. No amount of local inspection of that row can distinguish them. The missing bit of information belongs to a different system.

A boot identifier narrows the investigation. It establishes that a particular execution began under a previous machine lifetime. A process restart within a boot has different semantics, and an old network request can outlive either kind of restart. Using a process identifier alone also invites confusion when the operating system reuses it. Keep a machine identity with the boot generation when several execution hosts share storage.

There is another ambiguity after a normal return. A service might acknowledge admission to a queue. A later worker can reject the submitted document during validation. A successful transport response and a visible publication describe different events. A verifier needs a precise contract for the effect the caller requested.

## How to tell it is this

1. Pause automatic replay for the affected operation. Keep diagnostic reads available. Identify which worker actually performed the write and which host merely forwarded it.
2. Read the boot generation saved at dispatch and compare it with the execution host's current generation. For a Linux host, the following read gives the current kernel boot identifier. Compare locally and retain only the equality result in shared diagnostics.

```bash
cat /proc/sys/kernel/random/boot_id
```

3. Inspect the durable journal in commit order. Locate the intent, dispatch record if available, return and verification receipt. Check that they agree on the logical operation and the destination. A reply attached to another attempt deserves its own investigation.
4. Query the authoritative destination through a read-only interface. For the example, inspect the publication history for the intended collection, operation reference and content digest. A current title match alone can describe a previous edition. Check whether the history includes queued changes.
5. Determine the strength of a negative lookup. A replica may lag. A caller may lack access to archived results. A lookup by display name can omit renamed objects. Record which of these possibilities the read eliminates before treating absence as evidence.
6. Inspect outstanding work at the receiver and competing claims at the sender. Ask whether a delayed request can still commit after the lookup. Preserve the hold if the answer is unknown.

**Common misdiagnoses.** A watchdog timeout often gets classified as an execution failure. It measures how long the watchdog waited. Compare its decision with the destination history. A new boot sometimes gets treated as a clean slate. Inspect durable queue entries and remote work independent of local processes. Finally, a matching object can tempt an operator to mark success. Check who created it and whether its revision satisfies the intended change. A preexisting object can pass a weak existence test.

## The fix pattern

**Generalized.** Define the unit of recovery before choosing storage. A logical operation represents a particular authorized change to a particular target. Each dispatch attempt belongs to that operation. Keep the logical identity stable when retrying a lost reply. An intentional repeat needs a fresh identity even when the content happens to match.

Compute a digest over canonical arguments including the target scope and the expected prior revision. Decide explicitly which defaults affect the result. If omitted visibility means public today and restricted tomorrow, resolve it before computing the digest. Otherwise an identical request can acquire new meaning during recovery. Keep raw arguments out of diagnostic output.

One reference implementation accepts an optional key of **16 to 100 characters** and journals an allowlist of **seven effect kinds** (Reference default). Length validates shape only. Choose keys with adequate uniqueness for the scope, validate reuse against the stored digest and assign a durable internal identity even when the caller supplies no key. Reject mismatched reuse before dispatch. For an unsupported high-impact effect, require a review path with a defined verifier.

| State | Durable evidence | Permitted next step |
| --- | --- | --- |
| pending | Intent exists and the effect remains unresolved | Read destination history |
| returned_unverified | A reply was saved | Check the promised postcondition |
| verified | A matching result was independently confirmed | Return the existing receipt |
| conflict | Evidence disagrees with intent | Hold for review |

The first three names describe the reference sequence. The conflict branch is a proposed recovery policy. Preserve the original observation when adding a decision. An investigator may later learn that an apparent mismatch came from reading the wrong scope.

```mermaid
flowchart TD
  A["Commit pending intent"] --> B["Call destination"]
  B --> C["Record returned unverified"]
  B --> D["Recover after interruption"]
  C --> E["Read authoritative history"]
  D --> E
  E --> F["Matching effect verified"]
  E --> G["Hold unresolved work"]
  E --> H["Prove safe to retry"]
  H --> A
```

Use a transaction to claim the logical operation and persist intent before the first external call. Wait for the durability guarantee required by the failure model. A buffered write to a process stream can vanish with the process. If the store cannot confirm the intent commit, stop before dispatch and resolve the local uncertainty first. Have the transaction return whether the caller acquired a fresh right to dispatch. Finding an existing pending row grants inspection rights only.

```pseudo
record = journal.claim_or_read(operation, digest, boot)
if record.digest differs from digest:
    return conflict
if record.state is verified:
    return record.receipt
if record.fresh_claim:
    reply = destination.apply(operation, change)
    journal.append_return(record.attempt, safe_summary(reply))
return reconcile(operation)
```

An exception during the external call leaves the durable intent available to recovery. Schedule reconciliation independently of the call stack. Scan unresolved operations after startup and on ordinary worker failure. A return arriving after recovery must append to its original attempt without moving a verified operation backward. Guard updates with an expected revision so concurrent readers cannot erase each other's findings.

The reconciliation decision depends on the receiver. Prefer a lookup that returns the original operation reference and the resulting object version. For a create operation, a unique destination key can enforce uniqueness. For a revision change, a conditional write against the previous revision can prevent applying the same transition again. Check what happens when the receiver forgets old keys. A replay after retention expires may be processed as new.

```pseudo
proof = destination.lookup(operation)
if proof.matches_target_and_change:
    return journal.verify_if_current(operation, proof.reference)
if proof.conflicts or proof.incomplete:
    return hold
if proof.definitively_absent and receiver_prevents_late_duplicate:
    return request_new_claim_under_current_policy
return hold
```

A new claim repeats authorization checks and binds the same logical key to a new attempt. If the destination cannot fence delayed work, allow a human to inspect the ambiguous case. Give that reviewer a compact description of the intended change, the last durable state, the scope of the lookup and the missing proof. A button labeled retry without that context simply transfers the original ambiguity to another person.

Consider a publication subsequently withdrawn by an editor. The current listing is empty, yet history shows a matching initial publication and a later removal. A verifier for the action “publish this edition” can close the historical operation and preserve the later edit. A controller responsible for maintaining visibility has a separate policy decision to make. Write the postcondition down before recovery so the verifier knows which question to answer.

## Prevention checklist

- [ ] Interrupt the worker immediately after the intent commits and inspect the row after restart.
- [ ] Reject a reused logical key with a different target or content digest.
- [ ] Record the execution host generation before handing the request to the transport.
- [ ] Confirm that a queued response produces returned_unverified.
- [ ] Simulate a lost reply after the destination has applied the change.
- [ ] Force a stale replica read and check that recovery holds the operation.
- [ ] Race recovery readers and verify that only the current claim permits dispatch.
- [ ] Deliver a late reply and confirm the verified state stays terminal.
- [ ] Check receiver retention against the longest supported recovery interval.
- [ ] Inspect the review record for sensitive arguments and remove them.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Recovery encountered an unresolved external outcome | Observed | Local liveness could not settle it |
| Optional key length and effect allowlist | Reference default | 16–100 characters and seven kinds |
| Conditional claims and destination reconciliation | Generalized | Require durable state and a reliable verifier |
| Duplicate rate after recovery | Not measured | No comparative incident count |

These are reference defaults, not benchmarks. The design assumes that a durable store survives the interruption and that the destination exposes an operation history or an equivalent way to establish identity. A service offering only an uncorrelated success screen can leave the result permanently uncertain. In that case retention of the hold is a valid outcome.

For a local exercise, use a disposable destination that records every invocation separately from applied changes. Stop the sender before transmission, after application and after saving the return. Restart with a different boot generation. Count invocations and effects independently and inspect the evidence used for each decision. Repeat with an unavailable destination. The critical assertion in that run is that recovery preserves the unresolved record without issuing a speculative write. A simulated interruption cannot establish durability under a physical power loss.

## Related chapters

- [Chapter 2 — Browser tab ownership before cleanup](02-browser-tab-ownership-before-cleanup.md)
- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
