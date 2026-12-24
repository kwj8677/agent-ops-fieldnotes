---
title: "The observation to click race"
chapter: 9
part: "III"
symptom: "Input lands in a window that changed after inspection"
tags: ["gui", "leases", "concurrency"]
status: "generalized-from-production"
---

A screen inspection gives a worker a picture of a particular moment. The worker may then plan a click, but the application can move, another job can take focus, or the original window can close before that click arrives. The coordinates remain valid numbers even when they describe the wrong target.

This chapter explains how to hold exclusive authority over an input surface, refresh the observation immediately before input, and check the result afterward. The examples use a synthetic desktop and describe a general design, not a transcript of a real session.

## The symptom

**Observed.** The operation involved inspecting a screen and then issuing input. The visible state could change in the gap between those actions. Independent work on the same surface created another source of change. A successful input call therefore did not establish that the intended control received the input or that the requested operation completed.

The relevant sequence has several distinct observations. A worker sees a window. It selects an element based on that view. Before the action reaches the desktop, focus or layout changes. The input mechanism still reports that it delivered a click. A later view shows a different state from the one expected. The outcome can range from no visible change to an unintended action, depending on what occupied the location at delivery time. The observation establishes the risk of the gap, while the precise destination of a particular input requires its own evidence.

A normal result from the input service is only evidence about delivery through that service. It does not prove that the active window, element identity, or state transition matched the plan. A screenshot captured before the call cannot provide evidence about the desktop after the call. The same distinction matters when a device connection succeeds but a later action call fails. The connection and the action have separate outcomes and separate time limits.

A batch of actions makes the gap harder to see. Each action can change the layout for the next one. A dialog may open, a list may scroll, or a loading indicator may cover the intended element. If the batch continues using coordinates from its first image, later inputs depend on assumptions that have already become stale. Inspection must be tied to the actual operation, especially at state transitions.

## What was happening

A photograph of a railway platform does not reserve the platform. A traveler can use the photograph to find a door, but the door may move before the traveler arrives. A screen observation has the same limitation. It describes an image and associated metadata at a point in time. It does not lock the display or guarantee that the next input will reach the same window.

The technical failure is a time-of-check to time-of-use race. The check reads state from the display. The use sends an input event later. Between those points, any actor with access to the surface can alter focus, position, or content. An operating system notification or the application itself can also alter the visible layout. Even a single worker can cause its own observation to become stale through an earlier action.

Exclusive input authority reduces interference from cooperating jobs. A lease identifies an owner and expires unless renewed. Every input request includes the current lease identity, and the input service validates it at the point where it accepts the request. A queue alone does not provide this guarantee if callers can bypass it. A lock held only in a worker's memory also disappears when that worker crashes and cannot fence a delayed request already in transit.

A lease does not freeze the application. A fresh observation remains necessary after acquiring authority and near the intended action. The worker compares the current window and element with the intended target, checks the active lease, and refuses the action when the observation is insufficient. After input, it observes again and evaluates an expected result. If it cannot tell whether a consequential action happened, it preserves the uncertainty for reconciliation instead of sending the same input again.

The lease also needs a generation or fencing value. When a lease expires and a different owner acquires the surface, the service must reject requests from the old generation. Merely trusting an old owner to notice expiry is unsafe when its process was paused or a message was delayed. Renewal extends a valid claim only while the service still recognizes the same owner and generation. Expiry uses a consistent server-side time source, and an owner that cannot renew stops issuing input.

## How to tell it is this

1. Record the intended window identity, target description, and expected state transition using synthetic identifiers. Keep the observation time and the action acceptance time. Avoid saving private screen content in diagnostic records.
2. Compare the active window and layout immediately before input with the earlier observation. Identify whether an application event, user action, or another job could have changed the surface during the gap.
3. Inspect the lease record at the service that controls input. Look for owner, generation, expiry, and renewal status. Determine whether an action from an expired generation could still be accepted.
4. Trace the input acknowledgement separately from the result observation. A delivered event and an observed application transition are different records. If the latter is missing, leave the outcome unknown.
5. Reproduce the race on a disposable desktop. Pause a worker after inspection, change focus, then release its action. Test the same sequence with a competing lease request and with a deliberately expired lease.

A local test harness can expose only synthetic event names and identifiers. The following command inspects a prepared trace without reading screen contents. It is a diagnostic example, so adapt field names to the harness.

```bash
awk '/observe|lease|input|result/ { print }' synthetic-trace.txt
```

One common misdiagnosis is an incorrect coordinate calculation. Coordinates can be correct for the original image and wrong for the later state. Recompute against the fresh image and compare the window identity before changing the calculation. Another is a slow device connection. A connection timeout explains failure to establish a transport, while a successful connection followed by an incorrect target requires inspection of focus and ownership. A third is treating an input acknowledgement as application success. Look for the expected state after delivery before classifying the action as complete.

**Reference default.** One implementation enumerates four device options, with connection code for two of them. Its batch limit is eight actions. Its connection limit is four seconds and its call limit is eight seconds. These settings describe that implementation, not a benchmark or evidence that every device has the same capabilities. Check the actual adapter and each failure response before assuming an enumerated option is available.

