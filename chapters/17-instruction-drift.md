---
title: "Instruction drift"
chapter: 17
part: "V"
symptom: "Agents follow conflicting rules"
tags: ["instructions", "configuration"]
status: "generalized-from-production"
---

An agent can follow the instructions it received and still behave differently from its peers. When each runtime keeps a separate copy, an intended correction may reach only one of them. Later regeneration can remove a local correction without leaving an obvious explanation.

This chapter describes how to make the common rules traceable across runtime adapters. It covers a drift report, a reproducible generation step and checks that connect deployed instructions to the source revision that produced them.

## The symptom

**Observed.** Common guidance was distributed across multiple agent instructions. Copies could diverge as rules changed and runtime-specific additions accumulated. An operator comparing behavior had to determine which text each agent actually received and whether a later synchronization would preserve an independent edit.

Consider a generalized sequence. A shared rule changes after an incident. One runtime receives the new wording, while a second keeps an earlier copy. A third file gets a local edit that makes sense for its engine but is mixed into the common section. An agent launched from the first runtime follows the new rule. Another agent uses the old one. Both can report that they followed their configured instructions.

The discrepancy may appear only under a particular task. Normal responses can look consistent even while a missing stop condition or different authority boundary waits in the background. Checking the repository alone can miss a stale installed file. Checking the installed file alone can miss a newer canonical rule that has yet to be distributed. The useful evidence is the pair of contents, their provenance and the runtime actually selected for the task.

A generated file is also a tempting place for an urgent repair. If its next build overwrites the repair, a successful synchronization may make behavior regress. A local edit can carry an intentional emergency exception, an accidental change or both. The operator needs to see it before replacing the file.

## What was happening

Think of several branches of a workshop using copies of the same safety instructions. A local manager marks one copy in pencil. A later print run replaces it with a version from headquarters. The printer has done its job, yet the local mark has disappeared. Unless the workshop recorded the origin and meaning of the mark, nobody can tell whether the loss matters.

A runtime consumes bytes from a particular file or assembled prompt. It does not automatically know that a similarly named source file is authoritative. Copying text creates independent mutable state. Each copy has its own edit history and delivery path. An instruction can therefore be current in one location and obsolete in another without a failed process or malformed file.

A shared source and adapters solve different problems. The source holds rules meant to apply consistently. An adapter describes the translation and additions needed by a particular runtime. Both are inputs to generation. The output should identify those inputs and the generator version. An output hash identifies bytes, while an input hash helps establish which source and adapter produced them. A hash alone does not say that a rule is correct or that the agent actually consumed the file.

Order matters because conflicting instructions can be assembled from several locations. If a runtime reads the generated common block followed by a local addition, the local addition might change the intended meaning. Record the complete assembly order and test conflicts, including case and formatting differences where the runtime treats them as equivalent. A byte comparison catches changed files. Behavioral tests probe whether the assembled instructions preserve required decisions.

## How to tell it is this

1. Select a task where the agents made different decisions. Preserve the task input, observed result and runtime identity. Avoid copying private task content into the investigation record.
2. Identify the exact instruction files loaded for each run. Include source, adapter, generated output, installation target and any task specific additions. Confirm the loading order using the runtime configuration or a diagnostic mode.
3. Compare the actual installed bytes with a fresh generation in an isolated directory. Run the real generator with pinned inputs. Do not overwrite either version during this inspection.
4. Compare file hashes as an initial signal. The following example compares two local files. A mismatch needs a content review, and a match covers only these files.

```bash
sha256sum shared-rules.md installed-rules.md
diff -u shared-rules.md installed-rules.md
```

5. Read provenance embedded in the installed output. Check source revision, adapter revision and generator version against the recorded build. A missing provenance record is an unknown origin, even if the visible text seems familiar.
6. Inspect changes made since the last successful generation. Ask whether each difference belongs in the common source, an adapter or an intentionally local policy. Preserve the existing copy before running any write operation.
7. Run the same synthetic decision cases through each assembled instruction set. Include a case where the differing rule should change the result. Store expected decisions separately from the files being generated.

**Common misdiagnoses.** A model may produce variable responses under identical instructions. Repeat a controlled case and compare the assembled inputs before attributing every difference to drift. A runtime can load a stale installation even when the repository copies match. Inspect the process configuration and effective input. A task specific instruction can legitimately alter behavior, so identify its scope and precedence before treating it as an unauthorized edit.

## The fix pattern

**Generalized.** Keep one reviewed source for common instructions. Put runtime-specific syntax, installation details and additions in named adapters. Generate each deliverable deterministically from a declared set of inputs. Record a manifest beside each output containing source identity, adapter identity, generator version and output hash.

The source needs an owner and an explicit update path. A rule belongs in the shared source when it is intended to constrain every participating agent. A runtime-specific instruction belongs in its adapter when it describes that runtime's capabilities or assembly convention. A local exception needs a named scope, an owner and an expiry or review condition. These decisions prevent a temporary edit from becoming an undocumented permanent rule.

