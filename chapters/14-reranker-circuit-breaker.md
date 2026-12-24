---
title: "A search deadline and a reranker circuit breaker"
chapter: 14
part: "IV"
symptom: "Optional scoring delays an otherwise usable search result"
tags: ["search", "latency", "circuit-breaker"]
status: "generalized-from-production"
---

A search system may find useful local matches quickly and then wait for an optional external ranking service. The final answer can miss its deadline even though the information needed for a basic answer was ready. This chapter describes how to make the deadline govern every stage, how to keep a lexical result available, and how to isolate a failing optional service.

The examples use synthetic notes and generic service roles. They describe a design that can be checked with a clock, controlled failures, and recorded stage outcomes. The reference settings are configuration facts, while the design and test procedures are generalized.

## The symptom

**Observed.** Search quality and the availability of an optional external reranker needed separate investigation. A reference implementation had a local search path and an optional external scoring path with its own timeout and failure handling. The existence of local candidates did not itself guarantee a timely final response when downstream work was allowed to outlive the caller's budget.

Consider a synthetic request for a note about a failed release. The local index returns matches. An embedding lookup may add semantic candidates, and a reranker may then reorder a bounded set. If the caller waits for each stage's full independent timeout, the elapsed time is the sum of those waits and local work. A late external reply can arrive after the caller needed an answer. The system may still record a successful provider response while the user has already experienced a deadline miss.

The important signals are the time at which local matches were ready, the time at which the response was sent, and the state of optional requests at both moments. A successful external request is evidence of an external response. It does not establish that the response contributed to the answer within the search deadline. A timeout event also needs a stage name, so that a slow embedding request is distinguishable from a slow reranker or a slow local index.

## What was happening

A relay race cannot finish on time just because each runner has a stopwatch. Each handoff consumes part of the same race clock. A per-stage timeout caps one runner's wait but does not reset the finish line. In the same way, the search request needs one absolute deadline. Before starting any optional stage, the coordinator computes the remaining time from a monotonic clock and accounts for the time needed to assemble and send the response.

**Reference default.** The search budget is 400 ms. The optional reranker has a 1,200 ms timeout, accepts up to 25 candidates, and limits each document to 1,200 characters. These values describe settings in a reference implementation, not benchmarks. The external timeout limits an individual request under a caller that can wait long enough. It is not permission to extend the 400 ms search deadline. A response arriving after that deadline must not change the answer already returned.

The reference circuit-breaker behavior has a further admission condition. It applies when at least 500 ms remain. A request with a total budget of 400 ms can never satisfy that condition after it starts. Therefore, a strict 400 ms path cannot invoke that guarded external reranking operation under this condition. A longer-lived caller can use the separate circuit-breaker policy when its own remaining budget is sufficient. A detached scoring request must not delay the search response, and its result cannot be silently attributed to the completed request. Any later use requires its own freshness and authorization rules.

**Generalized.** Hybrid retrieval combines several sources of evidence. Full-text search supplies lexical matches from a local index. Embeddings can add semantic candidates. Importance and recency can influence ordering when those signals are available and their meaning is defined. A reranker can reorder candidates using additional context. These stages have distinct costs and failure modes. A design that depends on every stage turns an optional improvement into a dependency of basic search availability.

A fallback must also have an explicit quality contract. When embeddings are unavailable or too slow, the coordinator returns lexical matches within the deadline. It should indicate which stages contributed, without exposing private queries or note text in operational logs. If the local index itself cannot produce a result within the budget, the coordinator needs a bounded failure response. Calling an empty or incomplete result a successful hybrid search would hide the actual condition.

## How to tell it is this

