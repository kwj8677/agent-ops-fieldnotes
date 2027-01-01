---
title: "Zero is not evidence of improvement"
chapter: 23
part: "V"
symptom: "The failure rate drops to zero after a collection gap"
tags: ["coverage", "measurement", "comparison"]
status: "synthetic-case"
---

An automated check compares failed jobs before and after a change. The earlier window contains eight failures among a hundred jobs. The later window appears to contain zero. One source rotated while its last records were still unread. The comparison should hold until the coverage of both windows can be established.

This chapter uses synthetic counts and a small decision function. It concerns the evidence needed to compare a pair of windows. The same procedure applies when an investigation starts from unexpectedly favorable numbers in a report.

## The symptom

The baseline covers a minute and includes two sources, north and south. Each source has fifty job outcomes. North accounts for six failures, and south accounts for two. The next minute yields nineteen readable outcomes from north and twenty-one from south. All forty show success. The collector reports an unresolved rotation gap for south. A reader that keeps only the counts computes eight percent followed by zero percent and treats the change as ready to advance.

The candidate has two distinct numbers that a reader can state exactly. Forty observed jobs had readable outcomes, and none of those forty failed. The reader does not know how many failed in the intended measurement window. The reported gap leaves part of the population unobserved. Unread outcomes might all be failures, all be successes, or fall anywhere between those scenarios. The fixture does not assign them any outcomes. The observed fraction is a description of the readable subset and cannot settle whether the intended failure rate went down.

This failure mode matters even if the threshold in the evaluator never changes. A test that compares failure counts to a constant may report success after a partial read. Switching to a rate keeps the denominator visible but still leaves the collection problem intact. For example, a candidate with fewer readable outcomes may have lost a whole source or just the last page from one source. The partial report can fall below the threshold in either case. The cutoff therefore needs a separate eligibility check that acts before arithmetic or promotion.

