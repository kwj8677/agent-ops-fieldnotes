---
title: "Remote job queue cancellation and expiry"
chapter: 20
part: "V"
symptom: "A frame arrives after its job was cancelled"
tags: ["queue", "cancellation", "expiry"]
status: "generalized-from-production"
---

A client cancels a remote task and clears its display. A delayed response then arrives and the old frame appears again. This chapter follows a request through admission, execution, cancellation and display expiry. It shows how independent job and frame states prevent a late result from becoming current evidence.

## The symptom

**Observed.** A remote job system has to handle duplicate requests and late screen data alongside cancellation and expiry. A cancellation can be acknowledged while an already running worker or transport still holds a response. The next message can arrive after the requester has moved on. If the receiver treats the message as the current result solely because it arrived last, an obsolete frame can replace the intended display.

Consider a generalized sequence. A client submits a request to a bounded queue. A worker claims it and begins execution. The client times out or cancels and switches to a later request. The server records the cancellation, but a frame captured earlier is still in transit. It arrives after the display is cleared. A client that accepts every frame paints the old image. The job's cancellation record and the displayed image now tell different stories.

Another sequence begins with a temporary disconnection. The client does not receive the submission receipt and sends the same request again. If the queue assigns a fresh job every time, both copies may execute. Deduplicating a displayed response does not undo a repeated external action. Conversely, suppressing a duplicate submission does not ensure a retained frame was discarded when its display lifetime ended. Each boundary needs its own evidence.

The evidence needed to diagnose this problem includes the request identity, execution generation, worker claim, cancellation decision, completion receipt and frame lifetime. Order records by the server state changes and by the client acceptance decisions. A network arrival timestamp alone cannot establish which task was current when a frame was produced.

## What was happening

Imagine a courier carrying a photograph of a room. The recipient cancels the appointment, but the courier already left. The photograph can still arrive. Clearing the recipient's table does not stop the courier, and calling off the courier does not erase a copy already placed on the table. Both actions require their own acknowledgement.

A remote task crosses several independent boundaries. A queue accepts a request. A worker may claim it and start work. A cancellation message asks the system to stop or suppress further work. A transport delivers results. A display retains and eventually disposes of frames. Each boundary can progress while another is delayed. The word `cancelled` is ambiguous unless the contract states whether it means an admission was withdrawn, a stop was requested, the worker confirmed termination or further output was rejected.

Timeouts introduce uncertainty. The client may stop waiting while a worker continues. A server may time out an execution after the underlying operation has already produced an effect. A request for cancellation is evidence of intent, not proof that the effect did not happen. A terminal state must reflect the known outcome. For work with external effects, inspect the target or retain an unresolved state before retrying. Starting a new request with a different identity can bypass deduplication and repeat the same effect.

Request identity handles repetition of the same submission. A generation identifies the current incarnation of an interaction or display. They serve different roles. A frame should carry both the request identity and the generation assigned when it was produced. The receiver accepts it only if both still match the active request and the frame has not expired. Incrementing or replacing the active generation invalidates old messages even when transport delivery cannot be recalled.

These checks must be applied where state changes. A gateway that verifies identity and then forwards a message asynchronously can still race with cancellation between the check and the write. The final state update or display acceptance must compare against the current generation atomically, or use a lock that makes the comparison and update one operation. The same principle applies when a worker tries to publish a completion after the job has reached a terminal state.

## How to tell it is this

1. Select one request and reconstruct its admission, claim, start, cancellation and completion records. Keep the request identifier, job identity, generation and transition time. Avoid storing raw prompts or frame content in the diagnostic record.
2. Determine the cancellation contract. Identify whether the response means `cancel_requested`, `worker_stopped` or a terminal result. Check whether a queued job and a running job follow different transitions. Verify that a late worker completion has an explicit disposition.
3. Compare the frame capture time, receipt time, expiry and accepted generation. A frame may have been captured before cancellation and received afterward. Look for an acceptance decision made after the active generation changed.
4. Inspect the queue and retained history through a read-only status interface. In a disposable fixture whose records have already been sanitized, this command helps compare request and state fields.

```bash
cut -d, -f1,2,3,4 queue-events.csv
```

5. Submit a duplicate with the same request identifier and the same payload digest. Verify that it resolves to the existing job and does not create another execution. Submit the same identity with a different digest and verify that the server reports a conflict.
6. Delay a frame in a test transport. Cancel the request, change the active generation and then release the frame. Check both that the client rejects it and that the frame retention store no longer serves it after expiry.

**Common misdiagnoses.** A slow worker can return after a client timeout without any duplicate execution. Compare job identities and claims. A stale image can also come from a display cache even when the server rejected a late frame. Inspect both the server's publication record and the client's rendering decision. An expired frame may disappear while its job continues normally. Check the independent job state before assuming that display expiry stopped execution.

## The fix pattern

**Reference default.** One reference implementation uses a waiting capacity of 8, a history capacity of 512, a task limit of 20 seconds and a frame retention period of 45 seconds. Each is a default in the reference implementation, not a benchmark. The limits govern different resources. A full waiting queue should return an explicit admission result. A history bound governs retained records. An execution deadline and a frame expiry govern different clocks.

| Boundary | State or identifier | Acceptance condition |
| --- | --- | --- |
| Admission | Request identity and payload digest | New request or matching prior request |
| Claim | Job identity and worker lease | One current owner under the queue contract |
| Cancellation | Job state and cancellation receipt | Valid transition recorded before acknowledgement |
| Completion | Job identity and execution generation | Current nonterminal execution may publish |
| Display | Request identity, generation and frame expiry | Frame still belongs to the active display |
| Retention | Frame identity and expiry | Retrieval denied after the retention deadline |

