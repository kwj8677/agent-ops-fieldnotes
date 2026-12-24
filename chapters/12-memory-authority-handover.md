---
title: "Handing over memory write authority"
chapter: 12
part: "IV"
symptom: "An old writer changes records after a memory store moves"
tags: ["memory", "migration", "write-authority"]
status: "generalized-from-production"
---

Moving a memory store involves more than copying records and changing a destination. A writer that was paused during the move may resume with an old view of the world. If the old store still accepts its request, two stores can each contain legitimate looking changes and neither copy is complete.

This chapter describes a handover with a single write authority, a generation number and evidence of the transition. It also covers how to account for submissions that were accepted, queued or never sent, and how to verify a restored copy before admitting new writes.

## The symptom

**Observed.** A memory migration required checking whether writing had actually moved with the data. A copy could be available at the new location while a previous writer still had a path to submit records under its earlier authority. The migration procedure therefore needed an explicit transition, evidence of the active generation, and separate treatment of pending submissions.

The order of the signals matters. A source store holds records and an application can search them. A replacement is prepared from a copy. A process that had cached the earlier destination wakes after the handover and tries to write. Availability checks alone cannot tell whether this late request has been rejected or whether it created a record on the old side. A search against the new copy can look healthy while missing that record.

Counts provide a useful first check. They cannot establish that the same records exist on both sides. Equal totals can hide an omitted record and an unrelated extra record. A successful write response also needs a defined meaning. If it only means that a client queued a submission, it cannot prove that the active store committed it. Operators need the identity and state of each submission as well as the state of the destination.

A synthetic example is a note captured while a worker has intermittent connectivity. The worker places it in a local outbox and disconnects. During that gap the store moves. When the worker reconnects, it must learn the active generation before retrying. The safe outcome is either a confirmed commit at the active authority or a visible unresolved item. A quiet disappearance and a write accepted by an abandoned store are both failures of the handover contract.

## What was happening

Think of a relay race in which a runner carries a baton. A duplicate baton lets two runners believe they are responsible for the same leg. The record copy is the track, while the authority to accept writes is the baton. Copying the track does not transfer the baton.

A write authority is the store permitted to accept a change for a defined generation. The generation is a monotonically advancing value that identifies the current authority epoch. The destination validates the presented generation against its own durable authority record at commit time. A request carrying an earlier generation is rejected even if it was prepared while that generation was valid. A process-local flag is insufficient because the writer can be paused, restarted or partitioned from the controller.

The transition proof ties the change of authority to the intended old and new owners and their generations. Its form depends on the trust boundary. The essential property is that a store can validate the proof against an authoritative transition record before accepting the new generation. A generation number supplied by an untrusted caller, without that validation, is merely a claim. The handover needs an atomic compare-and-set or an equivalent fencing mechanism that prevents two contenders from advancing the same authority independently.

Sealing and restoring have distinct roles. Sealing stops the source from accepting new writes and records a stable point for export. Restoring constructs a candidate copy at the destination from that sealed state. The candidate must remain unable to accept ordinary writes until the transition is established. If validation fails, it stays a candidate and the recovery procedure follows the authority record rather than guessing from which host responds first.

Submissions have their own lifecycle. A client may have assembled a record but not transmitted it. A transport may have sent it without receiving a response. A store may have accepted it and then lost the response on the way back. These states cannot be merged into a single pending label if retry decisions depend on them. A stable submission identity and a destination lookup let the new authority distinguish a missing record from a committed record whose receipt was lost.

## How to tell it is this

1. Identify the authority record, the current generation and the store that is allowed to commit. Read these from the component that enforces writes, not just from a client configuration file. Record whether the lookup succeeded and when the state was observed.
2. Trace one synthetic submission from creation through any outbox, transport and commit receipt. Compare its stable identifier and generation at each step. If a response is missing, query the authoritative destination for that identifier before trying again.
3. Inspect the source seal, the restoration result and the transition proof. Check that the proof binds the expected source, destination and generation. Test rejection of a request from the old generation against the actual write boundary.
4. Compare distinct record identifiers and content digests at the sealed point. Also compare representative searches with the same query and access rules. Counts alone should be reported separately from identifier and search differences.
5. Review the unsent outbox after the transition. Separate items never transmitted from those with unknown outcomes, then reconcile each group against the active destination. Keep unresolved entries visible until evidence supports their final state.

For a disposable export with one stable identifier per line, a local comparison can expose missing and extra identifiers without printing record contents. Both input files must be created from the same sealed boundary for the result to mean anything.

```bash
LC_ALL=C sort -u source-ids.txt > source-sorted.txt
LC_ALL=C sort -u restored-ids.txt > restored-sorted.txt
comm -3 source-sorted.txt restored-sorted.txt | wc -l
```

A nonzero count calls for investigation. A zero count only establishes agreement on the exported identifier lists. It says nothing about contents, permissions, index readiness or records written after the chosen boundary. Use synthetic material for this exercise and handle the temporary lists as sensitive operational data.

A common misdiagnosis is an indexing delay. A newly built search index can indeed lag the record store, so compare primary record existence before rebuilding anything. Another is a network outage. A failed connection explains a missing receipt but does not reveal whether the destination committed first. A third is ordinary replication lag. That diagnosis is incomplete when both locations accept writes independently under overlapping authority.

