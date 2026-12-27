---
title: "Quarantine a regressed approval by digest"
chapter: 21
part: "V"
symptom: "An approved candidate fails again after restart"
tags: ["approval", "parity", "quarantine"]
status: "synthetic-case"
---

A read service has a trusted baseline and an optional shortcut. An approval allows a particular version of the shortcut to be tried. When that version throws an error or disagrees with the baseline, the service returns the baseline answer and records a veto for the exact version. A fresh process reads the same veto before choosing a path.

The example is a catalog query over a fixed snapshot of colored rows. The baseline scans the rows for amber entries. The candidate supplies their positions from a prepared list. The example makes it possible to inspect the entire selection decision, including the marker that survives between runs.

## The symptom

In the fixture, the baseline returns positions zero and two. One approved candidate returns zero and one. Both positions exist, and both answers have the same length. A check that counts the rows would accept the wrong result. Another approved candidate refers to a position outside the snapshot, which raises an error before comparison.

Now imagine recording the decision only in memory. The service can return the correct result on the first failure, and the next process can still attempt the same candidate again. The baseline answer is visible on both runs. To distinguish successful quarantine from repeated fallback, inspect the reason for each decision. The first run should discover a mismatch or error. A later run of the same approved version should read the recorded veto without evaluating the candidate.

The inverse symptom is also possible. Every candidate starts returning the baseline, including a distinct approved version that agrees with it. A shared disable flag would explain this result. Compare the marker set with the digest of each candidate. A marker that names a family or a mutable label is too broad to explain which exact artifact was refused.

An ineligible candidate offers a separate control. An expired approval or an absent approval should leave the baseline in service without adding a marker. No candidate ran in either case, so neither observation supplies evidence of a regression. Keeping those states distinct prevents an ordinary renewal from appearing to clear a failure.

## What was happening

Picture a checklist that approves a particular insert for a printed catalog. The insert maps relevant entries to page positions. An inspector discovers that one approved insert points to the wrong page. The catalog remains usable by scanning it, and the inspector records the refusal against that insert. The next inspector can distinguish the refused insert from a revised one, even if both bear the same title.

There are two decisions in the software version. An approval grants eligibility for specified bytes under a particular read contract and for a bounded time. A veto records that those bytes failed an attempted read under that contract. For a digest with both records, the veto wins. Extending the expiry of the same approval changes when it is valid and leaves the earlier failure evidence in force.

The catalog fixture receives the candidate as text and hashes its exact encoded bytes. It parses the same text if the candidate is eligible. A candidate with different text has a different identity, and it still needs a matching approval. The synthetic snapshot and interpretation rules are fixed. In a service where either can change, define how approval binds the artifact to the relevant input scope and comparison contract. Comparing the same positions in two different snapshots could classify an ordinary snapshot change as a regression.

Equality also needs a clear boundary. The fixture uses ordered integer positions because order and membership are part of its answer. A different read may require normalized records or an explicit ordering rule. Include every field that changes the consumer's decision. If the consumer treats two results as equivalent after normalization, document that transformation and test it separately from candidate selection.

## How to tell it is this

1. Establish the baseline independently. Identify the input snapshot and the observable result. For the catalog, count alone is insufficient. Inspect the returned positions and their order.
2. Record eligibility at the decision point. Pair the actual artifact digest with the approval digest and expiration decision. For a controlled run, fix the time so a restart test isolates the persistence behavior.
3. Exercise a candidate that returns a valid-looking disagreement and a candidate that raises a controlled error. For each, inspect both the selected answer and the single persisted identity. A correct answer proves that fallback ran. The recorded identity establishes which candidate is vetoed.
4. Run a fresh process against the same state and artifact. Keep the approval eligible. Inspect the veto reason again. Renew approval for the same bytes and repeat. A veto should still win.
5. Exercise a distinct candidate with its own matching approval. Confirm that it can return a result after agreement and that the earlier veto remains. Run a request at the expiry boundary and one without approval, and verify that neither creates a new veto.

A result that differs only in fields outside the contract calls for a comparison review. If both computations use different snapshots, repeat the exercise against a fixed snapshot before attributing the discrepancy to the candidate. If the fresh process sees an empty state directory, confirm that it opened the same store. A different directory and a missing marker in the original directory are different failures.

The proposed diagnosis is disproved when the exact veto is present and lookup reports it before the candidate could run. If the caller still sees the wrong answer, inspect where the response was chosen or cached downstream. If a different approved digest is blocked, trace its own eligibility and marker lookup before attributing the decision to the original failure. Return a small reason code in the fixture so these cases remain distinguishable even when all baseline responses look alike.

## The fix pattern

Give the baseline ownership of the fallback result. Determine candidate eligibility from the exact artifact identity and the expiry before interpreting the candidate. Consult persistent veto state next. Compare results on the same read input when the candidate runs, then return the candidate only on agreement. On an error or mismatch, record that digest before returning the already available baseline answer.

