---
title: "Where memory search crosses a boundary"
chapter: 13
part: "IV"
symptom: "A search sends private note content beyond its intended boundary"
tags: ["memory", "data-protection", "search"]
status: "generalized-from-production"
---

A search request can carry sensitive information in both directions. The query may contain private data, while candidate notes may contain details unrelated to the question. An optional external scoring step creates another boundary that must be checked before either kind of text leaves the local system.

This chapter follows a search from admission through storage, retrieval and external processing. It explains how authority checks, size limits and data loss prevention controls fit together, and how to test the path with synthetic records without revealing real notes.

## The symptom

**Observed.** The memory service had a defined search boundary, request limits and a requirement to check the active authority generation before searching. Notes and outgoing search material needed filtering at different points in their lifecycle. A search could otherwise carry text across a boundary even though the user only requested a result from memory.

Consider the sequence in a synthetic deployment. A worker submits a note. Later, another worker searches for a related topic. A lexical search returns candidate passages, and an optional external service is asked to reorder them. A query that appears harmless can retrieve a passage containing a phone number or an unrelated credential. If the system sends complete passages before applying its outbound policy, the external service receives more than the final answer reveals.

The admission limit and the note limit constrain different resources. In one reference implementation, the search request limit is 16,384 bytes and the note limit is 5,000 entries. These are defaults in the reference implementation, not benchmarks or recommended capacities. A request under the byte limit can still contain data that policy forbids sending elsewhere. A note collection under its entry limit can still include a sensitive value. Size checks make handling bounded, while content checks address a different property.

The service also needs to know whether its authority is current. A copy of a store may remain readable during a handover, but accepting search requests from an obsolete generation can serve stale or improperly scoped data. An authority lookup that fails must have an explicit policy. Treating an unavailable lookup as a successful check silently changes the access boundary.

## What was happening

A search pipeline resembles a sorting room with a mail slot. The room may hold documents needed for internal work. Once a worker pushes a bundle through the slot, the recipient has received the bundle even if the worker later returns only a short summary. The relevant decision is made before the bundle crosses that slot.

Data loss prevention, or DLP, examines text against a policy and transforms or blocks material before a specified boundary. Pattern rules can identify common forms of national identification numbers, payment card numbers, phone numbers, email addresses and secret keys. A mask should remove the matched value from the material passed downstream, not merely cover it in a display. The rules must operate on the actual serialized content that will be sent or stored, including nested fields and any derived text.

Filtering at ingestion reduces what enters the memory store. Filtering at egress covers data that arrived through earlier versions, alternate ingestion paths, imported records and derived snippets. Neither point can assume the other has handled every case. A query itself needs the outbound treatment when an external component receives it. The result set also needs authorization filtering before an optional service sees candidates, otherwise a ranking step can receive documents the requester could never read.

A generation check addresses authority, not content. It confirms that the serving store is operating under the expected write and read authority described by the deployment policy. It does not decide whether each requester can access each note. A complete search needs both a current authority decision and a caller-specific access decision. If the system cannot establish either one, it should stop or return only material that the established policy permits.

Filtering has limits. A recognizer can miss a secret written in an unusual form, and it can mask harmless text that resembles a protected value. Structured data can encode a value across multiple fields. Attachments, embeddings and generated summaries can carry information in forms a plain text rule does not inspect. The design therefore minimizes outbound material as well as masking known patterns. A policy owner must decide which kinds of data can leave and what happens when classification is uncertain.

## How to tell it is this

1. Map the path of a search request, including logging, local retrieval, optional scoring and response assembly. Mark every component that receives query text, candidate text or derived representations. Identify the trust boundary at each transition.
2. Inspect the authority decision immediately before search admission. Record the generation checked and whether it matches the durable authority record. Test the unavailable and stale cases with synthetic state, without exposing live record identifiers.
3. Trace a synthetic note through every supported ingestion path. Include examples that match the configured categories and confirm that the stored form has the required transformation. Test imports and retries as well as the ordinary submission route.
4. Capture the exact outgoing payload at a test receiver. Verify that the query and all candidate fields have passed the outbound policy, that unauthorized candidates are absent and that the receiver sees only fields it needs. Check error and retry paths too.
5. Submit a request at the configured byte boundary and one that exceeds it. Measure encoded bytes rather than character count. Verify that rejection occurs before expensive retrieval or external transmission, and that the response does not echo the submitted content.

This local command checks the byte size of a synthetic request. It does not inspect the contents and should be run against disposable test material.

```bash
LC_ALL=C wc -c < synthetic-request.txt
```

To test the note limit, populate a disposable store up to its configured capacity and attempt a further insertion. Check the documented rejection or eviction policy and confirm that the operation leaves the existing records in a consistent state. The reference value is a configuration fact, while the behavior at a deployment's active limit must be observed in that deployment.

One misdiagnosis is that a filtered final answer proves the pipeline was safe. An earlier scoring request may already have sent full passages. Another is that local retrieval alone proves no external transfer occurred. An optional component can receive candidates after retrieval and before response assembly. A third is that encryption on the transport makes the recipient appropriate. Transport protection and permission to disclose are separate decisions.

## The fix pattern