## The fix pattern

**Generalized.** Make authority transfer an explicit state transition. Establish a durable source generation, stop new source commits, capture the sealed boundary, restore a candidate and check the copy. Advance the authoritative generation only through a transition that verifies the prior generation and binds the intended destination. Then let clients refresh authority and reconcile their outboxes.

The order of the seal and the snapshot depends on the storage engine. The contract must still establish which writes belong in the sealed snapshot and which submissions need reconciliation. A write admitted before sealing may still be in flight. Either wait for its commit outcome before declaring the seal complete or carry a durable record of its unresolved state into reconciliation. Merely turning off new admissions does not finish work already accepted.

```mermaid
flowchart TD
  A["Active source"] --> B["Seal source writes"]
  B --> C["Restore candidate"]
  C --> D["Compare records and searches"]
  D --> E["Validate transition proof"]
  E --> F["Advance authority generation"]
  F --> G["Reconcile submissions"]
  G --> H["Active destination"]
```

The following sketch describes the transaction boundary rather than a complete storage implementation. The authority record and data write must be checked in the same transaction or protected by an equivalent fence. A check performed long before commit can become stale during a handover.

```pseudo
transaction:
    authority = read_authority_for_update()
    if request.generation != authority.generation:
        reject stale_generation
    if authority.owner != this_store or authority.sealed:
        reject inactive_store
    if already_committed(request.id):
        return prior_receipt(request.id)
    commit_record_and_receipt(request)
```

| State or evidence | Meaning | Next decision |
| --- | --- | --- |
| Source active | Old generation still accepts writes | Continue normal admission until seal begins |
| Source sealed | New source commits are fenced | Export a stable boundary and reconcile in-flight work |
| Candidate restored | Copy exists at destination | Compare data and searches before activation |
| Proof accepted | Authority record names a new generation | Permit writes only at the named destination |
| Unsent submission | Client has not transmitted the item | Refresh authority and submit with stable identity |
| Outcome unknown | A request may already have committed | Query by identity before any retry |

The transition proof should be durable and auditable without embedding note contents. Record the prior and next generation, the intended owners, the sealed boundary identifier and the validation outcome. Restrict who may initiate a transition. Protect the authoritative record from rollback, because restoring an older authority record could otherwise re-enable an obsolete writer even when the data copy is current.

Design recovery before the handover. If restore verification fails before authority advances, the system can remain sealed while the candidate is repaired. If authority has already advanced, recovery must follow a new controlled transition or restore under the current authority. Reopening the old store by flipping a local switch would violate the fence. The exact rollback path depends on how proof and generation are persisted, so rehearse it with a disposable store.

During reconciliation, stable identifiers should refer to the same logical submission across retries. An idempotent commit can return the earlier receipt when a retry has identical content. If the same identity arrives with different content, record a conflict and hold it for review. Silent replacement could erase a valid record. Retain the outbox until receipt lookup and commit accounting have finished, including after a client restart.

Search comparison is also a separate step from copying data. Use a fixed synthetic query set and inspect expected record identities, access filters and empty results. A search mismatch may reflect an unfinished index build rather than a lost record. Conversely, matching sample queries cannot prove that every record was copied. Combine identifier comparison, content integrity checks and representative retrieval tests, and document the boundary each covers.

## Prevention checklist

- [ ] Record the current owner and generation from the authoritative write boundary.
- [ ] Verify that a stale generation is rejected at commit time.
- [ ] Seal the source and account for already admitted writes before export.
- [ ] Restore a candidate without enabling ordinary write admission.
- [ ] Validate a transition proof bound to the intended owners and generations.
- [ ] Compare record identifiers and content digests at the sealed boundary.
- [ ] Run the same synthetic searches against source and restored indexes.
- [ ] Reconcile unsent and unknown-outcome submissions separately.
- [ ] Exercise a client restart with a durable outbox and stable submission identity.
- [ ] Rehearse recovery both before and after authority advances.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| A handover needs a single active writer | Observed | Migration work required checking authority as well as the copied store. |
| Seal and restore use distinct paths | Reference default | This describes the reference implementation structure. |
| Generation and proof reject obsolete writers | Generalized | Enforcement must happen at the commit boundary. |
| Migration error rate or retrieval impact | Not measured | No comparative production result is supplied. |

These are reference defaults, not benchmarks. This chapter does not measure migration duration, data loss rate or search quality. It assumes an authority record with durable conditional updates, a way to fence old writes and a destination that can look up stable submission identities. A store that lacks those properties needs an adapter or a different handover mechanism. Search results can differ during index construction even if the record copy is intact.

To validate an implementation, run a controlled handover with synthetic records, pause a writer before the seal, then release it after authority advances. Confirm the old generation cannot commit, reconcile an unknown response by identity and compare records at the declared boundary. Repeat with a failed restore and a process restart. The exercise establishes the tested behavior for that environment and does not establish resilience to every storage or network failure.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 13 — Where memory search crosses a boundary](13-memory-search-egress-boundary.md)