```pseudo
answer = compute_baseline(snapshot)
version = digest(artifact_bytes)
if approval is absent, expired, or for different bytes:
    return answer
if veto_store.contains(version):
    return answer
attempt = evaluate(artifact_bytes, snapshot)
if attempt succeeded and equivalent(attempt.result, answer):
    return attempt.result
veto_store.record(version)
return answer
```

```mermaid
flowchart TD
  A["Compute baseline"] --> B{"Exact approval is current?"}
  B -->|No| F["Return baseline"]
  B -->|Yes| C{"Digest vetoed?"}
  C -->|Yes| F
  C -->|No| D{"Candidate agrees?"}
  D -->|Yes| E["Return candidate result"]
  D -->|Error or mismatch| G["Persist veto for this digest"]
  G --> F
```

| Decision point | Outcome | Marker change |
| --- | --- | --- |
| No valid approval for these bytes | Baseline with ineligible reason | None |
| Current approval and an existing veto | Baseline with veto reason | None |
| Current approval and exact agreement | Candidate result | None |
| Current approval and disagreement or error | Baseline after the marker is recorded | Add the exact digest |

The [fixture implementation](../fixtures/approved-candidate.mjs) uses a temporary state directory provided by the [test driver](../fixtures/approved-candidate.test.mjs). A directory named for the digest is the entire veto record. There is no marker body that a fresh process must parse. The test driver starts a separate process for each decision, provides synthetic input on standard input and inspects both standard output and directory entries. It removes its temporary state when the test ends.

A fresh read may fail even when a candidate worked on every earlier fixture. Record the reason for the current decision independently of the record that originally allowed the candidate. Keep the digest stable through reapproval. Keep the veto in a store that lives independently of the process and the approval's expiry. Clearing a marker is a separate policy decision, and the fixture provides no operation to clear one.

The fixture serializes its calls and assumes the state directory is available. If the lookup or marker write raises an error, the fixture exits before publishing a decision. This keeps a failed write from being mistaken for recorded quarantine. A service that promises availability during storage failures needs a separately verified policy that keeps candidate selection closed while preserving independent access to the baseline. Check that every reader follows that policy before relying on the veto across more than one process at a time. The ordinary restart test establishes visibility of an acknowledged write to a later process. Power loss, store replication, and simultaneous decisions require separate exercises.

### 30-second demo

Run from the repository root with Node 22.

```bash
node --test --test-reporter=spec fixtures/approved-candidate.test.mjs
```

Look for the matching candidate, the mismatch and error tests that start fresh processes, and the test that keeps a second approval eligible. The remaining cases exercise missing approval, equal-time expiry, a different approval digest, and an invalid expiry value. The fixture has a fixed comparison time and synthetic read-only input. Its only writes are temporary directory entries for the tests. The command requires no packages to be installed.

## Prevention checklist

- [ ] Define the baseline result and the exact fields used for comparison.
- [ ] Tie eligibility to the bytes that will actually be evaluated.
- [ ] Include the snapshot and comparison contract in the scope of approval.
- [ ] Check expiry at a defined decision point.
- [ ] Read the exact veto before evaluating an eligible candidate.
- [ ] Record the veto before acknowledging a fallback as quarantined.
- [ ] Test a fresh process using the same state and a renewed approval.
- [ ] Confirm that a separately approved digest remains eligible.
- [ ] Exercise missing and expired approvals without creating veto records.
- [ ] Define how baseline service behaves when veto storage is unavailable.

## Verification and limits

The demonstration verifies the decision and state transitions for three synthetic catalog rows. Run `npm test` to check the chapter inventory and navigation as well as the fixture. The two restart tests deliberately renew the approval so baseline selection cannot be explained by expiry. Each also compares the marker set with the expected digest. The separate approval test runs a valid candidate while the previous marker is still present and then checks the veto again.

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Agreement, mismatch, error and approval handling | Generalized | The local fixture checks complete output and exact marker contents for the selected inputs. |
| A veto remains visible after a process exits | Generalized | The same temporary state is passed to later processes with an eligible approval. |
| Safety under simultaneous evaluation or loss of storage | Not measured | Requires coordinated selection and a storage failure exercise in the intended environment. |
| Benefit from using a prepared result | Not measured | The fixture computes the baseline on every request to check agreement. It measures no latency or resource gain. |

The model assumes a trusted approval record, a trusted baseline and a stable input scope. It exercises neither approval issuance nor changes to the authority that issues approvals. It also supplies no proof that any candidate agrees on every possible read. The check covers the particular answer under comparison. If both paths share a mistaken interpretation of the input, agreement can still be wrong. Validate the baseline against known answers independently when adapting the pattern.

## Related chapters

- [Chapter 8 — How long does an approval ticket live?](08-approval-ticket-lifetime.md)
- [Chapter 14 — A search deadline and a reranker circuit breaker](14-reranker-circuit-breaker.md)
- [Chapter 16 — Model tier routing with failure cost](16-model-tier-routing.md)
