---
title: "Browser tab ownership before cleanup"
chapter: 2
part: "I"
symptom: "Cleanup picks a busy tab"
tags: ["browser", "resource-ownership"]
status: "generalized-from-production"
---

A browser cleanup pass has a deceptively difficult decision to make. It can see a tab that has been quiet for a long time. Can it prove that closing the tab will leave every active job intact?

This chapter develops a conservative cleanup process for a shared browser used by authorized workers. It covers how to establish ownership, protect a handoff and withdraw a cleanup decision when the evidence changes. The examples operate on fabricated observations and produce decisions only.

## The symptom

**Observed.** In a shared browser, a tab could look idle while a worker waited for a result or transferred work. A cleanup pass could recognize the address and put that tab in the same group as abandoned work. The evidence that distinguished these cases lived outside the address bar.

The sequence was easy to overlook during resource checks. A worker used a tab. Visible interaction paused. The job still depended on the tab while a result was pending or delivery was underway. A later inventory saw a familiar conversation address and little visible activity. From that inventory alone, a human looking at the proposed closures could reasonably ask which entry was safe to remove. The list lacked the information to answer.

Look for a discrepancy between resource and work records. A cleanup proposal says idle. The work ledger says waiting, transferring or claimed. Another important signal is a read failure followed by a normal looking empty list of claims. That sequence deserves inspection even if every proposed tab happens to be disposable. An observer that loses access to the ledger can produce the most aggressive cleanup plan precisely when it knows the least.

## What was happening

A conversation address works like the address on a building. It gets a visitor to the right place. It says little about who has the keys to a particular room, whether somebody is inside or whether the room is reserved for an incoming guest.

A browser exposes several identities. A profile scopes a collection of browser state. A browser lifetime scopes the meaning of local handles. A tab identifier selects a particular live resource within that scope. A conversation URL identifies content that can be open in several tabs or profiles. A claim identifies the job allowed to use a resource. These identities have different lifetimes and different rules for reuse.

Suppose a worker opens a second view of a document for comparison. Both views show the same address. The original view holds unsaved changes, while the new one is disposable. Grouping by address discards the exact distinction the cleanup process needs. The inverse also happens. A tab can navigate while its owning job still needs it. If cleanup treats a changed address as the end of ownership, an ordinary navigation can remove protection from an active job.

An idle measurement introduces a second kind of ambiguity. The last input timestamp describes an interaction in the past. A long operation can finish without further input. A background tab can hold a result until another process picks it up. Even a perfectly accurate clock gives no direct evidence that the result has been delivered. A handoff lock exists to cover the interval when the producer has finished interacting and the consumer has yet to acknowledge receipt.

Finally, cleanup takes time. Inventory, classification and closure are separate operations. A worker can acquire a claim between them. Repeating the inventory narrows this interval, but a new claim can arrive after the final read. To exclude that race, the allocator and cleanup process need a shared decision about who may change the resource next.

## How to tell it is this

1. Disable mutation in the cleanup process and capture a proposal. Keep the browser open. Record a synthetic handle for each tab and map it locally to the browser lifetime and profile. Avoid copying full conversation addresses into diagnostics.
2. List ownership entries separately. Distinguish a managed tab explicitly released by its owner from a tab that has never appeared in the registry. An unknown resource may belong to a human or a different application.
3. For each candidate, inspect the latest job state and any handoff lock. Check whether the receiving worker acknowledged the result. Look for an outstanding transfer even when the producing job is marked complete.
4. Inspect observation quality. Track whether a probe succeeded, whether its result is current and whether it covered the right profile. Compare a successful empty read with a deliberately failed probe in a disposable environment.
5. Repeat inventory while a fixture changes ownership. Verify that the original proposal loses authority as soon as the resource generation or claim changes. Check the decision log for the exact reason.

Here is a read-only query against a synthetic local inventory. It flags groups where an address cannot select an individual tab. The sample compares an opaque content reference. Real query strings can contain private material.

```pseudo
groups = group observations by profile_ref and content_ref
for group in groups:
    if count(distinct group.tab_ref) > 1:
        emit group.size and distinct group.ownership_states
```

**Common misdiagnoses.** An apparent leak can be a backlog of completed work awaiting acknowledgment. Inspect undelivered results before changing the idle policy. Duplicate titles can be independent views of the same content. Compare live identities and owners. An empty registry can also indicate that a service started in another profile. Check the scope recorded when the tab was created and whether the inventory reader can see a known fixture there.

## The fix pattern

**Generalized.** Give the browser allocator responsibility for recording provenance. At creation, associate a managed tab with its profile, browser generation, resource identifier and owning job. Keep a policy flag indicating whether automatic disposal is allowed. Default that flag to preservation for externally created tabs. A classifier can recognize content without acquiring disposal rights.

Build a plan from a snapshot. Give every decision a reason. Keep the plan read-only so an operator can inspect the whole set before any browser state changes. If the inventory is partial, mark its coverage explicitly. A missing claim field carries different information from a successful lookup that found no claim.

