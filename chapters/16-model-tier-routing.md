---
title: "Model tier routing with failure cost"
chapter: 16
part: "V"
symptom: "A cheaper first call raises the cost of accepted work"
tags: ["routing", "budget", "evaluation"]
status: "generalized-from-production"
---

Before choosing a model tier, read the budget. Then ask what the system will spend if the chosen tier cannot finish the assignment. Both questions affect whether the router should admit the job.

This chapter follows a request across retries and escalation. It describes how to compare routes when some attempts fail, some charges arrive late and several workers draw from the same allowance.

## The symptom

**Observed.** A lower tier could take an assignment and leave work for a higher tier to repeat. The initial call looked inexpensive. A later call carried the cost of getting an acceptable result. Looking up successful calls by tier separated the final result from the failed attempt that led to it.

Consider a synthetic review queue. A routing decision selects tier S to check a proposed change. The result parses and the inference completes. A verifier rejects the review because it omits a required compatibility check. The supervisor forwards the original change and the incomplete review to tier L. The replacement passes. A dashboard grouped by the last serving tier attributes the completion to L.

Now inspect a dashboard grouped by the first tier. It shows S returning an answer and perhaps even counts the assignment as successful because the parent eventually closed. The same job makes S appear both cheap and capable. The supervisor knows which attempts belong together. The cost report lost that relationship when it joined the final outcome to the initial route.

A different symptom appears during admission. A worker reads a positive remaining balance. Other workers see the same balance and all begin work. By the time a failed review needs escalation, the allowance may be committed elsewhere. The queue contains partially completed assignments that the original admission decision treated as cheap enough to finish.

Distinguish a rejected artifact from an unavailable budget in the timeline. The former says something about the route under the chosen acceptance rule. The latter can prevent a capable route from running at all. Combining both under a generic failure label gives the operator little guidance about which policy to change.

## What was happening

Imagine a repair shop quoting the price of an inspection as the price of a repair. When the inspection finds a fault, the customer pays for the inspection and the repair. The shop needs to know which kinds of faults the inspector can resolve on the spot before it can price the whole service.

A route defines a sequence of possible actions. A direct call to L may include verification and correction. A route starting at S may end there, repeat S, move to M or escalate to L. Each transition can carry prior output, invoke tools and run checks. Even a failed attempt that produces no usable artifact may consume billable input and worker time. Charge all these actions to the original assignment.

An escalation also changes the input distribution. The tasks reaching L through the supervisor are precisely those that failed earlier checks. They can contain long explanations of earlier failures. Using the average cost of unrelated direct calls to L as a substitute for the cost of rescue assumes away that selection effect. Compare both routes on the same starting material and measure the actual context each route sends.

Remaining allowance describes a stock. Burn rate describes how quickly the system consumes that stock. A healthy balance can disappear before a long job finishes when many workers draw from it. A low recent rate can also be misleading if workers have reserved capacity for work whose charges have yet to arrive. Keep open commitments visible alongside settled use.

The time allowed to read a balance introduces another decision. Waiting indefinitely for a quota service consumes the job deadline. Interpreting a timed out read as available credit lets the router spend without evidence. The admission path needs an explicit response for unknown capacity and a way to reserve capacity before a competing worker takes it.

## How to tell it is this

1. Choose a task family with a reproducible fixture. Write its acceptance test before looking at model output. For a compatibility review, require identification of the affected interface, a valid counterexample and a proposed check that detects the break.
2. Trace an assignment from admission to final disposition. Find the parent identifier on every inference, tool call and verification attempt. Reconcile the graph with billing records, including responses that arrived after the supervisor stopped waiting.
3. Read the budget snapshot used for routing. Identify its unit, scope, observation time, outstanding reservations and consumption interval. Determine whether the reported balance already accounts for those reservations.
4. Separate malformed output, failed acceptance, missing infrastructure and capacity refusal. Inspect which conditions trigger a retry, which permit escalation and which should end the job immediately.
5. Compare matched assignments routed directly and through the lower tier. Keep the same tool permissions, fixtures, acceptance rules and completion deadline. Include terminal failures in the expense total and show how many assignments each route actually finished.

