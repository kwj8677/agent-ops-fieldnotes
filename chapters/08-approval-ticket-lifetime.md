---
title: "How long does an approval ticket live?"
chapter: 8
part: "III"
symptom: "A delayed decision arrives after the worker has moved to a different request"
tags: ["approval", "expiry", "concurrency"]
status: "generalized-from-production"
---

A worker prepares a revision for publication and asks for approval. Its wait ends. An editor replaces the draft. The original button is still visible. What can a click on that button authorize?

Publishing is a synthetic example. We will follow a decision from the preview through the queue to the point where a worker can use it. The important question during recovery is which record still has authority when the original caller has gone away.

## The symptom

**Observed.** The call waiting for a human decision could return while the approval request was still open. Work progressed independently of that wait. By the time a response became available, the active work visible to the caller could have changed. A positive answer and a current job appeared together, with no evidence in the answer alone that they belonged together.

In a generalized trace, the service issues a ticket and records `pending`. A waiting call returns `unanswered`. A scheduler prepares another revision under the same job label. The earlier response arrives. An operator looking only at the latest message sees approval. An operator looking at the original preview sees the earlier revision. The discrepancy is visible before anyone publishes anything.

There is another way this shows up during support. Someone reports that approval expired while they were reading the preview. The caller did stop waiting. The ticket service may still accept a decision. If the interface has thrown away the ticket reference, support cannot tell whether to resume the wait, request fresh consent or investigate an action already in progress.

## What was happening

Think of a collection slip for a repaired item. The clerk can finish a shift while the slip remains valid. Someone returning with the slip can collect the item described on it. The next repair on the counter has no bearing on that transaction.

A synchronous interface invites a misleading implementation. The worker holds a variable called `current_change`, waits for a signal and reads that variable again on return. While it waits, another handler can replace the value. Even if the same worker runs both handlers, yielding to the event loop gives the second handler an opportunity to run. A signal carrying only a decision leaves the receiver to supply the missing target from mutable state.

Persisting the decision under a job identifier helps until the job is edited in place. A stable job identifier answers which workflow owns a request. A revision identifies what the reviewer saw. A decision also needs the operation, the destination and any arguments that affect scope. Publishing a draft to a different audience can leave the document bytes identical. A digest of the document alone would pass that comparison.

Time adds a separate ambiguity. A caller sets a limit on how long it can hold a connection. The issuing service sets a limit on how long the proposed change can be authorized. A response can arrive after the former and before the latter. A disconnected client can also miss a decision that was saved on time. Inferring ticket state from either connection outcome gives the wrong answer for at least one of those cases.

Finally, several workers can see the same saved decision. If each reads `approved`, sends the change and then marks the ticket used, both may send it. Even a perfectly correlated answer can cause duplicate effects. The decision service needs a way to award the right to dispatch once and retain evidence of who won.

## How to tell it is this

Use a disposable workflow with a destination that counts attempts. Keep the preview and execution plan available inside the test. Export only safe labels and comparison results. The following query assumes a synthetic audit view ordered by the service that commits transitions.

1. Locate the issuance record for the button that was actually displayed. Check the issue time, expiry and immutable revision reference. Follow that ticket across reconnects.
2. Find the end of the wait. Establish whether the service returned a pending result, the transport failed or a final decision was read. A transport failure calls for a fresh status read.
3. Read the authoritative decision history. Compare the time the service accepted the answer with its recorded expiry. Use the service clock even if the reviewer device shows a different time.
4. Resolve the proposed operation again at dispatch. Compare the destination, revision and scope against the saved preview. Track changes to defaults that could alter the effective arguments.
5. Locate the winning consumption record and the associated execution intent. Compare those with attempts at the destination. Count duplicate deliveries of a decision separately from duplicate sends.

```pseudo
SELECT transition_order, event_kind, ticket_state, same_revision,
       same_destination, before_expiry, dispatch_claimed
FROM synthetic_decision_history
WHERE ticket_ref = :displayed_ticket
ORDER BY transition_order
```

A missing transition is only meaningful if this view covers the relevant service and retention period. If the history ends at a wait timeout, read the ticket directly. If even that lookup fails, expose an unknown status and hold execution. Creating another live request for the same change can leave competing buttons in circulation.

**Common misdiagnoses.** A slow reviewer can explain the delay. Replay an immediate answer after changing the draft while the wait is still connected. If the new draft can use it, the binding fails independently of response time.

A duplicate notification can result from a reconnect. Compare ticket identities and dispatch claims. Repeated rendering of a single pending ticket needs a different repair from repeated issuance of distinct valid tickets.

Clock skew can make an answer appear late in a client log. If the service accepted it in time and the target changed afterward, adjusting display clocks leaves the dispatch error intact.

## The fix pattern

**Generalized.** Issue an immutable ticket for a fully resolved plan. Store the requester, the authorized reviewer scope, the action, the target revision, the issuance time and the deadline. Bind a digest to a deterministic encoding of the plan, including the destination and meaningful defaults. Produce the human preview from that same plan. Keep sensitive details in restricted storage. A digest can detect a mismatch but cannot identify the person answering.

**Reference default.** One reference implementation gives a ticket 15 minutes by default, with a minimum of 2 minutes and a maximum of 60 minutes. A result call waits at most 30 seconds. These settings let a worker release its connection while the ticket is still live. Choose a lifetime that matches how long the proposed operation can safely stay available for review.