**Generalized.** Enforce the boundary at admission and again at the point of transmission. Validate the request size, establish current authority, authorize the requester and filter the stored data available to that requester. Apply outbound policy to the exact query and candidate representation that would leave. If policy cannot produce an allowed payload, skip the optional external step or fail according to the documented search contract.

```mermaid
flowchart TD
  A["Receive search request"] --> B["Check size and authority"]
  B --> C["Authorize local retrieval"]
  C --> D["Select permitted candidates"]
  D --> E["Apply outbound policy"]
  E --> F["Send allowed fields"]
  E --> G["Use local results"]
  F --> H["Return permitted results"]
  G --> H
```

The diagram shows a decision, not a promise that every request can use local results. Some applications require a refusal when required checks fail. Make that choice explicit for each failure class. An unavailable authority check, an oversized request and an optional scorer outage are different conditions and may need different client responses.

The following pseudocode illustrates the placement of checks. It omits the implementation of authorization and DLP, which require a deployment-specific policy and tests. The selected query and candidate fields are transformed before serialization for the external receiver.

```pseudo
if encoded_bytes(request) > configured_limit:
    reject request_too_large
if not current_authority(request.expected_generation):
    reject authority_unavailable_or_stale
candidates = retrieve_authorized(request.principal, request.query)
local_result = rank_locally(candidates)
if external_scoring_permitted(request.principal):
    outbound = dlp_transform(select_fields(request.query, candidates))
    if outbound.allowed:
        return score_with_fallback(outbound, local_result)
return local_result
```

| Boundary | Required decision | Evidence to retain |
| --- | --- | --- |
| Request admission | Check encoded size and authority generation | Limit decision and generation check outcome |
| Note ingestion | Apply storage policy before persistence | Rule version and allow or block outcome |
| Local retrieval | Restrict candidates to the caller's access | Authorization decision without note text |
| External scoring | Minimize and transform the actual payload | Destination class, rule version and outcome |
| Response | Return only authorized fields | Result count and failure class where allowed |

A storage filter should cover each supported field, including titles, bodies, metadata and attachments that are indexed or searched. Normalize text consistently before detection, while retaining enough mapping information to apply a replacement to the correct representation. If normalization is ambiguous, block or quarantine according to policy rather than storing both an unfiltered original and a filtered copy by accident. Confirm that indexing uses the permitted representation.

For outgoing requests, select the minimum fields the receiving component needs. Apply the transformation after field selection and before the final serialization that is transmitted. If a later serializer adds metadata, inspect that metadata too. Include the query, identifiers and contextual labels in the review because a label can reveal information even when the passage body is masked. Do not rely on a client library to avoid sending fields that were included in its input object.

If an external step fails, the local result may be returned when policy and the user-facing contract permit it. A fallback should never bypass access checks or substitute an unfiltered payload. Record the failure category and whether local ranking was used, without logging the query or candidate content. If a transformed query changes the meaning of the task, surface the limitation through an appropriate status rather than quietly claiming equivalent search quality.

Review configuration changes with an explicit test set. Include synthetic positive cases, near matches, split fields, already masked values and ordinary text that should remain readable. Compare expected output with the exact bytes sent to a test receiver. A rule that removes every field may prevent disclosure while making retrieval useless. Both the privacy decision and the usability impact need inspection, and neither requires real user data in the test set.

## Prevention checklist

- [ ] Document each component that receives a query or candidate passage.
- [ ] Reject requests above the active encoded byte limit before retrieval.
- [ ] Check the active authority generation before accepting a search.
- [ ] Test stale and unavailable authority decisions with synthetic state.
- [ ] Apply storage DLP to every supported note ingestion path.
- [ ] Filter candidates by requester access before any external scoring.
- [ ] Apply outbound DLP to both the query and selected candidate fields.
- [ ] Capture a synthetic outgoing payload and inspect the exact transmitted bytes.
- [ ] Test masking failures, encoded text and false positive cases.
- [ ] Record rule versions and outcome categories without recording raw content.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Search admission uses an authority generation check | Observed | The reference service defines a check before search. |
| Request and note limits | Reference default | The reference uses 16,384 bytes and 5,000 notes. |
| Filtering at storage and egress covers distinct paths | Generalized | Effectiveness depends on coverage of actual fields and routes. |
| Detection accuracy and search quality | Not measured | No false positive, recall or utility comparison is supplied. |

These are reference defaults, not benchmarks. This chapter does not establish that pattern matching detects every sensitive value, that all external receivers meet a particular policy, or that masking preserves search quality. It assumes an authenticated caller, a trustworthy authority source and an enforceable outbound boundary. The service owner must define treatment for content categories that cannot be classified reliably.

A useful verification exercise runs the complete search path against a disposable store and a controlled receiver. Insert synthetic notes through each route, search with synthetic queries, and compare stored text with the exact outbound payload. Inject an unavailable authority service and an outbound filter error. Check both the client-visible result and the receiver's observations, then inspect logs for accidental copies of test content. Repeat after changes to serialization, storage imports or policy rules.

## Related chapters

- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 12 — Handing over memory write authority](12-memory-authority-handover.md)
- [Chapter 14 — A search deadline and a reranker circuit breaker](14-reranker-circuit-breaker.md)
