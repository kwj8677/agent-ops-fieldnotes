---
title: "The token diet that slowed work"
chapter: 15
part: "V"
symptom: "Shorter tool results lead to repeated calls and longer runs"
tags: ["compression", "evaluation", "latency"]
status: "generalized-from-production"
---

A tool can return a much shorter answer and still make an agent spend longer on the job. Follow a piece of evidence from the tool that produced it to the decision that needed it.

This chapter builds a repeatable comparison around that decision. Use it to choose what to keep in a short response, when to offer a detailed read and when to roll back a compression rule.

## The symptom

**Observed.** After tool output was compressed, token use went down. The first response took longer. The agent called tools again and repeated work before finishing. Looking at the size of an individual response made the change look successful. Following the same assignment through completion exposed the extra work.

Consider a synthetic example. A developer asks an agent to find out why a configuration check failed and suggest the smallest correction. The checker returns a failure category, the setting involved, the origin of its effective value and an explanation. A formatter keeps the category and setting. The trace shows a successful tool call followed by a request to read the configuration.

The file looks correct. The agent proposes an edit, runs the check and gets the same short failure. It asks for more detail. This time it discovers that an override supplied the value. The agent drops the initial edit and changes the override in its disposable workspace. Verification finally passes. The original checker already knew which source supplied the setting.

Look at the order of events. The first tool finished, the agent tried to recover the missing fact, a speculative edit failed and only then did the agent produce a useful explanation. If the interface streams progress messages, a message announcing the investigation may arrive early. Record when the developer first sees an actionable answer as a separate event.

A run can also end early for the wrong reason. The agent may accept the visible file as authoritative and confidently recommend an ineffective change. A comparison that stops at the first answer rewards that failure. Save the final artifact and evaluate it against the original request, including restrictions on what the agent may change.

## What was happening

Imagine a train timetable printed without platform information. The booklet takes less space. A passenger still needs to find a departure board before boarding. Whether the omission matters depends on whether the passenger is planning a journey at home or standing in the station.

A tool result serves a similar range of decisions. A count may settle a request to check for outstanding work. Selecting a particular job for recovery requires an identity, the state of that job and evidence that the state is current. The same summary can be sufficient for the count and unsafe for recovery. An output limit applied uniformly to both requests ignores their different information needs.

The cost of losing a field depends on where it can be recovered. A local detail read might be inexpensive. An agent may need another inference turn to choose that read, wait for scheduling, run a remote command and incorporate the reply before it can proceed. Each dependency lies on the path to completion. A smaller initial payload buys little when the missing information forces a serial round trip.

Compression also affects the meaning of absence. An empty match list could mean the search completed without a match, the formatter removed all examples or the search stopped before it reached the relevant input. A model that receives identical representations for these cases has no reliable way to choose between stopping and searching again. More instructions about being careful cannot restore the missing distinction.

A later query can describe a new configuration or a job that has already finished. Even returning the full result on demand cannot recover the evidence from the earlier decision unless the system preserves a snapshot. The agent may combine facts from different revisions and spend further calls explaining a contradiction that never existed at any single revision.

## How to tell it is this

1. Choose a task with a known result and a disposable starting state. Write down what a correct answer must establish. In the configuration example, require identification of the effective source, a minimal correction and a passing check.
2. Hold the model tier, tool definitions, input revision, permissions and acceptance rule fixed. Vary only the formatter. Capture a run identifier, a variant name and an ordered stream of event types. Keep raw tool content out of the trace.
3. Find the first place where the next action differs. Inspect the synthetic result before and after formatting. Name the missing fact that would have justified the earlier action. If both views contain it, inspect ordering, labels and ambiguous field names.
4. Count all calls, including reads issued by helpers. Classify a repeated call by purpose. An intentional check after a change serves a different purpose from a read made solely to recover a discarded field.
5. Compare time to first response, elapsed time through acceptance, total calls, rework and final quality for the same fixture. Keep runs that timed out or failed visible. Inspect the results by task family before pooling them.

Use this query on a sanitized export with a row per tool invocation. The example assumes the harness labels the reason for each invocation during review. A repeated operation name alone cannot establish why the call was made.

```pseudo
select run_id, variant, operation, reason, count(*) as calls
from invocations
group by run_id, variant, operation, reason
order by run_id, variant, operation, reason
```

**Common misdiagnoses.** A slow model can delay every turn. Compare queue time and inference time for equivalent turns before attributing a delay to the formatter. A cold index can make the first search unusually expensive. Alternate the starting variant and record cache state. A legitimate verification pass can look like wasted work. Check whether a relevant write occurred between the reads and which acceptance condition the later read settled.

## The fix pattern

Start with the next decision. For each tool, list the outcomes a caller can distinguish and the minimum evidence for each branch. Preserve those fields in a stable envelope. Apply shortening to the remaining detail. If an essential field cannot be returned safely, supply an explicit state that requires a narrower authorized read or human review.

| Question | Keep in the initial response | Detail that can wait |
| --- | --- | --- |
| Did the check run to completion? | Completion state and coverage | Routine progress lines |
| Which source supplied this value? | Origin and revision | Neighboring settings |
| Does the result cover every match? | Completeness flag and scope | Additional examples |
| Can the caller proceed? | Decision and blocking reason | Repeated explanations |
| Can the caller recover omitted evidence? | Authorized snapshot reference and availability | Full diagnostic context |