```mermaid
flowchart TD
  A["Save plan and issue ticket"] --> B["Pending"]
  B --> C["Wait ends unanswered"]
  C --> D["Read same ticket"]
  D --> B
  B --> E["Deadline reached"]
  E --> F["Expired"]
  B --> G["Authorized decision in time"]
  G --> H["Denied"]
  G --> I["Approved"]
  I --> J["Check plan and time under lock"]
  J --> K["Hold changed or expired plan"]
  J --> L["Claim and save intent"]
```

In this design, `unanswered` describes a completed wait. Persist it as a wait event with the ticket reference. Keep the durable decision open until the reviewer answers, the deadline passes or the proposal is withdrawn. A late callback can read the terminal result for display. It cannot extend the original lifetime.

| Evidence at the service | Caller response | Dispatch rule |
| --- | --- | --- |
| Wait ended with a live pending ticket | Unanswered, show pending | Resume observation by reference |
| Deadline reached without a decision | Expired | Require a fresh proposal |
| Reviewer declined | Denied | Stop this proposal |
| Approval present but plan changed | Superseded | Show the revised preview |
| Valid approval already claimed | Return existing operation status | Reconcile that operation |
| Decision storage unavailable | Unknown | Hold until readable |

For a conservative policy, require validity both when the answer commits and when the worker claims the operation. This makes a queued approval unusable after the deadline. Say so in the preview. Preserve the original decision time even if the opportunity to dispatch has since expired. An audit should be able to explain how a reviewer answered on time and the job still did nothing.

```pseudo
transaction:
    ticket = lock_ticket(reference)
    if ticket.claim exists:
        return existing_status_if_authorized(ticket, caller)
    require ticket.state == "approved"
    require caller_may_execute(caller, ticket)
    plan = lock_current_plan(ticket.job)
    require plan.revision == ticket.revision
    require digest(resolve(plan)) == ticket.digest
    require service_time() < ticket.expires_at
    intent = insert_unique_intent(ticket.id, ticket.saved_plan)
    ticket.claim = intent.id
    save(ticket)
commit
```

The sketch assumes the ticket and intent share a transaction. Apply the same locking discipline when accepting a decision, checking reviewer authority and the deadline under the lock. Reject replies to withdrawn tickets. If an edit supersedes a plan, serialize that edit with consumption using a consistent lock order. Where possible, send the destination an expected revision so it can refuse a change that raced with dispatch.

Treat a saved intent as work that still needs an outcome. A sender can stop after the destination applies the change but before a receipt reaches storage. A replacement worker should look up the operation at the destination before attempting another send. If the destination has no reliable lookup, hold the unresolved attempt. A fresh approval cannot establish what the earlier attempt did.

Keep the status path usable after a restart. A client that lost its response should recover the same proposal by an authenticated request reference. When issuing a replacement, retire the earlier open ticket in the same transaction. If it has already been claimed, surface that operation instead. Otherwise a well intentioned refresh can authorize the same work through independent records.

## Prevention checklist

- [ ] Compare the rendered preview with the exact plan saved at issuance.
- [ ] Change only the destination and verify that consumption fails.
- [ ] Reject a response from a reader without decision authority.
- [ ] End a wait early and read the same pending ticket again.
- [ ] Deliver a decision exactly at expiry and check the boundary rule.
- [ ] Race a denial against approval and inspect the committed decision.
- [ ] Restart the waiter and recover the original deadline.
- [ ] Race consumers and count the durable execution intents.
- [ ] Withdraw a proposal and replay its original button.
- [ ] Interrupt delivery after application and inspect the destination before retry.

## Verification and limits

These are reference defaults, not benchmarks. Applying the design requires a trusted source of time, authenticated roles, a stable encoding of effective arguments and storage that can serialize competing transitions. If the destination resolves a mutable alias only after dispatch, the local comparison covers less than the reviewer may expect.

| Claim | Evidence level | Notes |
| --- | --- | --- |
| A wait ended while the decision was outstanding | Observed | The caller and request had different lifetimes. |
| Default lifetime of 15 minutes within 2 to 60 minutes | Reference default | Applies to the ticket at issuance. |
| Result wait capped at 30 seconds | Reference default | Applies to an individual wait. |
| Conditional consumption binds a decision to an intent | Generalized | Requires a shared transaction and a unique constraint. |
| Reduction in unintended actions or reviewer delay | Not measured | No comparative rate or timing study. |

For a release exercise, use a controllable clock and pause the worker after it reads the preview. Replace the plan, answer the old ticket and release the worker. Inspect the destination attempt count as well as the status shown to the reviewer. Repeat with the plan intact and the wait disconnected. An authorized answer within the lifetime should still be discoverable. Advance the clock past expiry before consumption and confirm that the recorded answer remains visible while dispatch is blocked.

This exercise tests correlation and lifetime. It cannot establish whether the preview gave a person enough context to understand the change. Review the displayed action, scope and consequences separately with someone who did not prepare the plan.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 7 — The first screen of tools is a budget](07-tool-list-first-screen-budget.md)
- [Chapter 9 — The observation to click race](09-observation-to-click-race.md)