At admission, establish an idempotency scope and persist the request identity with a digest of the meaningful payload. A matching repeat returns the existing job and its current status. A conflicting repeat returns a conflict. The identity claim and queue insertion must be atomic, otherwise concurrent repeats can both observe an absent entry. Retain the mapping for a documented period that covers the client's retry window. When old history is evicted, explain whether an expired identity can be submitted again.

An execution deadline should use a monotonic clock within a process. Persist enough information for restart recovery, since a process-local clock does not survive a restart by itself. If a worker loses its lease or the deadline passes, prevent it from publishing a normal success under an obsolete execution generation. A worker may still need time to stop. Report `cancel_requested` or `timed_out` according to the contract and record confirmation separately when available.

```mermaid
flowchart TD
  A["Submit request"] --> B{"Identity exists"}
  B -->|Yes| C["Return existing job or conflict"]
  B -->|No| D["Admit if capacity available"]
  D --> E["Worker claims generation"]
  E --> F{"Cancellation requested"}
  F -->|Yes| G["Record cancellation intent"]
  F -->|No| H["Run until completion or deadline"]
  G --> I["Invalidate display generation"]
  H --> J["Compare generation at publish"]
  I --> K["Reject obsolete frames"]
  J --> K
  K --> L["Expire retained frames"]
```

A cancellation request should be safe to repeat. If the job is still waiting, remove it from eligibility and record the terminal result as a single state transition. If it is running, record the request, signal the current owner and block future publications from the invalidated generation. If a result has already been committed, return the actual state. Do not rewrite a completed result as if it never happened. Define how the client can obtain the final state after disconnecting.

```pseudo
cancel(job_id, expected_generation):
    transaction:
        job = load_for_update(job_id)
        if job.generation != expected_generation:
            return stale_request
        if job.is_terminal:
            return job.state
        job.cancel_requested = true
        job.display_generation = next_generation()
        if job.state == queued:
            job.state = cancelled
        save(job)
    notify_owner_if_running(job_id)
    return recorded_cancellation_state(job_id)
```

The pseudocode separates a durable state change from signaling a worker. A notification can be lost after the transaction commits. The worker should also consult the durable cancellation state at safe checkpoints. Repeated notifications must not create new work. If the operation cannot be interrupted safely, the system should expose that limitation and reject stale output while it reconciles any side effect.

Treat frame disposal independently from job cancellation. Store the expiry with the frame and enforce it at retrieval time, even if a periodic cleanup process is delayed. Cleanup can remove the stored bytes later. A discard acknowledgement should mean the documented storage and cache obligations have been met, or identify the remaining scope. If a client has already received a frame, a server cannot prove that all copies have disappeared. Design the client to clear its own display and invalidate its generation.

```pseudo
accept_frame(frame, active, now):
    if frame.request_id != active.request_id:
        return rejected
    if frame.generation != active.generation:
        return rejected
    if now >= frame.expires_at:
        return expired
    return render_if_still_current(frame, active.generation)
```

The last operation must recheck the active generation at the point of rendering. A user can cancel between receipt and rendering. For a distributed implementation, use a server-issued deadline with an explicit clock policy. A client clock can drift, so the server must enforce retention independently. A client-side timer helps clear a screen but cannot prove server-side deletion.

Bounded history also changes recovery. If a job record is evicted before a client asks about a lost receipt, the service must return an explicit unknown or expired status. It must not infer that the job never ran. Keep a separate durable effect record where external outcomes must be reconciled. Document queue admission behavior during overload, and test that rejection does not create a hidden job.

Rehearse races with a controlled transport and disposable worker. Pause at each transition, cancel or expire the relevant state, and then release the paused message. Inspect both the stored records and what the client actually displays. Repeat across a service restart and with simultaneous identical submissions. A correct final display alone can hide a transient stale frame, so capture acceptance decisions throughout the test.

## Prevention checklist

- [ ] Define the scope and retention of request identities.
- [ ] Atomically claim a request identity and insert its job.
- [ ] Reject a repeated identity with a different payload digest.
- [ ] Test full queue admission and inspect the resulting job count.
- [ ] Record cancellation intent and worker termination separately.
- [ ] Delay a result until after cancellation and inspect its disposition.
- [ ] Compare request identity and generation at the point of rendering.
- [ ] Enforce frame expiry on retrieval and test delayed cleanup.
- [ ] Restart during a running task and reconcile its outcome.
- [ ] Verify job cancellation and frame discard independently.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Duplicate requests and delayed frames need separate handling | Observed | The remote queue and display have independent lifetimes |
| Queue, history, task and frame settings | Reference default | Values describe one implementation only |
| Identity and generation checks at state changes | Generalized | Requires atomic comparison at the relevant boundary |
| Reduction in duplicate effects or stale displays | Not measured | No production comparison is available |

These are reference defaults, not benchmarks. Applying the pattern requires a durable admission record, a defined identity scope, an authoritative generation and an observable cancellation contract. The sample decisions omit implementation-specific storage and transport details. They do not prove that a worker has stopped or that an external effect was reversed.

The task and frame limits are distinct. A retained frame can outlive the job that produced it unless the display policy invalidates it earlier. A task can continue after its last frame expires. Test each behavior against the local policy, including clock drift, process restarts and a client that disconnects before receiving acknowledgement. No latency or resource-saving outcome has been measured here.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 9 — The observation to click race](09-observation-to-click-race.md)
- [Chapter 18 — The multi-agent wake loop](18-multi-agent-wake-loop.md)
