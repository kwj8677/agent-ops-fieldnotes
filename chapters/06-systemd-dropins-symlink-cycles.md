---
title: "systemd drop-ins, symlink cycles and stale units"
chapter: 6
part: "II"
symptom: "An edited unit has no effect"
tags: ["systemd", "service-management"]
status: "generalized-from-production"
---

A generated user service contains the expected command. The installed file looks familiar. The running process still starts with the old arguments. Before editing another file, find out which definition the service manager actually loaded.

This chapter follows a user unit from generation through installation, loading and execution. It shows how to spot a circular symbolic link, distinguish a backup from a live definition and check whether a timer produced the intended result. The diagnostic commands only read state.

## The symptom

**Observed.** Several representations of the same service existed during maintenance. An operator could inspect a plausible unit and still see different behavior from the active service. Generated output, the installed copy and the manager's loaded settings needed to be compared. Older copies and links made the choice of file consequential.

The order of observations matters here. A definition was prepared. A file with the expected name could be found on disk. Inspection of the service through the user manager exposed configuration that had to be reconciled with those files. Following the links was part of the diagnosis because a path that appeared to exist could fail to resolve to a regular unit.

Scheduled work added another source of confusion. A timer could be present and waiting while evidence about the associated service run was still missing. An operator interested in the output of the scheduled operation needed to look beyond the timer's status. An installed schedule, a service invocation and an updated result are separate observations.

A useful incident record names the unit scope, the expected action, the source of the generated file and the effective command. Leave operational arguments out of public reports. A difference such as “the loaded command names the previous release directory” usually carries enough information to guide the investigation.

## What was happening

A unit resembles a recipe assembled from a printed page and handwritten corrections. The cook may already have copied the instructions onto a kitchen board. Changing the printed page affects the next meal only after the cook reads the revised version and uses it.

The user manager locates a main fragment using its unit search paths. Different directories can contain files with the same name. A generated definition in a build directory may never appear in the manager's search path. An installation step can copy the file, link to it or leave an older file in a location with higher precedence. A directory listing tells you which names exist there. The manager's fragment path tells you which main definition it selected.

Drop-ins then modify the definition. A later setting can replace an earlier scalar value. List directives may accumulate entries, and some need an explicit reset before a replacement. Reading the last line that mentions a writable directory can therefore miss earlier permissions still in effect. Some overrides apply through broader unit naming rules. Use the manager's list of drop-ins as the starting point for inspection.

There is also a distinction between disk and memory. A display of the backing files can reflect an edit made since the last manager reload. A query of loaded properties can still show the previous command. Even after the manager reads the new definition, an already running process generally keeps the executable and arguments it started with. This explains why comparing a current file with a process started earlier can produce a real difference even when installation succeeded.

A symbolic link adds an independent resolution step. Relative link targets are interpreted from the directory containing the link. Moving the link to another directory changes where that text leads. A link can point back to itself through a chain of directories. A listing may show every link in the chain even though opening the final unit fails. A missing target and a circular chain need different repairs.

## How to tell it is this

1. Establish which manager owns the service. Run the following reads as the account that owns the user service. A system service with the same short name belongs to a different manager. Use a synthetic name in a disposable test. Inspect output locally because commands and rendered definitions can include sensitive values.

```bash
unit=sample.service
systemctl --user cat "$unit"
systemctl --user show "$unit"   -p LoadState -p FragmentPath -p DropInPaths -p NeedDaemonReload   -p ExecStart -p MainPID -p ActiveState -p SubState   -p RestartUSec -p NoNewPrivileges -p PrivateTmp   -p ProtectSystem -p ReadWritePaths
```

2. Compare the reported fragment with the installed path you intended to change. Record the drop-ins in the order presented. Look for an unexpected override in a different directory. Check the loaded command against the command in the assembled files.
3. Trace the installed link from its actual containing directory. On a Linux machine with the following utilities, use an isolated fixture or the path already confirmed during inspection. The example assumes a relative fixture directory. A failed resolution requires reading the diagnostic before classifying it.

```bash
unit_path=units/sample.service
ls -ld -- "$unit_path"
readlink -- "$unit_path"
realpath -e -- "$unit_path"
namei -l -- "$unit_path"
```

4. Compare the generator output and installed regular file after resolution. If they match, examine loaded properties. Record the current process start time relative to the last successful configuration change. A newly loaded setting can still be waiting for the next process start.
5. Check any timer separately. Identify the unit it activates, read the associated service result and inspect an independently verifiable output from the relevant invocation. The next scheduled time says little about the previous result.

```bash
systemctl --user list-timers --all sample.timer
systemctl --user show sample.timer -p Unit -p LastTriggerUSec
systemctl --user show sample.service -p Result -p ExecMainStatus   -p ExecMainStartTimestamp -p ExecMainExitTimestamp
```

**Common misdiagnoses.** A failed plain readlink on a regular file can be perfectly normal. Inspect the file type and path components. A backup ending in `.bak` near a unit may simply be inert. Identify a selected fragment, included file or link pointing to it before treating it as active. A short-lived service can return to inactive after successful completion. Inspect its result, exit status and output for the expected run before diagnosing a crash.

## The fix pattern

