---
title: "The first screen of tools is a budget"
chapter: 7
part: "III"
symptom: "A registered tool is hard to find"
tags: ["tool-discovery", "authorization"]
status: "generalized-from-production"
---

A developer sees a tool in the registration code. A model asked to do the corresponding work keeps choosing a longer route. Before changing the prompt, find out which choices the client actually received and which of them the server would allow.

The first screen in this chapter means the portion of a tool list available at the point of selection. It can be a visible menu or a limited slice of model input. You will build an inventory that accounts for filtering and order, then test execution authority independently.

## The symptom

**Observed.** A tool was recognizable in the registration paths while discovery depended on the active profile. Inspecting the registry yielded names that a particular client could miss. A separate inspection of server contracts exposed another distinction. Tools absent from the normal list still needed an explicit permission decision if a request reached the handler directly.

The sequence behind the diagnosis starts with a source inventory. A maintainer locates a handler and concludes that the agent should be able to select it. The registration path applies a default exclusion and a profile filter. The surviving entries are ordered before presentation. A client can then present a smaller working set. The maintainer and the agent have been reasoning from different lists.

In the reference review, the running service's full list response was unavailable. The configuration was enough to calculate an expected inventory. Actual presentation remained unverified. This distinction matters during an incident. If a client has cached an earlier list, editing a filter based on source counts alone can change the wrong layer.

The other symptom is a policy question. A tool that disappears when a profile changes may still have a callable server route. An operator needs to know what happens to a direct request from a caller lacking the required permission. A screenshot of the shorter list cannot answer that question.

## What was happening

Think of a library catalog arranged by subject. A book can exist in the building, appear late in the catalog and require permission to borrow. Moving the entry onto the opening page helps discovery. The circulation desk still has to check the reader's borrowing rights.

The registration inventory describes potential capabilities. Default exclusions and profile rules produce a visible set for a particular configuration. Sorting turns that set into an ordered list. A client can further shorten descriptions, defer loading or present a subset based on the current task. The consumer makes its choice from the resulting representation. Each transformation can remove information that was present in the preceding stage.

Counting entries catches a missing registration but misses a reorder. A newly promoted group can push an existing tool out of the portion a client initially supplies. Description changes can have a similar effect if the client limits text volume. A long description near the front can consume room formerly occupied by later entries. The impact depends on how the client constructs its input. Measure the actual boundary before attributing a failed choice to position.

A count also misses a semantic change. Suppose a read tool and a write tool both begin with the same generic description. A client that clips the remainder can remove the phrase distinguishing observation from mutation. The names stay stable and the number of visible tools stays constant. The decision now requires information the consumer can no longer see. Comparing description fingerprints helps locate that change.

Execution has different inputs. A server receives a caller identity, an operation and arguments naming a resource. A visibility filter might have run earlier under another profile. A caller can hold an old catalog while its permissions change. The server must decide using the authenticated caller and current policy at invocation. Even perfect list filtering cannot express whether a particular request targets an authorized resource.

## How to tell it is this

1. Enumerate candidate registrations from the entry point that constructs the service. Exclude helper modules that never join this entry point. Record a generic build reference so later comparisons use the same version.
2. Resolve the actual profile and default exclusions. Compare sets by registered name. Check for names in the filter that have no candidate, aliases that refer to the same handler and exclusions that overlap.
3. Read the advertised inventory through the supported list operation under a controlled profile. Follow any continuation until the service says the list is complete. Keep a failure distinct from an empty response.
4. Inspect the portion the client presents at selection time using a synthetic session. Compare names, positions and description digests with the advertised sequence. Check a freshly initialized client as well as a reused one.
5. In a disposable harness, submit a restricted operation to a recording stub under a caller without permission. Check the denial and the stub's invocation count. Repeat with a permitted caller against an out-of-scope resource.
6. Separate time spent obtaining the catalog from time spent executing a tool. Inspect whether the selected operation entered validation, authorization or the handler before it timed out.

The following query describes a comparison using sanitized inventories. A missing live capture must produce an incomplete result. Without that guard an unavailable service looks like a mass removal.

```pseudo
require snapshot.complete and baseline.complete
for name in union(snapshot.names, baseline.names):
    before = baseline.entry(name)
    after = snapshot.entry(name)
    if before absent or after absent:
        report membership_change(name)
    else if before.position differs from after.position:
        report order_change(name)
    if both present and before.description_hash differs from after.description_hash:
        report wording_change(name)
```

**Common misdiagnoses.** Poor selection can look like an instruction-following failure when the expected tool never reached the client. Inspect the delivered input. A hidden entry can be mistaken for a denied operation. Exercise the server's policy path with a harmless stub. A timeout can be interpreted as a missing tool when dispatch already succeeded. Look for an invocation receipt and reconcile the result before issuing another request.

## The fix pattern

**Reference default.** One reference implementation had **73 registration candidates**, **one default exclusion** and **30 additional names hidden by an active profile**. Applying those exclusions as distinct matches gives approximately **42 visible tools**. This is a configuration estimate. The actual response of a running instance was not measured in that inspection.

Compute the union of exclusions and intersect it with the candidate set. A name present in both exclusion lists should remove an entry only once. An obsolete spelling should surface as an unmatched rule. If candidates depend on available adapters or startup options, build the candidate set under the same conditions used by the service. Include those conditions in the comparison as generic capability flags.

| Inventory stage | Record | Question answered |
| --- | --- | --- |
| Candidates | Unique registration names | What could this entry point provide? |
| Filtered profile | Matched and unmatched exclusions | What should this profile see? |
| Advertised list | Position and description digest | What did the server return? |
| Initial client input | Ordered visible slice | What could the agent select immediately? |
| Execution policy | Permission decision for a scoped request | What may the caller run? |

