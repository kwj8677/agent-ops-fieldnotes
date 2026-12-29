---
title: "Reconcile a missing restart receipt before resuming"
chapter: 22
part: "V"
symptom: "A session loses its stop receipt during a planned restart"
tags: ["restart", "checkpoint", "admission"]
status: "synthetic-case"
---

A worker building a catalog index checkpoints after page four. A planned restart interrupts it before its stop receipt reaches storage. The replacement supervisor finds the checkpoint and a record from recovery. The decision is whether the old session is eligible for one continuation attempt.

The example uses a synthetic catalog and a read-only evaluator. It starts after admission has closed and the old execution has stopped or entered reconciliation. [Chapter 10](10-restart-drain-with-live-jobs.md) covers the drain that precedes this decision.

## The symptom

The catalog work still appears in the durable inventory. The stop receipt is absent. The same job label shows up in the supervisor's list of unfinished work, so an operator could be tempted to submit the original request again. A fresh request would start at page one, consume a separate budget and possibly race with the original session's pending output. Even when both executions produce the same index, their intermediate updates could interleave or appear twice.

In the synthetic case, the recovery reader can establish that the owner of the page-four checkpoint stopped under the recorded restart intent. That reader writes a settled observation tied to the original session. Work already published has been reconciled with its destination. The decision still needs to check who owns the checkpoint, which intent explains the stop, remaining budget and whether a continuation has already been granted.

Now change one fact. The page-four checkpoint is still present, but the recovery observation belongs to an older owner generation. The normal stop receipt is still absent. A reader looking only for a checkpoint would reach the same decision as before. A reader comparing ownership should hold this case even if the old observation came from an authoritative store.

## What was happening

A checkpoint and a stop receipt answer different questions. A checkpoint identifies a position the worker saved. The receipt describes how a particular execution ended. A durable recovery observation can supply evidence about the stop when the normal receipt did not arrive. To use it, the supervisor needs a contract for who makes the observation, what settled means and how the observation refers to the same piece of work.

An intent written before a restart provides a correlation point. In the example it includes an identifier, the reason and the exact scope of the planned interruption. The scope includes the job, session, owner generation, checkpoint and reconciliation revision. The revision identifies the current decision snapshot, including the version of the ownership record. Identical names or checkpoint labels can occur across independent attempts. Reusing a label must never be sufficient evidence for attaching the observation.

The evaluator expects the caller to assemble a consistent snapshot from the appropriate stores. A scheduler row and an archive read taken at different times can give contradictory accounts of the same interruption. For example, the archive can still show a previous owner while the scheduler has already recorded a transfer. The caller should preserve both observations, identify the competing revisions and hold the decision while it investigates. A missing expected field also prevents a decision to continue. In this fixture, an explicit null means the relevant record was checked and is absent.

Stopping local execution and settling its external effects also require separate evidence. The catalog worker may have delivered an index shard to a remote service before the stop. [Chapter 1](01-unknown-outcome-after-reboot.md) describes the destination checks needed to resolve that ambiguity. The example accepts a reconciliation verdict from the caller. The caller must establish which work can safely follow the checkpoint, including what happened to earlier operations and whether any delayed write could still land.

## How to tell it is this

1. Start from the original admission record. Locate the exact job, session and owner generation. Check that the checkpoint belongs to that scope and is suitable for continuation under the current reader. A checkpoint from another session can be valid data and still be unusable here.
2. Read the planned restart intent and its applicable revision. Compare the cancellation record before using the intent. A user cancellation or an unknown cancellation state holds continuation even when there is a matching maintenance window.
3. Look up the normal stop receipt and recovery observation in their respective authoritative sources. If the receipt is absent, require a settled and durable recovery observation. Compare both when they exist. A matching record alongside an inconsistent one is evidence to investigate.
4. Resolve the status of external work through the destination. Confirm the expected checkpoint boundary, inspect pending operations and account for output committed before the stop. If an older request can still write, hold the session while that ambiguity remains.
5. Read the remaining work budget and the durable continuation attempt record. Evaluate the fixture before doing any write. In a staging design review, ask two readers to evaluate the same snapshot and check whether the proposed admission store would allow only one to claim it.
6. Check the completion record separately. If the original execution has a matching terminal completion, preserve it and evaluate the acceptance criteria independently. The completion must agree with the other observations before it is treated as the recorded outcome.

A healthy replacement worker proves that the reader can run. A timestamp close to a maintenance window tells you when a record was written. Neither answers whether the particular planned interruption ended the exact execution being considered. Begin with the identifiers and durable records, then use timestamps to investigate their order.

## The fix pattern

**Generalized.** Evaluate the evidence before consuming a continuation attempt. The fixture uses a bounded work budget expressed as two safe integers, a limit and the amount already used. The synthetic units are pages. Only a positive difference leaves work eligible. The same decision also requires an unused, unclaimed single attempt. A positive work budget can coexist with an exhausted continuation limit.

