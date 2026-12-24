---
title: "A small ARM VM as control plane"
chapter: 4
part: "II"
symptom: "Status queries stall during builds"
tags: ["capacity-planning", "arm", "queues"]
status: "generalized-from-production"
---

A small virtual machine can accept work, route it and tell a disconnected client what happened. Whether it can still answer those questions during a build depends on which processes share the machine.

This chapter shows how to build a resident process budget for an ARM control host, move expensive execution to workers and make a lost client connection recoverable. Start with the cheapest operation an operator needs during a failure, such as reading the status of an existing job.

## The symptom

**Observed.** Running the coordination services on a small always-on host exposed the cost of starting helper processes repeatedly. Even a short request could spend a noticeable interval bringing up a Python process. Resource inspection had to account for resident services as well as transient work launched on demand.

The operating sequence is worth reconstructing. A request reaches a resident service. The service launches a helper, waits for its initialization and collects the result. The process exits. A subsequent request pays for the same initialization again. Looking at the process list between requests can make this path appear nearly free. The requests themselves carry the delay.

**Observed.** The author reported roughly **110 ms** of extra time for a fresh Python process on this path. That is a local observation of startup overhead. It says little about the time spent doing the actual computation on a different machine. It also gives no distribution for end-to-end request latency.

A related diagnostic scenario is a status request that waits behind a build. Use this as a controlled test of the design. Compare admission and lookup while the worker is busy with the same operations while it is idle. Keep the test separate from the startup observation so the investigation can distinguish contention from repeated initialization.

## What was happening

Consider a dispatcher who also has to unload each truck before answering the radio. A short radio call can wait for an entire unloading operation. Making the radio faster has little effect while the dispatcher is occupied.

The control host has a small set of responsibilities that remain necessary during execution. It accepts or rejects new work, persists the decision, routes accepted work, tracks ownership and answers queries. A browser session, compilation or embedding run has a very different resource profile. Its peak memory, temporary processes and disk traffic can vary with the input. If these operations share a pool of execution slots with status reads, they can occupy every slot while the operator is trying to inspect a problem.

CPU utilization alone leaves gaps in the diagnosis. A parent waiting for child processes can hold open sockets, memory and a place in a request pool while consuming little CPU. A large working set can force reclaim before an otherwise cheap allocation succeeds. A process limit can prevent the next helper from starting even while memory remains available. Each resource needs its own inventory.

Process startup also has a fixed component. Loading an interpreter, resolving imports and initializing state happen before useful work begins. Repeating that path for short requests increases the time an admission slot remains occupied. When requests arrive together, multiple copies can be initializing at once. Measuring resident memory at quiet times misses those overlapping lifetimes. Keeping a bounded helper alive trades continuing memory occupancy for less initialization on each call.

There is a separate ownership problem with client connections. A client can disconnect while its request is in flight. If the only reference to accepted work lives in the connection handler, a reconnecting client has to guess whether to resubmit. That guess adds load just when the host is already slow. Persisted job identity removes the need to start another execution merely to discover what happened.

## How to tell it is this

1. Identify the host responsible for admission and the host running the heavy command. Trace a synthetic request from acceptance to result. Mark each process creation and each wait for another service.
2. Capture resident sizes, parent relationships and process counts during quiet operation. Repeat during startup and under representative load. On Linux these commands omit command arguments, which can carry private inputs.

```bash
ps -eo pid,ppid,rss,comm --sort=-rss | head
ps -e -o pid= | wc -l
cat /proc/pressure/memory
cat /proc/pressure/cpu
```

3. Match short-lived children to their parents using launch and exit events. A periodic sample can miss every helper. Compare elapsed time before the helper signals readiness with time spent processing the request.
4. Inspect the queue's oldest waiting item, counts by state and rejection reasons. Compare the worker's claim time with the control host's acceptance time. Prefer intervals measured by a common clock when hosts disagree.
5. Submit a disposable operation, disconnect after durable acceptance and query it again from a fresh client. Verify that the query returns the same job and that the worker received no additional assignment.
6. Move the synthetic heavy operation off the control host. Repeat the status read with the same inputs and arrival pattern. Record what happened to queue age as well as the time needed to read a job.

**Common misdiagnoses.** Slow replies often get attributed to the network. Compare a local read on the host with the remote round trip while the same work is running. Another diagnosis is that the ARM instruction set makes the workload unsuitable. Separate cold initialization from steady execution and check whether the worker is running native binaries. Finally, an apparently small process list may hide a saturated worker pool. Inspect outstanding requests and admission slots alongside resident processes.

## The fix pattern

**Reference default.** The reference layout used an always-on ARM VM in the **4 vCPU, 24 GB** class available under a free allocation. That describes the operating envelope of the example. Check your actual resource limits inside the service boundary. A container or service manager can impose tighter quotas than the host inventory suggests.

Build a budget from the bottom up. Record the normal resident set size (RSS) of each long-lived service, the largest value seen during the chosen exercise and the maximum number of copies allowed. Add transient startup overlap. Reserve room for the operating system, filesystem activity and a recovery path that can still inspect the system when admission closes. Keep the source of each estimate with the budget.