The following Python example fingerprints an already ordered inventory. Pass a sequence captured in presentation order. Sorting it again by name would erase the evidence of a priority change. The example hashes public descriptions only and rejects duplicate names so the comparison cannot hide an overwritten entry.

```python
from hashlib import sha256

def inventory(entries):
    seen = set()
    rows = []
    for position, (name, description) in enumerate(entries):
        if name in seen:
            raise ValueError("duplicate registration")
        seen.add(name)
        digest = sha256(description.encode("utf-8")).hexdigest()
        rows.append((position, name, digest))
    return rows

print(inventory([("inspect", "Read job state"), ("stop", "Cancel a job")]))
```

Keep a snapshot per build and profile. Compare added and removed names before comparing positions. Inserting an entry near the front moves many unrelated tools. Compare the relative order of common entries to distinguish that shift from a deliberate reorder. A change in description digest deserves a review of the actual public wording in the source. A digest indicates difference without explaining whether the new wording helps selection.

```mermaid
flowchart TD
  A["Candidate registrations"] --> B["Apply visibility rules"]
  B --> C["Order and fingerprint descriptions"]
  C --> D["Client selection"]
  D --> E["Server invocation"]
  F["Direct request"] --> E
  E --> G{"Caller and target allowed"}
  G -->|No| H["Record denial"]
  G -->|Yes| I["Validate operation arguments"]
  I --> J["Run bounded handler"]
```

**Generalized.** Spend the first screen on operations the current workflow can use. Put the distinguishing verb and target early in the description. For example, “Read the current job state” and “Request cancellation of a running job” remain distinguishable when a client shortens later details. Explain whether the operation changes persistent state. Give recovery reads enough visibility that a worker facing an uncertain outcome can look up the earlier request.

Use a small set of synthetic decisions to examine the first screen. Present a job with a missing response, a request for a new operation and a request to stop existing work. Record the first tool selected, whether a lookup was possible and whether the final result satisfied the request. Keep the input, tool implementations and permissions fixed when testing a wording change. A rise in selection frequency can hide a rise in incorrect writes.

**Reference default.** The reference server checked an allowlist for **14 restricted contracts among 28 contracts**. That inventory has its own denominator. It describes a contract group within the service. The profile inventory counts registrations across the entry point. Joining these lists by name reveals whether a restricted operation appears in a given profile. Subtracting restricted contracts from visible tools would mix unrelated decisions.

Resolve the caller from trusted server context. Normalize aliases to a known contract before consulting the allowlist. Use a bounded parser to identify the requested resource and validate its scope. Reject unknown operations and missing authority before invoking a handler. The sketch assumes validation itself has no external effects and that the server owns the contract catalog.

```pseudo
contract = catalog.resolve(request.operation)
if contract absent:
    return reject
caller = authenticated_context.principal
if policy.denies(caller, contract):
    return deny
arguments = contract.validate(request.input)
if arguments.invalid:
    return validation_failure
if policy.denies_target(caller, contract, arguments.target):
    return deny
audit(contract.name, contract.known_argument_names_present(arguments))
return run_with_deadline(contract, arguments)
```

Log only approved argument names. Unknown argument names can themselves contain user data, so intersect with the schema before emitting field names. Keep raw values, parsed values and exception messages containing inputs out of the audit record. Record a reason category for denials and distinguish validation errors from handler failures. This lets an operator explain a refusal without reconstructing submitted content.

**Reference default.** Ordinary calls use an **8-second** timeout and designated long operations use **65 seconds**. Select the class from the server contract. Letting callers declare any request long can defeat the capacity policy. When a timeout ends the caller's wait, inspect whether execution was canceled or only the response was abandoned. A long-running write can complete later. Expose a way to retrieve the outcome using the original operation reference.

## Prevention checklist

- [ ] Count unique registration candidates for the active service entry point.
- [ ] Compare matched exclusions with the union of configured filters.
- [ ] Capture a complete advertised list for each test profile.
- [ ] Preserve presentation order when computing description fingerprints.
- [ ] Inspect the client's initial input for the expected recovery operation.
- [ ] Test a wording change with the same synthetic decisions.
- [ ] Send a hidden restricted operation to a stub under a denied caller.
- [ ] Verify that a permitted caller cannot act outside the authorized resource scope.
- [ ] Inspect audit output for argument values and unknown field names.
- [ ] Exercise ordinary and long call deadlines with delayed handlers.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Registration and profile visibility diverged | Observed | Inspection exposed separate filtering stages |
| 73 candidates with one default and 30 profile exclusions | Reference default | About 42 expected after filtering |
| 14 restricted contracts among 28 and waits of 8 or 65 seconds | Reference default | Server policy and timeout classes |
| Ordered client comparisons and scoped stub calls | Generalized | Require a complete capture and a controlled caller |
| Live visible count and change in selection accuracy | Not measured | Configuration alone cannot establish either |

These are reference defaults, not benchmarks. The design assumes control over the registry, the invocation boundary and a way to observe the client's effective input. When a client hides its internal selection process, report the advertised order and leave actual first-screen exposure unresolved.

For a local exercise, change only an exclusion and capture the new inventory. Restore it, then move an entry without changing its description. Finally edit the description in place. The comparison should distinguish membership, order and wording. Run the permission fixtures after each change and inspect the stub for unintended calls. A stable denial across the visibility changes tests whether execution policy depends on presentation.

## Related chapters

- [Chapter 1 — Unknown outcome after reboot](01-unknown-outcome-after-reboot.md)
- [Chapter 2 — Browser tab ownership before cleanup](02-browser-tab-ownership-before-cleanup.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