**Generalized.** Reconcile the configuration in stages. Keep a record of which generator input owns each installed unit. Decide whether local changes belong in the generator or in a deliberate override. Rebuilding a generated file can erase an edit that should have been expressed as a drop-in. A local override can also hide a later generator correction indefinitely.

| Representation | Question | Useful evidence |
| --- | --- | --- |
| Generated | What did the installer intend to ship? | Rendered fragment and override set |
| Installed | Where do the selected paths resolve? | File contents and link chain |
| Loaded | Which settings did the manager parse? | Fragment path and effective properties |
| Executing | Which configuration produced this behavior? | Process start and run result |

One reference implementation compares **three configuration representations** and uses a **three-second restart interval** (Reference default). The executing process is an additional verification point in the proposed procedure. An interval describes the delay configured for restart behavior. Actual restarts also depend on exit conditions, restart policy and rate limits. Inspect those conditions before attributing a quiet service to a broken link.

```mermaid
flowchart TD
  A["Render expected unit"] --> B["Inspect installed path"]
  B --> C{"Link chain resolves"}
  C -->|No| D["Trace missing or repeated component"]
  C -->|Yes| E["Compare fragment and overrides"]
  E --> F["Inspect loaded properties"]
  F --> G["Check running invocation"]
  H["Inspect timer trigger"] --> G
  G --> I["Verify output for this run"]
```

For a cycle, write down each link and its immediate target. Resolve relative targets against the link's parent directory. Follow directory links as well as the final filename. A repeated unresolved path with the same remaining components identifies a cycle. A traversal limit can also be reached by a long acyclic chain. Inspect the actual repetition before deciding which link to replace.

Suppose an installation link points at a generated unit and the generator writes its output as a link back to the installation location. Each side appears to delegate ownership to the other. Break the cycle by assigning a regular file to the generation step and making installation refer to that file in a single direction. Stage the replacement in a disposable directory. Verify the resolved content there and account for relative targets that will change after installation.

Treat an obsolete unit as a dependency question. Look for timers, activation links and other units that still refer to the old name. Inspect which instance of a template is in use. A retired service can survive under an alias even when the original filename has gone. Record the desired replacement and check every incoming reference before retiring the old definition. Leave unrelated backups alone during diagnosis.

**Reference default.** The security comparison in the reference case covered **three hardening settings** and allowed write paths. For a generalized exercise, examine the following example properties in the effective service. Their appropriate values depend on what the service needs to do.

| Example property | What to compare with the workload |
| --- | --- |
| NoNewPrivileges | Whether child processes require a privilege transition |
| PrivateTmp | Whether separate services exchange data through temporary files |
| ProtectSystem | Which filesystem locations the process must modify |
| ReadWritePaths | Which narrow exceptions the assembled definition grants |

A service can load the correct executable and still fail because it tries to write outside its allowed directories. Trace the intended state directory, temporary output and final rename destination. A writer may create a temporary file successfully and fail while moving it to the final directory. Check ordinary filesystem ownership as well. A writable namespace exception does not grant permissions that the underlying filesystem denies.

After an authorized installation, have the owning manager reload its configuration through the normal release path. Query the loaded values again before replacing a live process. Choose the service's supported activation procedure and account for work in progress. A process that reloads its application data may still need a fresh execution to pick up a changed sandbox. Verify the process generation and run a controlled operation through the service.

For timer-driven work, trace a trigger to the correct service invocation. A timer can fire while its destination is already active. That can leave a trigger timestamp with no fresh process launch. A manual invocation can also update the latest service result after a timer failure. Correlate the invocation with its trigger using the local service journal and a fresh synthetic output marker. If the evidence cannot distinguish the invocations, record scheduled execution as unresolved.

## Prevention checklist

- [ ] Inspect the correct user manager and record its selected fragment path.
- [ ] Compare rendered output with the installed unit after resolving links.
- [ ] Trace a missing target and a circular link in separate fixtures.
- [ ] Enumerate active drop-ins and check their effective ordering.
- [ ] Identify references to retired names before removing an old definition.
- [ ] Compare the loaded restart delay with the intended policy.
- [ ] Inspect the effective hardening settings and writable directories.
- [ ] Exercise creation and final rename inside the service boundary.
- [ ] Verify the active process generation after an approved replacement.
- [ ] Match a timer trigger to an invocation and its fresh output.

## Verification and limits

| Claim | Evidence level | Notes |
| --- | --- | --- |
| File copies and active settings could disagree | Observed | Path and manager inspection mattered |
| Three representations, three-second restart delay and three security settings | Reference default | Local service configuration and comparison scope |
| Trace activation through the final output | Generalized | Requires a distinguishable result |
| Recovery time and reduction in failed runs | Not measured | No timing comparison |

These are reference defaults, not benchmarks. The examples assume a Linux user manager and access to the owner's service state. Property availability and filesystem isolation depend on the host. The example settings illustrate inspection and require local validation before adoption.

Use a disposable user service to test an edited fragment, an overriding drop-in and a stale running process separately. Compare the output of cat with show before and after a managed reload. Then trigger a synthetic write and inspect the resulting file through the same access path as its consumer. A manager that parsed the requested definition has cleared only the configuration part of that exercise.

## Related chapters

- [Chapter 4 — A small ARM VM as control plane](04-small-arm-vm-control-plane.md)
- [Chapter 5 — Parallel checks, serialized deploy](05-parallel-checks-serialized-deploy.md)
