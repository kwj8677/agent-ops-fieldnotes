---
title: "When logs become a second secret store"
chapter: 11
part: "IV"
symptom: "A failed request leaves its sensitive arguments in a diagnostic record"
tags: ["structured-logging", "redaction", "retention"]
status: "generalized-from-production"
---

A tool refuses a request before its handler starts. The application has saved no document. A search through diagnostic records still finds text from that document. Which component accepted the write?

This chapter follows data through validation, execution and error reporting. You will learn how to keep enough evidence to locate a failure without giving everyone who can read a trace access to the original request. The document importer and test values below are synthetic.

## The symptom

**Observed.** During investigation, sensitive values from tool inputs could be found in diagnostic traces. A request entered the service, an error occurred and the diagnostic path retained context from the call. Reading the trace exposed more than the operation name and reason for failure. A record intended to explain a failure had also preserved material supplied for execution.

Consider how this would look in an importer. The caller supplies a document and an option the validator cannot parse. The service returns an input error. The document table has no corresponding row. A trace viewer shows the rejected value next to a description of the validation rule. A maintainer inspecting only successful handler calls finds no statement that writes the document to a log.

Now repair the option and make the destination unavailable. The handler starts. Its error object carries a description of the failed request. The same text can reach the trace under a different field. Filtering the original argument field would address the earlier path and miss this one. The distinction between the failures determines where to put a probe.

An operator also needs to know whether execution began. If both records simply say `failed`, a person handling an incident may retry a request that reached the destination. Preserving the stage lets the operator decide which effects need reconciliation without reading any of the submitted content.

## What was happening

Imagine a reception desk that returns a rejected application but files a photocopy with the rejection slip. The application register is empty. The filing cabinet still answers questions about the applicant. Its readers and disposal schedule may be quite different from those of the register.

Structured logging can reproduce that arrangement with a single convenient operation. A request wrapper adds all arguments to a context object. Every event inherits that context. The developer writing a failure branch sees an innocuous call that supplies an event name. The logger merges the context just before serialization. A review of the call site misses the field that actually leaves the process.

Error handling supplies another route. A validator may interpolate the offending value into a sentence. A client library may attach request metadata to an exception. A generic serializer can walk the chain of causes and discover a copy of a value that was already removed at the top level. The field name now describes an error. A rule looking for the original argument name never sees it.

Even keys can carry content. A map indexed by document titles turns those titles into field names. Logging argument names is useful when they come from a fixed contract. Accepting arbitrary names from a caller lets that caller supply text to the diagnostic stream. A similar problem occurs when a metric label takes its value from an error message.

Size limits change how much can escape in an event. A short credential can fit entirely inside a permitted string. Cutting a long string before scanning it can remove the part that a detector uses to recognize the value. Bounding each array independently can still produce a large tree of nested arrays. Content selection, traversal limits and a final encoded size check solve different problems.

Once the bytes reach a collector, copies follow independent paths. A local file rotates. A forwarder keeps a spool during disconnection. An index retains searchable fields. A report captures a sample. A change to the application logger affects future emissions. It has no direct effect on the lifetime of any existing copy.

## How to tell it is this

Use an isolated test sink and a marker invented for the exercise. Avoid searching live systems with a real sensitive value. Search expressions themselves can enter history or diagnostic output. The shell example prints only the names of affected fixture files.

1. Draw the write path from the request wrapper to each destination. Include standard error, automatic exception reports, retry buffers and the output used when serialization fails.
2. Put `SYNTHETIC_VIOLET` in a document field. Trigger a validation rejection and inspect a separate handler invocation counter. It should remain unchanged. Record which sinks contain the marker.
3. Repeat with valid input and make the handler raise an exception containing the marker. Compare the event category, the invocation counter and the sinks. Inspect nested causes in the fixture.
4. Move the marker into an unknown field name, an array element, a request description and inherited context in separate runs. Keep the operation constant so a change in evidence identifies a path.
5. Capture the encoded event just before transport and compare it with the collector output. Decode escaped fields in the isolated fixture. A plain byte search can miss encoded text.
6. Force rotation and simulate a collector outage. Inspect the old file, the buffered copy and the replayed event. Verify that the search actually inspected each expected file.

```bash
grep -rFl -- 'SYNTHETIC_VIOLET' ./trace-fixtures
```

For this exercise, a match identifies a file to investigate. A clean search is meaningful only after confirming that the files contain the expected events. Send a safe control event through the same route and locate it at each destination. Check the command exit status separately for an unreadable directory. A broken collection pipeline can look remarkably clean.

**Common misdiagnoses.** A viewer may hide the value when drawing a row. Inspect the underlying export from the disposable sink. A display rule can leave the stored bytes available to another reader.

A developer may attribute a rejected document to handler logging. If the invocation counter stays flat and the marker appears in the validation event, follow the wrapper and the formatter that turned the validation error into text.

A clean primary file can also lead to a premature conclusion about rotation. Check whether an older segment was compressed or handed to a forwarding process before inspection. Reproduce the handoff using fixtures and inspect the decoded segment.

## The fix pattern

**Generalized.** Define the questions the on-call engineer needs to answer. Which operation ran? Did validation pass? Was the handler entered? Which broad failure class occurred? How long did the attempt take? Build a small event from those answers. Introduce a field only when its source and allowed values can be described.

| Event | Useful evidence | Keep outside the event |
| --- | --- | --- |
| Input rejected | Contract operation and rule category | Offending value and parser message |
| Handler failed | Operation and controlled failure class | Exception text and attached request |
| Handler returned | Outcome class and duration | Response body and session data |
| Logging failed | Fixed diagnostic code | Object that failed to serialize |
| Export delayed | Queue state and size category | Buffered content |