Maintainers have reported collection problems involving fast rotation and unread tails on deletion. The [Vector report](https://github.com/vectordotdev/vector/issues/26936) describes a reader losing progress under rapid rotation and load. The [Fluent Bit report](https://github.com/fluent/fluent-bit/issues/12631) describes an unread suffix discarded after a file disappears. These reports motivate checking continuity. They give no adoption figures for this pattern and the fixture makes no claim about reproducing either collector.

## What was happening

There are two distinct responsibilities in the measurement path. The collector has to account for the intended interval and declare the coverage of each required source. The evaluator consumes that declaration alongside the measured values. If the interface carries only a list of readable events or an integer count, there is no field through which the collector can tell the evaluator that a segment was unavailable. Once the gap is discarded, a perfectly correct sum can feed the wrong decision.

A timestamp records a boundary or the time at which something was observed. It does not establish which records were captured between boundaries. A fresh response can still represent an incomplete interval, and a source can supply a valid count over only its readable prefix. Observation age is useful when deciding how long to trust a previous snapshot. Coverage is useful when deciding whether every part of a specific interval contributed to its measurement. Give each fact a field and preserve it through aggregation.

The expected source set also needs a home outside the set of sources that happen to answer. In the fixture the caller supplies it. If the comparator inferred the set from the intersection of the windows, both windows could silently drop the same required source and still look comparable. An explicit set allows absence to be detected even when the remaining sources provide valid data. The unit matters for the same reason. Counting jobs in one interval and attempts in the other can change the failure fraction even when the actual outcome of each job stays the same.

Keep reasons distinct at the boundary. A stale count describes another interval. An invalid record cannot be interpreted according to the agreed measurement. An unavailable source could not supply evidence. A required source is missing when no entry arrives. Unknown means the comparator cannot establish the evidence state. All these reasons stop this comparison, yet each sends the investigator to a different input. A retry might help availability. It will not repair a measurement rule that changed or a segment that can no longer be read.

## How to tell it is this

1. Write down the expected source names, time boundaries, eligibility policy, counting unit and failure definition before opening the candidate aggregate. Keep those values with the result so a second reader can check which question the numbers answer.
2. Inspect the collector's per-source evidence for both windows. Locate the declaration that the collector observed the whole interval. Check whether any segment is missing, unreadable, truncated, or reported as incomplete after rotation. Treat a current timestamp alone as evidence about time.
3. Check whether each source supplied explicit nonnegative integer counts, whether failures are bounded by outcomes, and whether the total denominator is positive. Keep a present source with zero observed outcomes distinct from an absent source. An empty denominator gives no rate either way.
4. Compare the window boundaries and measurement contract. Use the same duration, unit, metric and policy. Check that candidate time starts at or after baseline end, and compare exposure by source. Equal combined counts can hide a shift from one source to another.
5. Exercise the partial-read example before testing the happy path. Keep zero observed failures in the candidate, set coverage to rotation, and confirm that the branch taken is hold. Then supply complete coverage and comparable exposure, and check a lower rate, an unchanged rate and a higher rate.

If the report changes when the source is marked incomplete while the counts remain fixed, the coverage gate is doing its job. If the comparison remains favorable with a flagged gap, trace the coverage field across the handoff. It may be missing from the aggregate, defaulting to complete, or used only to annotate a decision already made. If the source is present and complete but the number of observed jobs changed, inspect policy and exposure. The strict fixture holds this case as well because its reference comparison requires the same number of outcomes per source.

Duplicate events are a different diagnosis. Repeated records still require canonical identity and a single counting rule. Cleaning them up can make a count smaller without recovering a missing suffix. Sensitive fields in evidence likewise require their own handling before publication. A matching stop receipt can authorize a bounded restart attempt and still say nothing about how much of the log window reached the reader. The related chapters cover those decisions.

## The fix pattern

Place a coverage and comparability gate directly before the comparison. Supply required sources independently of whichever inputs arrived. Have each window carry half-open boundaries, an identifier for the metric definition, the sample unit, the policy, and one count record per source. A complete source record attests that the collector accounted for the whole intended interval under those rules. Its total counts all observed outcomes and its failures count the subset meeting the failure definition.

The [decision fixture](../fixtures/observation-windows.mjs) accepts nonnegative safe integer times on a shared clock in a consistent unit and requires a positive interval length. It sums safe integer counts exactly and returns the aggregate numerators and denominators as decimal strings on a successful comparison. Equal exposure per source means the aggregated denominators are equal, so the comparison can order the failure counts directly without rounding rates. The implementation treats unresolved rotation, disappearance, truncation and unsupported compression as separate gap reasons. Rotation with documented continuity can still yield a complete observation. The collector owns that conclusion.

```mermaid
flowchart TD
  A["Required sources and two windows"] --> B{"Complete source coverage and valid counts?"}
  B -->|No| H["HOLD with reason"]
  B -->|Yes| C{"Same contract and exposure, disjoint in order?"}
  C -->|No| H
  C -->|Yes| D["Report direction of observed rate"]
```

| Candidate evidence | Baseline | Decision |
| --- | --- | --- |
| 0 failures among 40 readable jobs, with an unresolved rotation gap | 8 / 100 complete | HOLD with the candidate gap reason |
| 2 failures among 100 jobs, 50 from each source, complete | 8 / 100 complete | Lower observed rate |
| 0 failures among 100 jobs, 50 from each source, complete | 8 / 100 complete | Lower observed rate |
| Complete coverage with no eligible outcomes | 8 / 100 complete | HOLD because a rate needs a positive denominator |
| 100 outcomes with source totals of 49 and 51 | 8 / 100 complete with 50 from each source | HOLD because exposure by source changed |

Run the [synthetic demo](../fixtures/observation-windows-demo.mjs) from the repository root. It prints the first three cases from the table.

```bash
npm run demo:observation-windows
npm test
```

Keep the hold reason in the comparison output. An operator should be able to see which window had the gap and whether the next step is to recover evidence, correct the metric contract or choose a new comparison. If a missing interval cannot be recovered, a later complete window can support a new decision if it satisfies the same contract. It does not supply observations for the earlier interval. Delimit and retain the original hold so a history view cannot mistake a replacement run for repaired coverage.

## Prevention checklist

- [ ] Define the required source set before observing either interval.
- [ ] Record half-open boundaries on a shared clock and use a consistent time unit.
- [ ] Version the failure definition, sample unit and eligibility policy.
- [ ] Keep a per-source coverage declaration with each aggregate count.
- [ ] Preserve stale, invalid, missing, unavailable and unknown evidence states.
- [ ] Require observations and a positive denominator before computing a rate.
- [ ] Check per-source exposure even when the combined totals match.
- [ ] Exercise a gap containing zero readable failures in automated tests.
- [ ] Verify lower, unchanged and higher rates on comparable complete inputs.
- [ ] Keep the original hold result when a later window replaces the comparison.

## Verification and limits

Run the [fixture tests](../fixtures/observation-windows.test.mjs) alongside the demo. They exercise every named gap, absent declarations, invalid counts, mismatched intervals and policies, changed exposure, and exact aggregation beyond the safe integer range. Both the baseline and the candidate can be held. The demo prints the decision and its basis using invented source labels and synthetic job counts. The output is intended as a local reproduction of the decision rule.

The comparator trusts the input's declaration of complete coverage and validates its shape and consistency. If a collector falsely declares complete coverage and supplies plausible counts, this pure function cannot discover what was lost. An adopter needs a collector-specific method to reconcile expected segments with what was read and to decide when completeness can be asserted. Check that method independently with controlled gaps and compare it with a separate inventory or source of truth where one exists. The fixture report alone can establish only how the supplied inputs were evaluated.

Equal exposure by source is a conservative contract for the reference. A legitimate change in workload size or mix can lead to a hold even when both collectors worked perfectly. Other comparisons may need a predeclared cohort, matched input, or statistical design suited to their workload. Equal per-source counts do not ensure equal job difficulty, comparable seasonal conditions, or enough data for a stable estimate. The result describes the observed rate in two windows. Attribution to a code change and conclusions about long-term quality require separate evidence.

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Coverage is checked before comparing failures | Generalized | The synthetic fixture exercises complete and incomplete inputs. |
| Equal per-source exposure is required | Generalized | The example holds when any source changes volume, including a swap with the same combined total. |
| The collector reports all real gaps correctly | Not measured | Real collection and continuity checks are outside the fixture. |
| A change improves production outcomes | Not measured | The fixture compares supplied counts and never tests causality or live quality. |

## Related chapters

- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 11 — When logs become a second secret store](11-logs-as-second-secret-store.md)
- [Chapter 22 — Reconcile a missing restart receipt before resuming](22-bounded-restart-reconciliation.md)
