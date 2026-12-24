# Chapter template

Copy the following body into a numbered English chapter. Replace sample metadata and links with the actual chapter identity and neighbors. Aim for 1,600–2,600 words, roughly 11–18 KB. Use the [evidence rules](verification-levels.md).

````markdown
---
title: "Which record decides the outcome?"
chapter: 1
part: "I"
symptom: "A worker exits with an open request"
tags: ["recovery", "evidence"]
status: "generalized-from-production"
---

Explain the decision the reader will learn to make in one or two paragraphs.

## The symptom

Reconstruct the observed order of signals and name the missing evidence.

## What was happening

Use an analogy, then trace the mechanism to the failed assumption.

## How to tell it is this

1. Locate the relevant state.
2. Contrast independent observations.

```bash
wc -l receipts.ndjson
```

Explain how to rule out two or three common misdiagnoses.

## The fix pattern

Describe the invariant and provide one to three dependency-free examples, including this decision sketch if appropriate.

```pseudo
if evidence is incomplete:
    hold the request
```

```mermaid
flowchart TD
  A["Read receipt"] --> B["Compare result"]
```

| Signal | Decision |
| --- | --- |
| Missing evidence | Hold |

## Prevention checklist

- [ ] Identify the authority.
- [ ] Capture the intended target.
- [ ] Test an interrupted write.
- [ ] Simulate a missing response.
- [ ] Check a conflicting result.
- [ ] Inspect redacted output.
- [ ] Verify recovery on restart.
- [ ] Reconcile the final state.

## Verification and limits

State the prerequisites, untested outcomes and scope. These are reference defaults, not benchmarks.

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Sequence | Observed | Give the actual signal. |
| Limit | Reference default | Name the unit. |
| Remedy | Generalized | State its assumptions. |
| Improvement | Not measured | Identify the missing comparison. |

## Related chapters

- [Chapter 2 — Browser tab ownership before cleanup](../chapters/02-browser-tab-ownership-before-cleanup.md)
- [Chapter 3 — Canonical event ID dedupe](../chapters/03-canonical-event-id-dedupe.md)
````
