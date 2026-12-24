---
title: "Canonical event ID dedupe"
chapter: 3
part: "I"
symptom: "One turn appears repeatedly in storage"
tags: ["event-identity", "ingestion"]
status: "generalized-from-production"
---

A conversation turn reaches a memory store through several collectors. Each collector can retry after losing a connection. The store needs to recognize a replay while preserving a person who deliberately said the same thing again.

This chapter defines event identity at the source, traces a record through a durable write and shows how to audit a replay independently of the search index. The examples use synthetic turns and a local database.

## The symptom

**Observed.** Several collection paths could read the same conversation. A turn already seen by one reader could arrive again from another. Catching up after an interruption brought older material back through ingestion alongside new events. Counting received records gave a different picture from counting the underlying conversation turns.

A useful reconstruction starts when a session emits an event. A nearby collector sees it and submits it. Another collector reads a synchronized copy later. Each reader can describe exactly where it found the record, yet the paths differ. On restart a collector may also read the end of its previous batch again. From the receiving end these are legitimate deliveries with overlapping content.

The operational question was whether replay would converge on a single stored event. A search result showing repeated text is a clue, but the diagnosis starts further upstream. The same phrase can occur in distinct turns, and a single stored turn can produce multiple search fragments. Check the event table before changing the ranking logic.

## What was happening

Imagine a library receiving copies of the same newspaper through different subscriptions. Each delivery has a distinct shipping label. The edition printed on the paper identifies which issue belongs on the shelf. A library catalog built from shipping labels will grow with each delivery.

A collector's local filename, arrival time and read position describe a delivery. Replication changes these properties while preserving the source event. Hashing the delivery envelope produces a stable identifier for that envelope. When another collector adds its own arrival timestamp, the bytes differ and so does the identifier. The failure comes from choosing fields with the wrong scope.

Content alone has the opposite failure. A user might answer “yes” to unrelated questions in the same session. Deduplicating the text collapses those replies into a single historical record. Adding a normalized source identity, session identity and original sequence lets both survive. A source timestamp can substitute for the sequence only when it identifies a turn unambiguously within that session.

The source means the producer of the event. Several readers of a mirrored transcript must agree on the producer name. If each reader labels itself as the source, every copy occupies a different namespace. Conversely, merging unrelated producers into a shared namespace can fold independent sessions together. Define the mapping as part of the data contract and test it with paired examples.

The other half of the failure involves progress. A collector usually saves the position from which it should resume. Saving it before the destination commits can skip data after a crash. Saving it after the commit leaves a window in which a crash causes another delivery. The latter failure can be resolved by a store that recognizes the event. In the former case, the store may have no evidence that it missed anything.

## How to tell it is this

1. Select a closed interval of source events from a synthetic session. Keep the original ordering and source coordinates. Include a repeated phrase at distinct positions and an identical event carried by different collectors.
2. Project the identity fields at every reader. Compare the serialized bytes before hashing. Look closely at whether the position is an integer in one reader and text in another, or whether a timestamp has lost precision.
3. Count rows and distinct event identifiers in the authoritative event table. Group by the original source coordinates as a separate check. A unique index on a badly chosen identifier can pass the first test and fail the second.
4. Read each collector's saved progress and locate the corresponding successful commit. Identify any gap between the last contiguous accepted event and the saved position.
5. Repeat ingestion from the same starting point in a disposable copy. Compare the complete set of expected identities, stored payload digests and recorded conflicts before and after. Inspect search projections separately.

Use this diagnostic query against a staging table that retains delivery attempts. Each input row holds a canonical position token including its type. Only aggregate counts are returned. Keep such staging data synthetic or tightly restricted.

```pseudo
SELECT source_ref, session_ref, position_ref,
       COUNT(*) AS deliveries,
       COUNT(DISTINCT event_id) AS identities,
       COUNT(DISTINCT payload_digest) AS variants
FROM staged_deliveries
GROUP BY source_ref, session_ref, position_ref
HAVING COUNT(*) > 1
```

Multiple identities for a source position point to inconsistent normalization or a bad source contract. Multiple payload variants under a single identity require an explanation of edits, partial reads or conflicting data. Many deliveries with matching digests and a single identity are expected under replay.

**Common misdiagnoses.** Repeated snippets can come from overlapping chunks in an index. Join the hits back to their parent events. Missing turns can come from filters that exclude certain roles before submission. Inspect the admission decision for the absent position. A seemingly random hash collision often proves to be a coarse timestamp used twice. Compare the identity inputs before investigating the digest function.

## The fix pattern

**Generalized.** Agree on a versioned encoding of the source coordinates. Prefer an immutable producer sequence. Store the type of position in the encoding so a later change to timestamp input cannot silently reinterpret earlier identifiers. Use a fixed field order, a documented text encoding and an unambiguous representation of boundaries. Joining arbitrary strings with a separator breaks when an input itself contains that separator.

In the following Python example the sequence is a nonnegative integer. A fixed array encodes field boundaries. The digest for the payload is separate so a conflict stays visible under the original identity. The in-memory database illustrates uniqueness and comparison. Use persistent storage for a restart exercise.