Make validation and execution separate branches. A handler may raise the same exception type that a parser uses. Catching both around the entire request and naming the event after the exception type can misclassify a failure after a write as a safe input rejection.

```mermaid
flowchart TD
  A["Receive request"] --> B["Validate input"]
  B --> C["Input rejected"]
  B --> D["Enter handler"]
  D --> E["Handler failed"]
  D --> F["Handler returned"]
  C --> G["Build approved fields"]
  E --> G
  F --> G
  G --> H["Redact and bound event"]
  H --> I["Encode for sinks"]
  H --> J["Drop unsafe event and count"]
```

The following dependency-free Python exercise constructs a record from a closed vocabulary. The arguments can supply known field names. Their values never enter the output. The caller chooses the stage at the branch where it occurred. The exercise uses a synthetic assertion to check both a dynamic key and an allowed field carrying arbitrary content.

```python
import json

def record(stage, arguments):
    stages = {"input_rejected", "handler_failed", "handler_returned"}
    if type(stage) is not str or stage not in stages:
        return '{"event":"invalid_stage"}'
    fields = []
    if type(arguments) is dict:
        fields = [name for name in ("document", "format") if name in arguments]
    return json.dumps({
        "operation": "import",
        "event": stage,
        "fields_present": fields,
    }, sort_keys=True)

marker = "SYNTHETIC_VIOLET"
event = record("input_rejected", {"document": marker, marker: "extra"})
assert marker not in event
assert json.loads(event)["fields_present"] == ["document"]
print(event)
```

Even presence can reveal information about an operation. Remove the list when the operation alone answers the support question. If correlation is necessary, issue a diagnostic reference independent of the session value. Restrict access to any mapping needed for investigation. Carry that reference through the worker and the collector without copying authentication material.

**Reference default.** One reference implementation limits a string to 200 characters, an array to 25 elements, an object to 40 keys and nesting depth to 4. These are reference defaults, not benchmarks. Specify how your implementation counts the root and how it handles multibyte text. A character limit and an encoded byte limit can trigger on different inputs.

Apply these bounds to approved fields. If a diagnostic schema permits descriptive text, scan it before truncation, replace sensitive spans and discard the field on inspection failure. Reject unbounded input before expensive processing. For an oversized field that cannot be scanned safely, omit the whole field. Never serialize an unknown object merely to obtain a shorter representation.

```pseudo
try:
    event = project_known_fields(typed_result)
    safe = redact_allowed_text(event)
    bounded = enforce_structure_limits(safe)
    encoded = encode_with_byte_limit(bounded)
except projection_or_encoding_error:
    increment_fixed_counter("diagnostic_dropped")
    return
emit_to_configured_sinks(encoded)
```

The projection runs inside the protected region so that a malformed result cannot escape through a generic error handler. A real exporter also needs a failure path for transport errors. Send only the prepared bytes to its retry buffer. A fallback that prints the original exception to standard error can undo the protection precisely when the collector is down.

Set a rotation policy for active files and a deletion policy for completed segments. Assign an owner to enforce the retention period on indexed copies, exports and spools. Include restored backups in the procedure for handling expired records. If an investigation finds a live credential in a retained copy, follow the credential owner's revocation process and restrict access to the affected copies. Track the incident through safe references.

## Prevention checklist

- [ ] Enumerate every sink including the emergency error stream.
- [ ] Reject unrecognized field names in the event builder.
- [ ] Inject a synthetic marker into nested arguments and exception causes.
- [ ] Confirm that validation rejection leaves the handler counter unchanged.
- [ ] Raise a validation type inside the handler and check its event class.
- [ ] Exercise each structural limit at its boundary and beyond it.
- [ ] Inspect encoded output for multibyte and escaped marker variants.
- [ ] Force a serializer failure and examine the fallback destination.
- [ ] Disconnect the collector and inspect the buffered bytes.
- [ ] Rotate a fixture file and verify deletion across retained copies.

## Verification and limits

The exercise assumes control of the request wrapper and access to an isolated copy of every output path. An exporter running outside that boundary can attach metadata after local filtering. Include its final representation in the release test.

| Claim | Evidence level | Notes |
| --- | --- | --- |
| Sensitive input appeared in diagnostic records | Observed | Traces retained values beyond the call. |
| String limit of 200 characters and array limit of 25 elements | Reference default | Local bounds on individual fields. |
| Limit of 40 keys and depth of 4 | Reference default | Structural bounds in the inspected implementation. |
| Project known fields before forwarding | Generalized | Assumes control over context added later. |
| Detection coverage and reduction in disclosures | Not measured | Synthetic markers cover selected paths only. |

Run the exercise with distinct markers for each source and preserve the expected event categories in a fixture manifest. Verify that safe categories survive the trip and that markers are absent from every decoded output. Then change the formatter to include a synthetic rejected value in a disposable test copy. The check should catch the change. That positive control tests whether the inspection can see a regression.

A passing fixture cannot prove that every future exception type is safe. Review changes to middleware, debug switches and exporters alongside changes to the event schema. Retention needs a separate test over the configured lifetime. A rotation event alone proves only that the active segment changed.

## Related chapters

- [Chapter 7 — The first screen of tools is a budget](07-tool-list-first-screen-budget.md)
- [Chapter 8 — How long does an approval ticket live?](08-approval-ticket-lifetime.md)
- [Chapter 13 — Where memory search crosses a boundary](13-memory-search-egress-boundary.md)
