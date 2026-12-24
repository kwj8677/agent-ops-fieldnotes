---
title: "The PR bot self-reply loop"
chapter: 19
part: "V"
symptom: "Each automated repair starts another review"
tags: ["review", "automation", "delivery"]
status: "generalized-from-production"
---

A review assistant reports a defect, prepares a repair and pushes a change. The next event starts another review. The assistant then reacts to the revision it just created, even though nobody asked for another round. This chapter shows how to bind a review to a revision, bound the repair loop and verify delivery separately from merging.

## The symptom

**Observed.** Automated review and repair can form a loop when a bot accepts events created by its own work. An update to a proposed change starts review. The bot makes a follow-up revision. That revision generates an update event, and another review begins. Repeated activity can look like progress even when each pass is reacting to the previous pass rather than a new request.

A generalized timeline makes the important boundaries visible. A contributor requests review of a proposed change at revision A. The review job fetches a diff and produces findings. A repair job applies one finding and publishes revision B. The hosting service emits an event for B. A listener treats the event as a new independent request and launches the same review workflow. A second repair can publish revision C, creating yet another event. The queue can continue to fill while the original request has no clear completion record.

Examine the event chain by revision and actor. Each job may have a valid trigger and each command may exit successfully. The defect sits in the relationship between those jobs. An event indicating that a branch changed does not, by itself, establish that another automated repair is authorized or useful. A later revision may contain the bot's own output, a human correction or both. Those cases require different decisions.

The final user-visible question is broader than whether a review finished. A change can merge while deployment fails, remains queued or activates the wrong artifact. The run must retain enough evidence to identify the reviewed revision, the merged revision and the version actually serving. A green merge status answers only the merge question.

## What was happening

Imagine a proofreader who corrects a page and then receives their own corrected page as a fresh assignment. A new assignment arrives each time the proofreader changes a comma. The mailbox is working correctly, but the assignment rule does not recognize the origin or the remaining objective.

An event stream reports facts about a repository. A workflow turns selected facts into work. If every branch update starts a repair, the workflow creates an edge from its own output back to its input. Without an explicit stop condition, an event-driven system can repeatedly traverse that edge. An author filter narrows the edge, but it is only one part of the decision. Changes from a human may arrive while a bot is working, and a delayed event may describe a revision that has already been replaced.

Revision identity is the anchor for review. A finding belongs to the diff and surrounding files examined at a particular commit SHA. If the branch head changes, an old finding may refer to a line that moved or a behavior that no longer exists. Applying that finding blindly to the new head can corrupt a human edit. Even if the text still applies, the review did not inspect the new revision. A current head check establishes whether a report can still describe the proposed change.

The event actor and the revision author can differ. A human can request a retry of a bot-authored revision. A service can deliver a replay of an earlier human event. A merge operation can create another revision with a different author. Filter based on the intended workflow's trusted identities and event types, while keeping a separate run record that records why each event was accepted or declined. Do not infer intent from the author field alone when the hosting system has distinct actor and author fields.

## How to tell it is this

1. Select one proposed change and record the initial review request, all subsequent branch updates and every review or repair job. Keep each event identifier, actor, event type, branch head SHA and time. Use metadata and synthetic fixtures when publishing a diagnostic trace.
2. Draw the parent relationship between each repair and the review that requested it. Mark the revision examined by each review and the revision produced by each repair. Identify whether a repair-produced event caused the next review without an independent request.
3. Compare duplicate delivery with a true sequence of new commits. An identical event delivered twice needs event-level deduplication. Distinct revisions created by the same bot need an origin and run policy. Both can occur in the same incident.
4. In a local test checkout, inspect the immutable identities and ancestry. The command uses a named local reference and does not contact a service.

```bash
git log --format='%H %P %an' --max-count=20 review-branch
```

5. Check whether each report recorded the input SHA, a diff digest, its completion state and the maximum permitted repair count. Compare the report with the branch head at the moment the repair was applied. Record a mismatch as stale evidence.
6. Follow the merged revision into the deployment record and read the live service version from a trusted status source. Compare its artifact identity with the promoted artifact. A completed merge and a deployment result are distinct records.

**Common misdiagnoses.** A repeated webhook delivery can produce duplicate jobs without any new revision. Compare event identifiers before changing revision filters. A contributor may deliberately request a new review after a repair. Inspect the request event and current head before declaring every later run a loop. A green merge with an older live version may come from a delayed deployment or a mixed fleet rather than a review loop. Inspect the delivery history independently.

## The fix pattern

**Generalized.** Give each review request an identity and pin its input to a commit SHA. Define the events that can start a run, the events that a run may produce and the condition under which another run is permitted. Treat any automatic repair as a bounded child of the original request. Record each decision so that an operator can distinguish a rejected event from a lost event.

| Record | Identity or evidence | Decision |
| --- | --- | --- |
| Request | Event identifier and requester | Whether a new review was requested |
| Review | Input SHA and diff digest | Which revision the findings describe |
| Repair | Parent review and output SHA | Which change the automation created |
| Merge | Merged SHA and merge result | What entered the destination branch |
| Deployment | Artifact digest and live revision | What actually reached service |