This query sketch assumes a unique assignment row and a reconciled attempt row for each billable operation. Start at the assignment table so admission failures and missing usage remain visible.

```pseudo
select job.id, job.family, job.route, job.outcome,
       count(attempt.id) as operations,
       count(attempt.charge) as known_charges,
       sum(attempt.charge) as known_spend
from job left join attempt on attempt.job_id = job.id
group by job.id, job.family, job.route, job.outcome
```

Compare the operation count with the known charge count. A sum can silently omit missing amounts. A job with no recorded attempts needs an independent admission record to distinguish a legitimate refusal from an instrumentation gap.

**Common misdiagnoses.** A more expensive invoice can reflect a shift toward difficult assignments. Compare within each family under a fixed mix. A failing verifier can send sound answers to a higher tier. Replay a known passing artifact through the current verifier. A slow budget lookup can make a tier appear slow before the inference even begins. Mark admission and dispatch separately in the trace.

## The fix pattern

**Reference default.** One reference implementation allows 40 ms for a fast remaining quota lookup. Its ledger entries have a time to live of 10 minutes. The lookup budget bounds time spent choosing a route. The retention setting determines how long a recent record remains available. Keep durable accounting elsewhere when settlement or evaluation can extend beyond that interval.

Read the budget before choosing a tier. When the read succeeds, check that the snapshot belongs to the correct account scope and allowance period. Compute remaining capacity in the unit used by the authority. Estimate burn from the change in cumulative usage over an elapsed interval within the same period. Discard a sample pair that straddles a reset or a change in units.

| Signal | Question | Example decision |
| --- | --- | --- |
| Remaining allowance | What capacity can still be committed? | Reject an unaffordable route |
| Consumption rate | How quickly is capacity being used? | Defer discretionary work during a surge |
| Pending reservations | What has another worker already claimed? | Exclude outstanding commitments exactly once |
| Snapshot age | Can this observation still guide admission? | Refresh or defer |
| Acceptance history | Which routes finish this family of work? | Compare complete paths |

A quota measured in requests cannot be added to a balance measured in currency. Apply each constraint in its own unit. If an operation consumes both, reserve against both or reject the route. Document which reservations the upstream balance already includes. Subtracting a hold again can strand work even when there is enough capacity.

```mermaid
flowchart TD
  A["Read allowance within deadline"] --> B{"Usable snapshot"}
  B -->|No| C["Defer with reason"]
  B -->|Yes| D["Check burn and task family"]
  D --> E["Choose eligible route"]
  E --> F{"Reservation granted"}
  F -->|No| C
  F -->|Yes| G["Run and record attempt"]
  G --> H{"Acceptance passed"}
  H -->|Yes| I["Settle and close"]
  H -->|No| J{"Retry allowed and funded"}
  J -->|Yes| G
  J -->|No| K["Record unresolved or failed work"]
```

Treat S, M and L as local labels. Build a route table from the work the harness can verify. A bounded extraction with a reliable schema check might qualify for S. A change requiring reasoning across modules might enter M or L directly. Reject any tier that lacks required capabilities or access restrictions before comparing its cost. Preserve the class assigned at admission for later analysis.

```pseudo
snapshot = budget.read_with_deadline(40 ms)
if snapshot.unknown or snapshot.stale:
    return deferred
routes = eligible_routes(job.family, job.requirements)
plan = choose(routes, snapshot.available, recent_burn, job.deadline)
if plan.missing:
    return deferred
hold = ledger.reserve_if_available(job.id, plan.bound, snapshot.period)
if hold.denied:
    return deferred
return run_under_reservation(job, plan, hold)
```