| Artifact | Purpose | Evidence to retain |
| --- | --- | --- |
| Shared source | Common rules | Revision and content hash |
| Runtime adapter | Runtime-specific mapping | Revision and declared scope |
| Generated output | Input delivered to an agent | Output hash and generator version |
| Installed input | Bytes selected at launch | Location, hash and load order |
| Drift report | Differences requiring review | Compared revisions and disposition |

A generator should produce the same bytes from the same declared inputs. Normalize line endings and encoding deliberately. Avoid timestamps in the generated body unless they are fixed build inputs. A changing timestamp obscures meaningful differences and turns every regeneration into apparent drift. Keep the build manifest stable enough to compare, while retaining build time in a separate record when useful.

```mermaid
flowchart TD
  A["Shared rules"] --> C["Generate in staging"]
  B["Runtime adapter"] --> C
  D["Generator version"] --> C
  C --> E["Compare with installed output"]
  E --> F{"Differences found"}
  F -->|Yes| G["Review drift"]
  G --> H["Update source or adapter"]
  H --> C
  F -->|No| I["Verify assembled input"]
  I --> J["Install and record manifest"]
```

Run comparison before publishing. If the installed output differs from the last known generated version, show the difference and stop automatic replacement until the change has a disposition. A useful report distinguishes expected changes caused by new source inputs from independent edits to an existing output. Keep the previous manifest or baseline to make that distinction. A comparison against only the latest source cannot explain where a local change originated.

```pseudo
baseline = read_last_manifest(runtime)
installed = read_installed(runtime)
staged = generate(shared_source, adapter, generator_version)
if hash(installed) differs from baseline.output_hash:
    report_local_drift(installed, baseline, staged)
    stop_for_review
verify_required_rules(staged)
install_atomically(staged)
record_manifest(staged, shared_source, adapter, generator_version)
verify_loaded_input(runtime, hash(staged))
```

The sketch assumes a reliable baseline. If it is missing, label the output untracked and inspect it before establishing one. A generated header is a useful clue but can be edited along with the file. Retain the manifest in a controlled location and compare it with the actual bytes. If installation can race with a launch, use an atomic replacement and ensure that a launch sees one complete version. An agent already running may retain the older input until its next session. Record that boundary rather than declaring the whole fleet synchronized immediately.

Test the mapping in several layers. A reproducibility test regenerates twice from the same inputs and compares bytes. A synchronization test changes a shared fixture and checks that every intended output changes. An adapter test confirms that runtime-only instructions remain scoped to their target. A conflict test assembles all inputs and checks that a local addition cannot silently negate a mandatory common rule. A drift test modifies a generated fixture and verifies that publication stops with a readable difference.

Text assertions have limits. A file can contain the right sentence while a later instruction reverses it. Conversely, two equivalent expressions may differ in bytes. Include synthetic behavior cases with expected decisions, and inspect the complete assembled order. Keep those cases independent of the generation template so that the same defect cannot change both the output and its expected answer at once.

Delivery adds another boundary. The output in a build directory, the installed file and the input loaded by a running agent may all have different versions. Publish a manifest at each step and expose the loaded identity in a diagnostic view. Do not log the entire prompt if it may include private task data. A hash and rule-set revision can identify the common material without preserving the task input.

When a drift report finds a useful emergency edit, move its intent into the right source and regenerate. Preserve the original difference in the review record. If the edit is obsolete, record why it can be removed. If the source and adapter conflict, resolve ownership before installation. A report that automatically accepts all generated output merely hides the problem at a different stage.

## Prevention checklist

- [ ] Name an owner and revision for the common instruction source.
- [ ] List the adapter inputs for every supported runtime.
- [ ] Generate twice from identical inputs and compare output hashes.
- [ ] Record source, adapter and generator identities in a manifest.
- [ ] Modify a generated fixture and confirm that drift blocks publication.
- [ ] Review every local difference before replacing an installed file.
- [ ] Test a common rule across all assembled runtime inputs.
- [ ] Test an adapter-only rule against an unrelated runtime.
- [ ] Confirm the installed hash and the hash loaded by a new session.
- [ ] Rehearse an interrupted installation and inspect the resulting file.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Shared instructions can diverge across agent copies | Observed | Multiple copies require comparison and ownership |
| Source and adapter separation with provenance | Generalized | Requires a reproducible assembly process |
| Compare runtime inputs after a byte match | Generalized | Runtime and task inputs can still differ |
| Reduction in conflicting decisions | Not measured | No controlled fleet comparison |

Any settings carried over from an implementation are reference defaults, not benchmarks. This chapter assumes access to the instructions and the ability to inspect the input loaded by each runtime. A hash verifies a particular byte sequence, not its authority or semantic correctness. Agent compliance, update latency and the frequency of conflicting decisions need separate measurement in the target environment.

Rehearse with disposable files. Make one source change, one adapter change and one independent generated-file edit. Confirm that the report distinguishes them, that the independent edit survives until reviewed and that a newly launched agent receives the approved output. Compare an already running session separately because its input may be fixed at launch.

## Related chapters

- [Chapter 7 — The first screen of tools is a budget](07-tool-list-first-screen-budget.md)
- [Chapter 16 — Model tier routing with failure cost](16-model-tier-routing.md)
- [Chapter 18 — The multi-agent wake loop](18-multi-agent-wake-loop.md)
