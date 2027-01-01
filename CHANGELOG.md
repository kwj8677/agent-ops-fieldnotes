# Changelog

## [1.3.0]

Adds a synthetic case for holding a before-and-after comparison when either observation window is incomplete. Comparable complete inputs report the direction of the observed failure rate. The demo covers a zero with a collection gap and two complete comparisons. The English and Korean indexes include the new case, and document checks run on Node 22 and 24.

### Part V — Many agents, one system

23. [Zero is not evidence of improvement](chapters/23-incomplete-observation-windows.md)

## [1.2.0] - 2026-12-29

Adds a synthetic case and runnable decision demo for reconciling a missing stop receipt with a bounded continuation attempt. The fixture checks matching recovery evidence and leaves independent acceptance open for a recorded completion. Both indexes include the new case.

### Part V — Many agents, one system

22. [Reconcile a missing restart receipt before resuming](chapters/22-bounded-restart-reconciliation.md)

## [1.1.0] - 2026-12-27

Adds a synthetic case on digest-scoped quarantine after a candidate error or result mismatch. The chapter includes a local fixture and restart checks. Both indexes include the new case.

### Part V — Many agents, one system

21. [Quarantine a regressed approval by digest](chapters/21-approved-candidate-quarantine.md)

## [1.0.0] - 2026-12-25

Initial release of 20 fieldnotes on operating a self-hosted multi-agent system. English and Korean indexes connect symptoms to chapters. Each chapter includes a diagnostic procedure, a diagram, a prevention checklist and an evidence table.

### Part I — Recovering from failure

1. [Unknown outcome after reboot](chapters/01-unknown-outcome-after-reboot.md)
2. [Browser tab ownership before cleanup](chapters/02-browser-tab-ownership-before-cleanup.md)
3. [Canonical event ID dedupe](chapters/03-canonical-event-id-dedupe.md)

### Part II — Control plane and delivery

4. [A small ARM VM as control plane](chapters/04-small-arm-vm-control-plane.md)
5. [Parallel checks, serialized deploy](chapters/05-parallel-checks-serialized-deploy.md)
6. [systemd drop-ins, symlink cycles and stale units](chapters/06-systemd-dropins-symlink-cycles.md)

### Part III — Acting on the real world

7. [The first screen of tools is a budget](chapters/07-tool-list-first-screen-budget.md)
8. [How long does an approval ticket live?](chapters/08-approval-ticket-lifetime.md)
9. [The observation to click race](chapters/09-observation-to-click-race.md)
10. [Restart drain with live jobs](chapters/10-restart-drain-with-live-jobs.md)

### Part IV — Memory, search and logs

11. [When logs become a second secret store](chapters/11-logs-as-second-secret-store.md)
12. [Handing over memory write authority](chapters/12-memory-authority-handover.md)
13. [Where memory search crosses a boundary](chapters/13-memory-search-egress-boundary.md)
14. [A search deadline and a reranker circuit breaker](chapters/14-reranker-circuit-breaker.md)

### Part V — Many agents, one system

15. [The token diet that slowed work](chapters/15-token-diet.md)
16. [Model tier routing with failure cost](chapters/16-model-tier-routing.md)
17. [Instruction drift](chapters/17-instruction-drift.md)
18. [The multi-agent wake loop](chapters/18-multi-agent-wake-loop.md)
19. [The PR bot self-reply loop](chapters/19-pr-bot-self-reply-loop.md)
20. [Remote job queue cancellation and expiry](chapters/20-remote-job-queue-cancel-expiry.md)

### Verification

Local `npm test` runs `node scripts/validate.mjs`. The validator passed for all 20 chapters with no forbidden matches or failed checks. It checked the chapter inventory, structure, navigation, relative targets and anchors.

### Limits

The GitHub Actions `Document checks` workflow passed on `ubuntu-latest` with Node 22 for both the push to `main` and the push of the `v1.0.0` tag. Local document checks do not render diagrams, exercise live systems or establish performance gains. The examples use synthetic inputs.