## The fix pattern

Make the input service the authority for lease acquisition, renewal, and validation. Give each acquisition a new fencing generation. The service must compare that generation when accepting an action, including actions that were queued while another owner held the lease. A worker that loses its claim must reacquire authority and make a new observation before it can act.

```mermaid
flowchart TD
  A["Acquire input lease"] --> B["Observe current target"]
  B --> C["Validate target and lease"]
  C --> D{"Both valid"}
  D -->|"Yes"| E["Send input"]
  D -->|"No"| F["Stop and inspect"]
  E --> G["Observe result"]
  G --> H{"Expected state"}
  H -->|"Yes"| I["Record completion"]
  H -->|"Unknown"| J["Reconcile outcome"]
```

The decision below is pseudocode. `accept_input` represents a service operation that atomically checks the active generation and accepts the event. A production implementation also needs a trustworthy mapping between observations and windows, a server-side expiry check, and a way to handle a response lost after acceptance.

```pseudo
lease = input_service.acquire(surface, owner)
view = observe(surface)
if not target_matches(view, intended_target):
    stop("target changed")
result = input_service.accept_input(surface, lease.generation, action)
if result is not accepted:
    stop("lease unavailable or expired")
after = observe(surface)
if expected_transition(view, after):
    record_verified()
else:
    record_unknown_and_reconcile()
```

The check immediately before acceptance narrows the interval in which state can change. It cannot prevent changes made by the application itself or by a human operating outside the cooperative lease. Where the platform exposes an atomic element action against a stable identity, use it and still inspect the resulting application state. If the platform exposes only coordinates, require a fresh view and stop when the target is obscured, ambiguous, or moving.

| Condition | Evidence | Decision |
| --- | --- | --- |
| Lease held and target matches | Current generation and fresh view | Attempt the intended input |
| Lease expired or renewal failed | Service rejects the claim | Stop and acquire again |
| Focus or element differs | Current view conflicts with intent | Replan from the new view |
| Input accepted but result unclear | No matching result observation | Hold for reconciliation |
| Expected transition observed | Result matches the recorded intent | Mark the action verified |

Batching needs an explicit boundary. A group of actions is safe only if its assumptions remain valid through each step. A batch that opens a dialog and then selects a control in that dialog needs an intermediate observation. The reference batch limit limits the number of requests, but it does not prove that a batch is safe. Insert checks at each state change, and stop the batch as soon as the expected state is absent. The caller must know which actions were accepted and which remain unknown.

Keep the lease scope as small as the controlled surface permits. If two jobs use genuinely independent surfaces, each can have its own lease. If they share focus or a keyboard, separate identifiers that point to the same underlying surface would provide false isolation. Test this mapping. A surface replacement or reconnect should invalidate old claims so that delayed work cannot write to a newly assigned session.

Lease records are also a diagnostic boundary. Store a synthetic or opaque owner identifier, acquisition and expiry times, generation, and result category. Do not place the captured screen, typed content, or sensitive element text in general logs. An operator should be able to establish the order of claim, observation, input, and verification without collecting the full workspace.

## Prevention checklist

- [ ] Identify every shared input surface and its controlling service.
- [ ] Reject concurrent lease acquisition for the same surface.
- [ ] Attach a fresh fencing generation to each acquired lease.
- [ ] Reject an action submitted with an expired generation.
- [ ] Stop issuing input when lease renewal fails.
- [ ] Verify the active window and target just before input.
- [ ] Insert a fresh observation after each layout-changing action.
- [ ] Capture the result state independently of input acknowledgement.
- [ ] Exercise delayed input after lease expiry in a disposable environment.
- [ ] Review diagnostic records for unnecessary screen or typed content.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| The screen can change between inspection and input | Observed | The action sequence contains a gap in which focus or layout can change. |
| Device options, batch size, and time limits | Reference default | Values describe one implementation. |
| Lease generation and fresh verification | Generalized | The input authority must enforce fencing. |
| Reduction in incorrect actions | Not measured | Requires repeated trials and independent result inspection. |

These are reference defaults, not benchmarks. The design assumes the input service can reject stale claims and that the result can be observed through an independent channel. It also assumes participants obey the same authority. External input and application-driven changes still require a fresh target check. Some results remain ambiguous if a view is unavailable after the action. In that case, preserve the unknown outcome and reconcile with the application before retrying.

A useful local exercise runs two synthetic workers against one disposable surface. Pause the first after observation, allow its lease to expire, and acquire a new generation for the second. Release the first worker's queued request and assert that the input service rejects it. Then alter focus without changing the lease and assert that the fresh target check prevents the click. Finally, simulate a lost response after an accepted action and verify that recovery inspects the application state. These exercises establish behavior for the tested harness, not the reliability of every device or application.

## Related chapters

- [Chapter 2 — Browser tab ownership before cleanup](02-browser-tab-ownership-before-cleanup.md)
- [Chapter 8 — How long does an approval ticket live?](08-approval-ticket-lifetime.md)
- [Chapter 10 — Restart drain with live jobs](10-restart-drain-with-live-jobs.md)