Set an explicit maximum for repair iterations and a maximum size for the diff supplied to review. These bounds are operational settings chosen for the deployment, not performance measurements. Count attempted repairs even when a repair fails or produces no change. A failed attempt can still consume service capacity or repeat an external action. When either bound is reached, record a terminal state and leave the change for a human or another explicitly requested workflow.

The diff limit needs a defined unit and an observable outcome. For example, a system can measure bytes in a normalized diff and return `input_too_large` before starting review. It can instead split the review under a documented policy, provided each part retains the same input SHA and the final report states coverage. Silently trimming a diff can hide the very change that matters. Binary files, generated content and omitted context should be visible in the coverage record.

```mermaid
flowchart TD
  A["Receive event"] --> B{"Eligible request"}
  B -->|No| C["Record ignored event"]
  B -->|Yes| D["Pin head SHA"]
  D --> E["Check diff limit"]
  E --> F["Review pinned revision"]
  F --> G{"Repair allowed"}
  G -->|No| H["Record review outcome"]
  G -->|Yes| I["Compare current head"]
  I --> J{"Head unchanged"}
  J -->|No| K["Mark stale"]
  J -->|Yes| L["Publish bounded repair"]
  L --> M["Mark repair origin"]
  M --> H
```

Use both an event policy and durable state. An event filter can reject known automation actors and event kinds that originate in the repair workflow. A label or status marker can identify an active automation run, but a mutable label alone is weak evidence. Associate the marker with the request identifier and revision, restrict who can modify it, and clear or transition it when the run reaches a terminal state. Missing or contradictory state should produce a visible hold instead of silently allowing another repair.

```pseudo
on_event(event):
    if already_recorded(event.id):
        return duplicate
    if event.actor in repair_actors and event.kind == branch_update:
        record_ignored(event.id, "repair origin")
        return ignored
    if not policy.accepts(event):
        record_ignored(event.id, "event policy")
        return ignored
    sha = read_current_head(event.change)
    request = claim_once(event.id, sha)
    if request.unavailable:
        return held
    diff = read_diff_at(sha)
    if diff.size > configured_limit:
        return finish(request, "input_too_large")
    return review_at(request, sha, diff)
```

The event identifier must be claimed atomically so concurrent deliveries cannot start two runs. If the event was recorded but the worker dies before completion, a recovery process should inspect the run state and lease before retrying. A completed receipt must suppress replay. An expired lease with an uncertain external write needs reconciliation against the branch before another repair is attempted. A lease timeout does not prove that a remote publication failed.

Before applying a finding, compare the current head with the reviewed SHA. If they differ, mark the report stale and retain it for inspection. A new review may be requested for the new head under the same iteration budget or through a fresh explicit request. The exact policy should say which action starts that new review. It should also say what happens when a human changes the branch during a repair. A conditional branch update can prevent a repair from overwriting the newer head when the repository service supports it.

Review output is untrusted input to a repair process. Validate the finding format and confine changes to the intended checkout. Check that the resulting diff matches the allowed scope. Run the required checks for the resulting SHA. If the repair changes the code after those checks start, the results belong to the previous SHA. Recheck the head and require checks for the exact merge candidate under the repository's merge rules.

Track delivery after merge through a separate state transition. Record a merge receipt, then locate the deployment run for the resulting artifact. Read the target revision again before activation and verify the actual serving version afterward. If a deployment fails, report the merged change and failed delivery independently. A subsequent deployment can recover the service without changing the historical merge outcome. For a fleet, enumerate the relevant serving members and record which ones were checked.

A useful rehearsal creates a synthetic review finding and a bot-authored repair. Deliver the resulting update event more than once. The event log should show why each delivery was ignored or deduplicated, and the request should settle. Repeat with a human update while the repair waits, a repair that produces no diff, a review exceeding the configured input limit and a deployment that fails after merge. The expected states should be written before the rehearsal so a quiet queue does not masquerade as success.

## Prevention checklist

- [ ] Record each accepted event identifier and its decision.
- [ ] Pin every review report to the input SHA and diff digest.
- [ ] Exercise duplicate event delivery against an atomic claim.
- [ ] Verify bot-origin updates do not create an unrequested repair.
- [ ] Set and test a repair iteration limit including failed attempts.
- [ ] Set a diff input limit and expose omitted review coverage.
- [ ] Change the branch during repair and verify stale work stops.
- [ ] Require checks for the exact candidate selected for merge.
- [ ] Compare the merge receipt with the deployed artifact and live version.
- [ ] Reconcile an interrupted publication before retrying it.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Automation can react to its own repair events | Observed | The loop follows event production and selection |
| A run binds review to a revision and bounds repairs | Generalized | Requires durable state and a clear event policy |
| Diff and iteration thresholds | Generalized | Set locally and disclose units and coverage |
| Reduction in review time or resource use | Not measured | No controlled comparison is available |

These are reference defaults, not benchmarks. The controls described here use locally chosen thresholds and assume the repository service supplies immutable revision identities and trustworthy event metadata. An event filter cannot by itself settle a repair whose publication outcome is unknown. The system must be able to inspect the branch or hold the run for reconciliation.

The described incident does not establish how often this loop occurred or quantify its cost. The rehearsal tests event handling and evidence flow for a chosen fixture. It does not establish review quality, security of the underlying hosting service or production deployment success. Those require separate observation of the actual environment.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
- [Chapter 18 — The multi-agent wake loop](18-multi-agent-wake-loop.md)