| Component | Budget input | Action when constrained |
| --- | --- | --- |
| Router and job lookup | Resident RSS and reserved request slots | Keep existing job reads available |
| Queue and state store | Pending entries and durable bytes | Refuse excess admission explicitly |
| Resident helper | Process count and peak working set | Bound concurrent calls |
| Execution worker | Job class and available capacity | Defer assignment until claimed |
| Recovery tools | Space for inspection and repair | Preserve headroom during load |

RSS can count shared pages in several processes. Treat a sum as a planning estimate and compare it with memory charged to the whole service group. Check for children in a different group before attributing a discrepancy to shared pages. Track the maximum number of processes separately. A helper that forks its own children can fit a memory budget while exhausting the process allowance.

```mermaid
flowchart TD
  A["Client"] --> B["Control host"]
  B --> C["Durable jobs and bounded queue"]
  C --> D["Build worker"]
  C --> E["Browser worker"]
  C --> F["Embedding worker"]
  D --> G["Result receipts"]
  E --> G
  F --> G
  G --> C
  B --> H["Resident helper"]
  I["Reconnected client"] --> B
```

**Generalized.** Store the request and its dispatch obligation in the same transaction. Give a returning client a stable reference scoped to its authorized work. If the initial response disappears, let it look up the request using the same submission identity. The existing job should be discoverable even when the queue is full. Otherwise an overloaded system can report rejection for an operation it already accepted.

```pseudo
transaction:
    previous = jobs.find(scope, submission_ref)
    if previous exists:
        require previous.digest equals requested_digest
        return previous.reference
    if capacity.reserve(job_class) fails:
        return busy
    job = jobs.create(scope, submission_ref, requested_digest)
    queue.append(job.reference, job_class)
after commit:
    return job.reference
```

The reservation and queue write must share a consistent capacity decision. A check against an approximate length followed by an unrelated insertion can overfill the queue during a burst. Define whether the limit covers waiting work, running work or both. Release each reservation at the corresponding transition. A cancellation and a completion arriving together must release the same reservation only once.

Use workers for browsers, builds and embedding computation. Route by required capability and available capacity. Workers can fetch large inputs directly from controlled storage and return a compact receipt with a result reference. Passing a complete build archive through the router turns the router into a data transfer service and changes the budget. Check whether artifact transfers compete with state reads even when CPU work has moved away.

A worker claim should include a generation. When a worker loses contact, the server can show that the last report is stale. Decide separately whether reassignment is safe. A disconnected worker might still finish and submit an effect. Reject obsolete result updates at the store and reconcile external changes before another attempt. A client that closes its connection has simply stopped observing. Require a distinct authorized request for cancellation.

For small recurring Python operations, compare a bounded resident service with repeated launches. Initialize common data at startup and keep request state local to the call. Clear temporary objects on errors. Put a deadline on the wait for a helper slot, expose readiness separately from process existence and give the supervisor a way to replace a wedged helper. A resident process that retains every prior input can eventually cost more memory than the launches it replaced.

```pseudo
if request.kind is status:
    return store.read_authorized(request.reference)
if helper.has_capacity and request.is_small:
    return helper.call_with_deadline(request)
return admit_for_worker_or_report_busy(request)
```

Select limits using a workload that includes interrupted workers. A queue can look healthy under steady arrivals while growing without bound during a worker outage. Stop a disposable worker, continue submitting synthetic jobs and observe the admission decision. Restore the worker and check whether old items can progress while new requests arrive. Keep a route to inspect and cancel queued work throughout the exercise.

## Prevention checklist

- [ ] Inventory resident RSS for every control service and its children.
- [ ] Compare summed RSS with memory charged to the service group.
- [ ] Record peak process count during concurrent helper initialization.
- [ ] Define a waiting queue limit and exercise the full response.
- [ ] Reserve capacity for reading existing jobs while admission is saturated.
- [ ] Confirm that heavy executables start on the assigned worker.
- [ ] Disconnect after acceptance and retrieve the original job from another client.
- [ ] Reject a completion from an obsolete worker generation.
- [ ] Compare repeated launches with warm calls on identical synthetic inputs.
- [ ] Inspect resident memory after repeated helper failures and recovery.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Starting a fresh Python process added roughly 110 ms | Observed | Local startup cost on the reported path |
| ARM host with 4 vCPU and 24 GB class memory | Reference default | Configuration used for the example |
| Bounded admission and independent workers | Generalized | Need durable coordination and capacity accounting |
| Sustainable job rate and savings from offloading | Not measured | Depend on workload and transport |

These are reference defaults, not benchmarks. A free allocation describes the author's provisioning context. Availability and cost elsewhere are unverified. The design assumes workers can reach the state service and that job records outlive the client. A control host with a single local disk still needs a recovery plan for loss of that disk.

Run the same fixture with cold processes, warm helpers and an unavailable worker. Record admission delay, status read delay, peak memory, process count and oldest waiting age separately. Inspect the final job ledger for missing or repeated effects. A fast status response can coexist with an execution backlog. Include both observations when deciding whether the host fits the workload.

## Related chapters

- [Chapter 3 — Canonical event ID dedupe](03-canonical-event-id-dedupe.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
- [Chapter 6 — systemd drop-ins, symlink cycles and stale units](06-systemd-dropins-symlink-cycles.md)