1. Record a request identifier, start time, deadline, and completion time using a monotonic clock. Measure each stage from its own start to completion. Retain only operational metadata and avoid recording query text or candidate contents.
2. Identify when the local lexical result became usable. Compare that timestamp with the time the caller received the response. A large gap after local completion points to downstream work, scheduling, or response assembly. It does not by itself identify which one caused the delay.
3. Mark embedding and reranking outcomes separately as completed in time, skipped for insufficient budget, timed out, failed, or completed late. Check whether any late result was applied to a response after its deadline. Also check whether cancellation actually stops work or merely stops waiting.
4. Inspect the deadline propagated to each stage. An independent provider timeout must be capped by the remaining caller budget when the provider lies on the response path. Confirm that queue wait and connection setup count against the same deadline.
5. Exercise the local path while withholding the optional service. Compare the returned candidates and elapsed time with a run where the service is available. Use synthetic notes with known expected matches, and distinguish a slow local index from a downstream wait.
6. Examine breaker state transitions and the reason for each open interval. Confirm that a request rejected by the admission condition does not consume a trial call or turn an otherwise healthy provider into a recorded failure.

The following generic query assumes a synthetic table of timing records. Adapt field names and the time unit to the local store. It emits timing metadata only.

```pseudo
SELECT request_id, stage, outcome, elapsed_ms, remaining_ms
FROM stage_timings
WHERE request_id = 'sample-request'
ORDER BY started_at;
```

A common misdiagnosis is to blame network latency when the request spent most of its budget waiting in an internal queue. Another is to label every lexical fallback an outage. Fallback can be the intended result when an optional stage has too little time. A third is to treat an external success after the deadline as evidence that the user received an improved ranking. Check the response timestamp and stage attribution before drawing that conclusion.

## The fix pattern

Begin with an answerable local path. Build a bounded set of lexical candidates, and make the coordinator able to return those candidates without waiting for an embedding service or a reranker. Apply any local importance or recency signal only when it is already available within the request budget. The result should carry a small description of which retrieval stages actually contributed.

Create an absolute response deadline at admission. Each stage receives the remaining budget and a smaller limit if it has its own cap. Reserve time for serialization and delivery. If the local result is ready and the remaining time cannot cover an optional operation and the response reserve, skip that operation. If an optional task has already begun, stop waiting at the deadline and return the best valid result available. Where supported, cancel the work as well, while treating cancellation as a request rather than proof that the downstream service stopped.

```pseudo
start = monotonic_now()
deadline = start + search_budget
lexical = search_local_index(deadline)
if lexical is unavailable by deadline:
    return bounded_failure()
result = lexical
if embedding_is_ready_before(deadline):
    result = merge_and_score(lexical, embedding_candidates)
remaining = deadline - monotonic_now()
if remaining >= rerank_admission_minimum + response_reserve:
    ranked = try_rerank(result, deadline - response_reserve)
    if ranked arrived before deadline - response_reserve:
        result = ranked
return result with contributing_stages
```

This pseudocode omits scheduling details. A production implementation must ensure that `search_local_index` and response serialization honor their own bounds. The embedding operation can run concurrently with local retrieval if its work is bounded and the local result remains independent. A deadline checked only after a blocking call returns cannot enforce a deadline. The coordinator needs a timer or cancellation boundary capable of releasing the response path while the underlying work continues or stops.

For the reference settings, the admission minimum is 500 ms and the search budget is 400 ms. The condition above therefore rejects reranking on that path even before adding a response reserve. That is the expected decision. Lowering the admission minimum or extending the caller deadline is a policy change and requires a separate latency and quality evaluation. The 1,200 ms provider timeout remains a ceiling for an eligible call, not a guaranteed amount of time that any caller must wait.

```mermaid
flowchart TD
  A["Accept search and set deadline"] --> B["Find local matches"]
  B --> C{"Local result ready"}
  C -->|"No"| D["Return bounded failure"]
  C -->|"Yes"| E["Merge available signals"]
  E --> F{"Enough time for reranking"}
  F -->|"No"| G["Return available result"]
  F -->|"Yes"| H{"Breaker permits call"}
  H -->|"No"| G
  H -->|"Yes"| I["Call with remaining deadline"]
  I --> J{"Result arrived in time"}
  J -->|"Yes"| K["Return reranked result"]
  J -->|"No"| G
```