| Evidence | What has to agree |
| --- | --- |
| Current scope and restart intent | Job, session, owner generation, checkpoint and revision |
| Stop receipt or recovered pause | Same scope, intent identifier, planned restart cause and settled pause |
| Reconciliation | Authoritative, durable observation and effects accounted for in the checkpoint plan |
| Continuation eligibility | No cancellation, positive remaining work budget and unused attempt |
| Recorded completion | Matching terminal record with independent acceptance still outstanding |

```mermaid
flowchart TD
  A["Read one reconciliation snapshot"] --> B{"Completion checked and absent?"}
  B -->|No| I{"Matching terminal completion alone?"}
  I -->|Yes| C["Preserve completion and check acceptance"]
  I -->|No| H["Hold and retain evidence"]
  B -->|Yes| D{"Matching restart intent and settled pause?"}
  D -->|No| H
  D -->|Yes| E{"Effects settled and limits allow a claim?"}
  E -->|No| H
  E -->|Yes| F["Eligible to claim"]
  F --> G["Caller rechecks revision and claims atomically"]
```

The diagram assumes the cancellation and identity checks occur before either output. Run the printed decision examples from the [project README](../README.md#run-the-restart-decision-demo), then exercise the failure cases directly.

```bash
node --test fixtures/restart-reconciliation.test.mjs
```

The positive example has twelve pages of budget and four used. A durable recovery observation identifies the exact paused execution under the restart intent. The evaluator returns `ELIGIBLE_TO_CLAIM` with eight pages remaining. Change the observation's session while leaving everything else in place and it returns `HOLD`. Reusing the job name cannot satisfy the session check. The test suite also changes the revision independently of the owner generation, covering a stale observation within the same ownership scope.

The caller owns admission. Before acting on a recommendation, reread the decision facts in a transaction or under an equivalent compare-and-set contract. Require the current revision, unchanged ownership, the same intent and checkpoint, a clear cancellation record and an unused attempt. Bind the claim to that exact interrupted execution. Persist the claim and consume its attempt as one operation. If the caller cannot fence an old owner or check that the snapshot still holds, the safe disposition is a hold. The fixture performs no claim.

Two readers can both receive a positive recommendation. The claim is where one wins. A caller that loses the claim should read the durable result. If it finds a claim without a clear outcome after a crash, keep the attempt consumed while investigating. Releasing it automatically would create another opportunity to start a continuation under ambiguous conditions. Choose a manual disposition for states the contract cannot settle. Record enough information to explain which observation was missing or contradictory while keeping raw work payloads out of routine diagnostics.

Remaining budget has its own boundary. The fixture reports the remaining units seen by its reader. A real caller would have to enforce the current remaining amount during admission and execution. A budget carried over from a different session is invalid even if the numbers are plausible. Preserve accounting across the interruption so recovered work cannot reset a limit merely by changing controllers. Apply the actual expiry policy through the authoritative admission layer if the budget also depends on elapsed time.

If the original job recorded terminal completion, examine the resulting catalog revision and run the independent acceptance checks the job requires. A finish record may establish that the worker reached its terminal step. It leaves open whether the output meets the expected criteria. [Chapter 20](20-remote-job-queue-cancel-expiry.md) describes a related separation between cancellation and the publication of late results. Keep those distinctions when reporting the outcome to an operator.

## Prevention checklist

- [ ] Store the planned restart intent with the exact scope and reason before relying on it.
- [ ] Link checkpoints to the original session and owner generation.
- [ ] Define which reader can durably establish a recovered pause.
- [ ] Compare observations when both the normal receipt and recovery record exist.
- [ ] Hold when cancellation, ownership or a required record is uncertain.
- [ ] Resolve pending effects through their authoritative destination.
- [ ] Carry forward a finite work budget and a separate continuation attempt limit.
- [ ] Claim the attempt durably and atomically against the current snapshot.
- [ ] Preserve terminal completion and check acceptance separately.
- [ ] Exercise stale readings and competing claims before enabling runtime behavior.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| A matching recovery observation can make a missing-receipt case eligible | Generalized | Pure fixture decision over supplied facts |
| A stale observation, unknown effect or consumed attempt holds continuation | Generalized | Negative fixtures change these inputs independently |
| A matching recorded completion leaves acceptance unverified | Generalized | Fixture returns an explicit unverified acceptance state |
| Recovery under a real restart or concurrent claims | Not measured | The evaluator exercises no worker, datastore or runtime |
| Duplicate-effect rate and successful continuations | Not measured | No operational outcomes were collected |

The inputs are decoded synthetic records. The function can compare the evidence fields it receives. It relies on the caller for trustworthy provenance, consistent reads and a real contract for the meaning of settled. A document store that answers a lookup with an empty result may be lagging or reading the wrong scope. Classify that result as unknown until an authoritative reader can settle it.

This example issues a recommendation only. Any implementation needs to test the claim transaction, cancellation races and external-effect reconciliation in its own environment. Exercise ambiguous claim results and failed acceptance checks in addition to the missing-receipt case. The fixture offers no exactly-once guarantee. A runtime's storage and effect contracts determine which outcomes can be established after an interruption.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 10 — Restart drain with live jobs](10-restart-drain-with-live-jobs.md)
- [Chapter 20 — Remote job queue cancellation and expiry](20-remote-job-queue-cancel-expiry.md)
