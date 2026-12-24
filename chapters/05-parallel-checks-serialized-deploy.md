---
title: "Parallel checks, serialized deploy"
chapter: 5
part: "II"
symptom: "An older release lands last"
tags: ["deployment", "concurrency"]
status: "generalized-from-production"
---

The latest change passed review. The build is green and the deployment job reports success. A request to the running service still reports an earlier revision. Where did the order change?

This chapter traces a release from the revision that passed checks to the revision answering requests. It explains why checks can overlap, where deployment needs exclusive access and which target to read again after waiting for that access.

## The symptom

**Observed.** During delivery, an older revision could reach the service after a newer change. The checks had their own completion order. The running version was the signal that exposed the discrepancy. Looking only at the green indicators for an individual change left the relative ordering of releases unclear.

Use this generalized timeline to reconstruct the failure. An earlier change starts a build and waits on a slow check. A later change starts its own checks, completes them and reaches the deployment step. The service begins answering with the later revision. The earlier check finally finishes. Its job still has a valid result for the earlier source and proceeds to install that build. The service now answers with the earlier revision again.

All of the individual results in this sequence can be accurate. The earlier build passed its own tests. The later deployment succeeded when it ran. The final installation also completed. The contradiction appears when the operator asks which revision the service should run now and compares it with the latest revision actually serving traffic.

Preserve the order of target changes, verification completions, deployment starts, activation and service reads. Sorting by pipeline creation time hides the inversion. Sorting by finish time alone can hide a delayed verification request that observed a different release.

## What was happening

Picture a print shop receiving corrected editions of a manual. Each edition goes to a proofreader. If the printer always prints the last proof returned, an older manual can replace an approved correction. Giving the shop a single printer prevents simultaneous printing. The operator still needs to check the current edition before starting the press.

Build and test jobs are usually functions of a specific input. They can run in parallel when their working directories, fixtures and outputs are isolated. Deployment changes a shared destination. Its correctness depends on the current destination policy in addition to the properties of the artifact. A passing test result remains meaningful for its input even if that input has lost eligibility for release.

Three identities matter here. The checked revision identifies the source used to generate the artifact. The desired revision identifies what the release authority currently intends to run. The observed revision identifies what a live process reports. At different points in a rollout these values may differ legitimately. A useful release record explains when the differences were allowed and when the service had to converge.

A deployment lock answers whether another publisher can mutate the destination at the same time. The order in which waiting jobs acquire a lock can depend on runtime scheduling. Even a strictly ordered waiting list reflects when jobs became ready. A slow older build can join after the newer build has finished. Serialization alone preserves that mistaken ordering.

Reading the target too early causes a more subtle failure. A job can pass an eligibility check, wait for another publisher and then use its cached decision after the target changes. The longer the wait, the older its evidence becomes. Move the read into the exclusive section and perform it immediately before the irreversible switch. When the desired revision can change independently during activation, the destination may also need a conditional update.

## How to tell it is this

1. Choose an environment and a single deployment destination. Collect the expected revision from its release authority. Establish whether that authority follows a branch, a promoted artifact or an explicit rollback instruction.
2. For each competing job, record its source SHA, artifact digest, check result and the time it became eligible. Identify the exact revision that the check suite used. A merge preview can differ from the eventual branch tip.
3. Inspect the concurrency group for every publishing path. Compare automated delivery, manual recovery and scheduled reconciliation. Look for groups keyed by run identity that accidentally grant independent locks on the same service.
4. Read the current target from the authoritative source. For a branch-driven example, this shell command reads a configured repository reference without changing the checkout. Treat an error or missing match as a failed read.

```bash
git ls-remote --exit-code origin refs/heads/main
```

5. Read the revision reported by each serving instance. Compare those responses with the activation records. Use a direct status endpoint that returns a build identity and avoids cached content. Check whether old processes still receive requests during a rolling replacement.
6. Sort the records by activation within the destination. Look for an activation of an earlier target after a later one was already serving. Check for an intentional rollback decision between those events.

**Common misdiagnoses.** A stale cache can show an old response even when every origin serves the new revision. Compare a direct instance read with a routed request. A mutable artifact label can also point to the wrong build. Compare the selected digest with the one produced by verification. A mixed fleet can produce alternating version responses without a new deployment. Read each instance separately and inspect routing membership before blaming ordering.

## The fix pattern

**Reference default.** The reference approach runs independent checks in parallel and allows a single deployment at a time for a shared target. It reads the target SHA again before deployment and checks the service version afterward. The following design makes those checks explicit for a destination that tracks its latest approved revision.

Bind every check to an immutable candidate. Use a clean workspace per candidate and record the source SHA with the resulting artifact digest. Tests that exercise a packaged binary should report which artifact they used. When a packaging step runs after tests, document how it consumes the verified source. Rebuilding from a moving branch inside the deployment job breaks that association.

| Evidence | Read from | Decision it supports |
| --- | --- | --- |
| Candidate SHA | Checked source tree | Which revision entered verification |
| Artifact digest | Immutable build record | Which bytes can be installed |
| Desired SHA | Release authority inside the lock | Whether this candidate is eligible |
| Active revision | Running service | Which version handles work |
| Rollout status | Instance inventory | Whether required coverage was reached |