A useful starting point is a formatter that projects known fields, then adds a bounded sample. The following Python example operates on synthetic, already sanitized data. It preserves the distinction between a complete search and a complete display of the matches returned by that search.

```python
def summarize(result, limit):
    if limit < 0:
        raise ValueError("invalid sample limit")
    matches = result["matches"]
    return {
        "state": result["state"],
        "origin": result["origin"],
        "revision": result["revision"],
        "search_complete": result["complete"],
        "display_complete": len(matches) <= limit,
        "sample": matches[:limit],
    }

fixture = dict(state="failed", origin="override", revision="demo",
               complete=False, matches=["setting"])
short = summarize(fixture, 0)
assert short["origin"] == "override"
assert not short["display_complete"]
assert not short["search_complete"]
```

The empty sample is deliberate. It tests the boundary where a display rule could erase every visible example. A caller can still see that the search ended early and that the formatter withheld a match. In a real schema, distinguish an unknown origin from a missing required field. Reject malformed responses before passing them to the agent.

```mermaid
flowchart TD
  A["Freeze fixture and acceptance rule"] --> B["Run original output"]
  A --> C["Run compact output"]
  B --> D["Grade artifacts without variant names"]
  C --> D
  D --> E{"Quality preserved"}
  E -->|No| F["Restore original formatter"]
  E -->|Yes| G["Compare calls and elapsed time"]
  G --> H["Inspect repeated reads"]
  H --> I["Keep or revise the rule"]
```

Build the comparison at the harness boundary. Start the clock when the request enters the harness. Record the first user-visible response even if it is a progress message. Record the first substantive response separately under a written definition. Stop the completion clock when the acceptance check finishes. Use a monotonic clock within a run. A worker on another host can report its own duration without requiring synchronized wall clocks.

```pseudo
for fixture in suite:
    for variant in balanced_order(fixture):
        workspace = restore_clean_snapshot(fixture)
        trace = run_with_events(workspace, variant)
        grade = evaluate_blind(trace.artifact, fixture.criteria)
        save_summary(fixture.name, variant, trace.durations,
                     trace.call_counts, trace.rework, trace.usage, grade)
```

Repeat each task under both policies. Rotate which variant runs first across repetitions. Keep model context isolated so a later run cannot reuse an earlier explanation. Decide whether the comparison represents a warm service or a cold start. If both matter, keep separate results. A shared cache populated by the original run can make a compact follow-up look unusually cheap.

Count rework at the level of decisions. In the example, changing the wrong file and undoing that change belong to the same failed approach. Label the cause and keep the underlying calls available for audit. A grader should be able to disagree with that label without having to rerun the job. Record abandoned attempts even when the final patch contains no trace of them.

Report token use at both boundaries. Compare the tool payload before and after formatting under the same counting method. Then add up all input and output usage across the assignment, including follow-up turns. If usage is missing, mark it unknown. A byte count can help locate a large payload but cannot settle a claim about billed tokens. Keep elapsed time separate from billed usage because independent calls can overlap.

When quality falls, restore the previous formatter for the affected operation. Reintroduce the omitted field in a narrow variant and replay the failing fixture. If the extra read disappears while the final check still passes, try a case where the field is irrelevant. This distinguishes a decision that needs the field from a broad tendency to ask for more context whenever the format changes.

A detail read needs the same access checks as the original observation. Bind it to the caller and revision. If the snapshot has expired, tell the agent that a fresh observation is required. Returning current data under an old reference makes a compact view difficult to audit. Apply the same redaction to both views and expire retained material according to local policy.

## Prevention checklist

- [ ] Define a passing artifact before changing output length.
- [ ] Restore a clean fixture before every repetition.
- [ ] Alternate which formatter runs first.
- [ ] Capture first response and verified completion separately.
- [ ] Count calls issued by nested helpers.
- [ ] Label recovery reads and deliberate verification reads.
- [ ] Test an empty sample with incomplete search coverage.
- [ ] Request detail after the underlying revision changes.
- [ ] Grade the final artifact without revealing the variant.
- [ ] Roll back a quality regression and replay the failing case.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Shorter output accompanied longer work and more calls | Observed | The operational comparison included rework and first response |
| Preserve origin and coverage in a summary | Generalized | Depends on the next decision |
| Paired replay with blind grading | Generalized | Requires comparable starting states |
| Savings across workloads or model tiers | Not measured | No transferable effect size |

Treat any local settings as reference defaults, not benchmarks. This comparison assumes reproducible fixtures, observable attempts and a quality test independent of the formatter. Open-ended work may require a reviewer who can judge whether the answer actually resolves the request. Keep disagreements visible.

A useful negative control is a task that asks only whether the checker ran. Removing the explanation should leave that decision possible. Contrast it with a task that requires locating the override. If both tasks slow down before any tool response arrives, investigate the shared startup path. The formatter has yet to act at that point.

## Related chapters

- [Chapter 7 — The first screen of tools is a budget](07-tool-list-first-screen-budget.md)
- [Chapter 11 — When logs become a second secret store](11-logs-as-second-secret-store.md)
- [Chapter 16 — Model tier routing with failure cost](16-model-tier-routing.md)