The reservation is a proposed design. Give the ledger an atomic operation that checks available capacity and records the hold under the job identity. A retried admission should return the existing decision for matching inputs. An unknown reservation outcome requires a lookup before dispatch. If the ledger is only a local estimate, another consumer can still spend the upstream allowance. State the scope of the guarantee.

Bound the work in a plan. Include the largest permitted retry context, tool use and verification charges where those are billable. If a defensible bound is unavailable, reserve each permitted step separately and accept that escalation can be refused. Record that refusal against the original route. A policy that frequently runs out of funds midway needs a different admission rule.

When a call times out, retain its pending charge until the billing authority can resolve it. Give each attempt a unique identity and settle that identity once. A late receipt can replace an estimate with a final amount. Expiration of a short local record provides no evidence that a remote call was free. Preserve unresolved obligations across worker restarts and reconcile them before releasing the corresponding holds.

The following Python example uses synthetic charges in arbitrary accounting units. It shows how an unsuccessful assignment affects the expense per accepted result. Each row represents an entire assignment with its reconciled attempt charges.

```python
from fractions import Fraction

def per_completion(rows):
    accepted = sum(passed for passed, _ in rows)
    if any(value is None for _, costs in rows for value in costs):
        raise ValueError("unsettled usage")
    total = sum(sum(costs) for _, costs in rows)
    return Fraction(total, accepted) if accepted else None

sample = [(True, [1, 3]), (False, [1])]
assert per_completion(sample) == 5
assert per_completion([(False, [1])]) is None
```

Use the same set of offered assignments for each route. Report the offered count, admitted count, accepted count and unresolved count beside the ratio. A policy can reduce spending by refusing difficult work. Check coverage and final quality before calling that a saving. When there are no accepted results, show the expense and the absence of a denominator.

For a practical replay, choose a fixture that passes at the initial tier and another that requires escalation. Force the first answer on the latter to omit a required finding. Inspect the verifier decision and the input to the next attempt. Ensure that the supervisor carries the original acceptance test forward. Relaxing it after failure lets the router improve its apparent success rate by changing what counts as done.

Compare the policy with a direct route under the same acceptance rule. Include failed lower tier calls even when the higher tier starts from a clean context. Track human review time separately if it cannot be converted into the billing unit. A change that shifts correction work to operators needs that observation alongside its invoice.

## Prevention checklist

- [ ] Freeze a success test for each task family.
- [ ] Record the budget scope and reset period before routing.
- [ ] Delay the quota read and inspect the unknown state.
- [ ] Replay a reset between consecutive usage samples.
- [ ] Race competing reservations against the same balance.
- [ ] Link every escalation to the original assignment.
- [ ] Reconcile a charge received after a worker timeout.
- [ ] Inspect an unresolved hold after local history expires.
- [ ] Include abandoned attempts in total expense.
- [ ] Display refused work alongside accepted results.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| A lower tier could require a higher tier to repeat work | Observed | Both attempts belong to the assignment |
| Quota lookup budget of 40 ms and ledger lifetime of 10 minutes | Reference default | Fast routing path in one implementation |
| Conditional reservations and matched replay | Generalized | Requires shared accounting and repeatable tasks |
| Net savings or superiority of a tier | Not measured | Depends on local prices and outcomes |

These are reference defaults, not benchmarks. The accounting example assumes comparable units, complete charges and an independent acceptance decision. A fixed subscription may expose only a remaining allowance. In that setting report capacity consumed and time to accepted completion. Monetary savings remain unknown without a defensible pricing model.

For a final rehearsal, interrupt the supervisor after an unsuccessful attempt and resume from its ledger. Check that the replacement can identify the spent amount, the remaining authorization and the outstanding work. A replacement that starts a fresh accounting record can make the exact same route look cheaper after every interruption.

## Related chapters

- [Chapter 7 — The first screen of tools is a budget](07-tool-list-first-screen-budget.md)
- [Chapter 15 — The token diet that slowed work](15-token-diet.md)
- [Chapter 17 — Instruction drift](17-instruction-drift.md)