| Observation | Plan | Evidence needed to reconsider |
| --- | --- | --- |
| Unrecognized profile or creator | Preserve | Proven managed origin |
| Activity read failed | Preserve | Fresh successful reading |
| Waiting for an external result | Preserve | Recorded completion and delivery |
| Transfer lock held | Preserve | Acknowledged handoff |
| Released and idle with complete evidence | Candidate | Fresh exclusive reservation |

The following Python example requires explicit values for every safety condition. It treats an omitted field, an error represented by a null value and an unfamiliar status as reasons to preserve. Feed it normalized booleans from a trusted observer. A string that looks like a boolean should fail validation upstream.

```python
def classify(tab):
    required = {
        "managed": True,
        "can_dispose": True,
        "read_complete": True,
        "identity_current": True,
        "idle": True,
        "released": True,
        "claimed": False,
        "in_transfer": False,
        "result_due": False,
    }
    for field, expected in required.items():
        if tab.get(field) is not expected:
            return "preserve", field
    return "candidate", "released"

print(classify({"managed": True, "idle": True}))
```

A proposal should carry the resource identity, the generation of its ownership record and a digest of the relevant observations. Keep it short lived. When an operator reviews a proposal after a delay, show how current observations differ from the earlier ones. A changed page deserves a new decision even if the current view is also idle. Otherwise the operator can approve disposal of a different view than the one inspected.

```mermaid
flowchart TD
  A["Read inventory and claims"] --> B{"Complete and managed"}
  B -->|No| C["Preserve"]
  B -->|Yes| D{"Released and idle"}
  D -->|No| C
  D -->|Yes| E["Propose candidate"]
  E --> F{"Reserve same generation"}
  F -->|No| C
  F -->|Yes| G{"Fresh checks agree"}
  G -->|No| C
  G -->|Yes| H["Request close and confirm absence"]
```

Implement the reservation where normal workers claim tabs. A conditional update moves a released resource into a closing state only if the expected generation still matches and no transfer is active. Starting a transfer must obey the same exclusion rule. Otherwise the handoff lock can appear just after the cleanup reservation and both sides can reasonably believe they own the tab.

```pseudo
reservation = allocator.reserve_closing(plan.identity, plan.revision)
if reservation denied:
    return preserve
fresh = observer.read_under_reservation(reservation)
if fresh.incomplete or fresh.differs or fresh.protected:
    allocator.withdraw_if_current(reservation)
    return preserve
return owner.request_close_and_reconcile(reservation)
```

The last operation has a stronger contract than a generic request to close a handle. The owner checks the reservation at the point of action, targets the original live resource and reports whether that resource disappeared. If a stale handle can select a replacement tab, the adapter needs an additional identity check. When the adapter cannot provide that assurance, restrict it to proposing candidates.

Consider the interval after a close request times out. Releasing the reservation immediately could allow a new job to inherit a tab that is about to disappear. Keep the resource unavailable for reassignment while inspecting the same browser generation. A positive observation that the tab still exists may race an outstanding close. Wait for a definitive action outcome or isolate the resource until the old command can no longer affect it.

A browser restart needs its own path. Retire handles scoped to the departed browser. Restored pages may resemble their predecessors, including a matching address and title. Rebuild ownership through an explicit recovery agreement. Allow workers to claim restored pages only when that agreement identifies the surviving job. A restored page with unknown provenance stays outside automatic cleanup.

Choose the idle policy using observations of real job phases. Separate user interaction, worker activity and outstanding delivery in the proposal. An operator can then see why an apparently quiet tab remains protected. If the preserved set grows, group the reasons. A broken observer calls for repairing observation. A pile of unacknowledged transfers calls for examining the consumer. Shortening the idle window addresses neither failure.

## Prevention checklist

- [ ] Create equal addresses in separate profiles and compare the proposed identities.
- [ ] Mark an externally created tab idle and confirm preservation.
- [ ] Fail the activity read and inspect the recorded reason.
- [ ] Hold a handoff lock through a period without input and verify protection.
- [ ] Leave a result awaiting delivery after worker completion and rerun selection.
- [ ] Change the owner between proposal and reservation and verify rejection.
- [ ] Restart the fixture browser and reject the previous generation's handles.
- [ ] Simulate a lost close reply and block reassignment until reconciliation.
- [ ] Review candidate output for raw addresses and profile details.
- [ ] Verify that a read-only run issues no close commands.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Idle selection could include work in transfer | Observed | The address omitted job state |
| Protection on observation failure | Reference default | Preserve when evidence is incomplete |
| Conditional reservation shared with the allocator | Generalized | Requires participating writers |
| Memory reclaimed and accidental closure rate | Not measured | No before and after comparison |

These are reference defaults, not benchmarks. This approach assumes the operator controls the managed profile and can coordinate its writers. A human can navigate independently of the allocator. For a shared interactive browser, let the human decide about the affected tab if the adapter cannot exclude that interference.

Exercise selection with synthetic records first. Then use disposable pages with distinct visible markers and deliberately identical addresses. Transfer ownership during inspection and compare the original page markers with the survivors. Verify the final browser inventory independently of the cleanup log. A plan that correctly classifies static fixtures leaves the timing of real browser actions untested.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 4 — A small ARM VM as control plane](04-small-arm-vm-control-plane.md)
- [Chapter 9 — The observation to click race](09-observation-to-click-race.md)