```python
import hashlib
import json
import sqlite3

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE events (id TEXT PRIMARY KEY, digest TEXT NOT NULL)")

def fingerprint(fields):
    wire = json.dumps(fields, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(wire.encode("utf-8")).hexdigest()

def ingest(source, session, sequence, content):
    if type(sequence) is not int or sequence < 0:
        raise ValueError("invalid sequence")
    identity = fingerprint(["turn", source, session, "sequence", sequence])
    digest = fingerprint([content])
    with db:
        result = db.execute(
            "INSERT INTO events VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
            (identity, digest))
        if result.rowcount:
            return "inserted"
        stored, = db.execute("SELECT digest FROM events WHERE id = ?", (identity,)).fetchone()
        return "replay" if digest == stored else "conflict"

for value in ["ready", "ready", "changed"]:
    print(ingest("producer", "sample", 0, value))
```

The unique constraint decides which insertion wins even when collectors submit concurrently. A reader that checks existence and later writes without a constraint leaves room for concurrent insertions. The losing writer needs to inspect the committed row. If its transaction cannot see the winner under the chosen isolation level, restart the read in a fresh transaction. Treat a database error as unresolved delivery.

Decide what counts as the same payload. A collector may see an unfinished stream while a second reader sees the completed turn. If the source provides a final marker, wait for it or model updates explicitly. Preserve legitimate revisions with their own revision identities and a link to the original event. An unconditional replacement on conflict lets an older partial copy overwrite a newer final record.

| Store response | Meaning | Progress decision |
| --- | --- | --- |
| Committed new row | Source event now durable | Eligible to advance |
| Matching committed row | Previous delivery succeeded | Eligible to advance |
| Different digest | Identity disputed | Hold and record conflict |
| Lost acknowledgment | Commit uncertain | Repeat with same identity |
| Write rejected | Delivery incomplete | Keep previous position |

When a response is lost, the reader can safely submit the same coordinates and payload again under this contract. It still needs a positive acknowledgment before saving progress. For a conflict, retain enough evidence to find the source positions and compare the competing digests. Keep sensitive text outside routine traces. Give conflict reports their own stable identity so replaying a disputed record does not inflate the count of distinct disputes.

```mermaid
flowchart TD
  A["Read source record"] --> B["Compute canonical event ID"]
  B --> C["Commit under unique constraint"]
  C --> D{"New or matching record"}
  D -->|Yes| E["Acknowledge durable success"]
  E --> F["Advance contiguous progress"]
  D -->|No| G["Hold conflicting position"]
  C --> H["Reply lost"]
  H --> A
```

Keep a separate progress record per input stream and source generation. A rotated file can reuse an earlier byte offset. A new generation tells the reader which physical material to inspect. It belongs in the read checkpoint. Include it in the canonical event only if the producer also starts a new event namespace there. Copying the same transcript into a new file usually changes delivery coordinates alone.

For concurrent ingestion, handle out-of-order acknowledgments explicitly. Imagine a batch containing an opening statement, a question and an answer. The opening statement commits. The answer commits while the question is still waiting on a database lock. Saving the answer's position at this point would skip the question during restart. Maintain a contiguous accepted prefix in source order. A gap blocks the saved position even when later rows already exist.

```pseudo
for delivery in source_order:
    outcome = await durable_result(delivery)
    if outcome outside {inserted, matching_replay}:
        stop advancing
    progress.compare_and_advance(stream, generation, expected, delivery.end)
    expected = delivery.end
```

A failed conditional advance requires rereading progress and checking stream ownership. Independent collectors can each have valid progress through their own copies. Sharing a checkpoint across dissimilar offsets makes a successful read on one copy suppress unread data on another.

One reference implementation uses **FTS5 with a trigram tokenizer and optional vectors** (Reference default). Treat these as projections keyed by the event identity. When projection work is asynchronous, commit a durable indexing obligation with the event. A projector can rebuild missing entries after interruption. If the projector blindly appends on every retry, the main table can be correct while search still returns duplicates. Give each indexed fragment a stable identity within its parent revision and retire obsolete fragments on updates.

## Prevention checklist

- [ ] Feed mirrored copies through independent collectors and compare encoded identity bytes.
- [ ] Preserve repeated text at distinct source positions.
- [ ] Reject an ambiguous timestamp when the producer supplies no tie breaker.
- [ ] Race identical submissions against the unique constraint.
- [ ] Change a payload at a fixed position and inspect the conflict record.
- [ ] Disconnect after commit and before acknowledgment, then replay.
- [ ] Block an early record and verify that later success cannot skip it.
- [ ] Rotate a synthetic input and check its saved generation.
- [ ] Compare the complete identity set after repeated ingestion.
- [ ] Rebuild search projections and compare parent identities with storage.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Collection paths overlapped on conversation events | Observed | A single turn could arrive repeatedly |
| FTS5 trigram indexing with optional vectors | Reference default | Search configuration in one implementation |
| Stable coordinates and contiguous progress | Generalized | Depend on reproducible ordering |
| Recovery throughput and retrieval accuracy | Not measured | Require separate workloads |

These are reference defaults, not benchmarks. The design assumes that collectors can recover the same source identity from every copy and that a durable store enforces uniqueness. If the producer exports rounded timestamps and repeated text without a stable order, preserve ambiguous records for investigation. Guessing which occurrences are duplicates can silently remove valid history.

To verify a migration, construct an expected set independently from the source fixture. Compare both set differences, then compare payload digests for the intersection. A missing event and a spurious event can cancel in a total count. Restart the readers with old progress and repeat the comparison. Inspect conflicts and confirm that search resolves each surviving parent after rebuilding. Those checks establish behavior for the chosen fixture. They leave the stability of future producer formats open.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 2 — Browser tab ownership before cleanup](02-browser-tab-ownership-before-cleanup.md)
- [Chapter 4 — A small ARM VM as control plane](04-small-arm-vm-control-plane.md)