Use a stable concurrency group representing the destination. Independent environments can have independent groups if they never overlap in the resource they mutate. A common schema, a shared routing table or a shared release directory can invalidate that assumption. Draw the set of writable resources for each publisher before choosing the group key. A group named after the commit grants different commits permission to write concurrently.

```mermaid
flowchart TD
  A["Pin candidate SHA"] --> B["Tests"]
  A --> C["Lint"]
  A --> D["Build artifact"]
  B --> E["Require matching checks"]
  C --> E
  D --> E
  E --> F["Acquire destination lock"]
  F --> G["Read desired SHA again"]
  G --> H{"Candidate still desired"}
  H -->|No| I["Record superseded"]
  H -->|Yes| J["Activate pinned artifact"]
  J --> K["Verify running revision"]
  I --> L["Release lock"]
  K --> L
```

Keep expensive preparation outside the lock when it can be isolated. Fetch the artifact into a private staging area and verify its digest. If staging changes the active directory or a shared pointer, it already counts as publication and needs protection. Acquire exclusive access before any shared mutation. Resolve the target through a fresh lookup that distinguishes failure from a valid response.

```pseudo
require checks.passed_for(candidate.sha)
artifact = stage_and_verify(candidate.digest)
with exclusive_access(destination):
    intent = authority.read_current(destination)
    if intent.unavailable:
        return blocked
    if candidate.sha differs from intent.sha:
        return superseded
    result = activate_if_current(artifact, intent.generation)
    if result.uncertain:
        return hold_for_reconciliation
    require result.applied
    return verify_serving_instances(destination, candidate.sha)
```

The generation in this proposed variant protects against a change of intent during the switch. It is useful when a release authority can atomically compare an expected generation and change the active pointer. A branch read followed by a remote command lacks that atomicity. In that environment, record both reads around activation, detect any intervening change and ensure the latest eligible revision has a reconciliation run. Document the interval during which the old version may remain visible.

Handle superseded jobs explicitly. A job that yielded to a newer target can finish with a recorded skip reason. Its release record should identify the candidate it declined to activate. If no job remains for the current desired target, arrange a fresh verification run for that target. Some schedulers replace waiting jobs when new work arrives. Correctness should survive losing a waiting job.

Verification needs a destination contract. For a single process, wait until it is ready and read the revision compiled into the running artifact. Reading a file replaced by the installer can report new bytes while an old process keeps serving from memory. For a rolling pool, enumerate the members expected to receive traffic, compare their revisions and check which members were drained. A successful response from a single healthy instance leaves the rest of the pool unresolved.

```pseudo
members = routing.active_members(destination)
if members.empty or members.incomplete:
    return unverified
for member in members:
    status = member.read_live_version()
    if status.unavailable or status.revision differs from expected:
        return unverified
return verified_for_membership(members.generation)
```

If membership changes during the sweep, repeat against a coherent view or report which generation was checked. Treat a health check that passes on an old version as evidence of availability only. If activation times out, persist the unresolved operation at the destination gate before allowing another writer. Releasing a scheduler lock cannot stop an already submitted command from completing later.

An intentional rollback fits the same model. Make the selected earlier artifact the new desired target through the release process. Issue a fresh authorization for that change and verify its running version. A rule that always favors the newest commit by timestamp blocks deliberate recovery and can mishandle unrelated branches. The current release decision settles which artifact belongs in service.

## Prevention checklist

- [ ] Save the exact checked SHA with each required check result.
- [ ] Compare the staged artifact digest with the immutable build record.
- [ ] Confirm that all publishers of a destination share its concurrency group.
- [ ] Delay an earlier check until a later candidate has activated.
- [ ] Change the target while a publisher waits and inspect its decision.
- [ ] Fail the authoritative read and verify that activation stays blocked.
- [ ] Replace the installed files while an old process runs and inspect its live version.
- [ ] Route a request to a stale member and verify that coverage checks detect it.
- [ ] Interrupt activation and inspect the gate before admitting a replacement.
- [ ] Exercise a deliberate rollback with a fresh release decision.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| An older change could arrive after a newer release | Observed | Activation order exposed the problem |
| Parallel checks and a single publisher per target | Reference default | Deployment policy in the reference setup |
| Generation comparison during activation | Generalized | Requires support at the destination |
| Change in release speed or incident rate | Not measured | No controlled comparison |

These are reference defaults, not benchmarks. The pattern assumes a readable release authority, a reliable mapping from revision to artifact and an independent way to inspect running code. A destination with asynchronous publication needs a way to settle outstanding operations after the scheduling job ends.

For a disposable rehearsal, hold an earlier candidate just before it requests access. Let the newer candidate finish verification and activation. Release the older job and inspect the destination's write history as well as its final state. A final read alone can miss a temporary regression repaired by another run. Repeat with the target lookup unavailable and with an explicit rollback. Record each decision alongside the revision actually observed by a client.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 4 — A small ARM VM as control plane](04-small-arm-vm-control-plane.md)
- [Chapter 6 — systemd drop-ins, symlink cycles and stale units](06-systemd-dropins-symlink-cycles.md)