Use a circuit breaker for repeated failures on eligible calls. It prevents each new request from immediately repeating an operation that is already failing. Model the state explicitly as closed, open, and a controlled trial after the open interval. A successful trial can close the breaker. A failed trial reopens it according to the classified failure. Concurrent trial requests need coordination so that the recovery probe itself does not become a burst.

| Condition | Reference setting | Decision |
| --- | --- | --- |
| General consecutive failures | 30 seconds of cooling | Skip eligible calls while open. |
| Rate limit response (HTTP 429) | 60 seconds of cooling | Record the classification and wait for the interval. |
| Configuration, credential, or balance issue | 600 seconds of cooling | Hold calls and surface the operational reason. |
| Less than 500 ms remains | Admission condition | Skip the guarded operation. |

These are reference defaults, not benchmarks. A breaker is state held by the system that uses it. Decide whether it is local to a process or shared, and test how it behaves across restarts and multiple workers. A local breaker protects a process but can allow multiple workers to probe independently. Shared state needs its own bounded access and availability policy. A failed shared-state lookup must not consume the search deadline indefinitely.

Discard responses that arrive after the deadline and count late completions. Apply masking and authorization to candidate text before external transmission. Reuse a connection pool where the client supports it. **Observed.** Creating a new secure connection added approximately 70 ms in the author's environment. This is an individual observation, not a universal cost. A warm connection still has queueing and service time, and it can fail. Pool size and ownership should be bounded so that recovery traffic does not exhaust local resources. Record connection reuse as a diagnostic attribute without treating it as proof that the complete request will fit the deadline.

## Prevention checklist

- [ ] Set one monotonic deadline at request admission and propagate the remaining budget.
- [ ] Demonstrate that the local lexical path can return without optional services.
- [ ] Record stage outcomes and times without recording query or note content.
- [ ] Test an embedding stall and confirm a lexical response within the budget.
- [ ] Test a reranker reply after the deadline and confirm it cannot alter the response.
- [ ] Verify that a strict 400 ms path skips a call requiring 500 ms of remaining time.
- [ ] Exercise each breaker classification and its configured cooling interval.
- [ ] Limit recovery probes under concurrent eligible requests.
- [ ] Check payload authorization and masking before any external transmission.
- [ ] Measure complete request latency and retrieval quality on the same fixed query set.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Local retrieval and optional reranking require distinct timing observations | Observed | The reference operation exposed separate search and reranking concerns. |
| Search budget, admission threshold, payload caps, and cooling intervals | Reference default | Configuration values in the reference implementation, not benchmarks. |
| Deadline propagation, lexical fallback, and late-result rejection | Generalized | The coordinator and its local index must honor the deadline. |
| Quality and latency gains for another collection | Not measured | Compare fixed queries and expected matches in that environment. |

The author-reported measurement (8-query sample) from 2026-11-28 recorded Top-1 results of 5/8 before reranking and 8/8 after it, warm connection p50 of 456 ms, p95 of 563 ms, and a cost of $0.061 per 1,000 calls. This is a small sample, not a general benchmark. The warm connection latency is for the measured optional scoring path and exceeds the strict 400 ms search budget at both reported percentiles. It does not demonstrate that those reranked results were delivered within that budget.

Relevance, concurrent-load behavior, masking effects, and cancellation after transmission were not measured. Test deadline enforcement under load with synthetic data and evaluate relevance separately. The design assumes a usable local index and a way to return or fail without waiting for optional work. It also assumes the caller can observe whether a result was partial. If the local index is unavailable, a lexical fallback is unavailable too. If all processing shares a saturated executor, a timer alone may not run on time. Establish resource isolation and test the complete delivery path before claiming a deadline guarantee.

## Related chapters

- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 11 — When logs become a second secret store](11-logs-as-second-secret-store.md)
- [Chapter 13 — Where memory search crosses a boundary](13-memory-search-egress-boundary.md)
