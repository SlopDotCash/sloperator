# Traces

What one run recorded: the prompts, the agent's replies, its tool calls and
their results, from the start of the work to its last check. Every run keeps
its trace on this Mac, where the project's log view reads it. Storing it in
slop.cash is each project's option, on until the person turns it off
([Maintainer](../maintainer/index.md)). slop.cash keeps a stored trace
private and for good: it has no way to delete one, and the option's label
says so. A stored trace that qualifies doubles the Points of the pull
request it belongs to. Why: [PRD, Traces](../../product/prd.md#traces).

## Story: Store my traces in slop.cash

> As a contributor, I want the trace of each run stored in slop.cash unless I
> say otherwise, cleaned of secrets first, so that my work earns what a trace
> adds without leaking anything.

### A trace is recorded, cleaned, and stored only with the option on

```quint
type Stage = NoTrace | Recording | Kept | Cleaned | Stored | Refused
type Trace = { stage: Stage, share: bool, linked: bool }

pure val initial: Trace = { stage: NoTrace, share: true, linked: false }

pure def canRecord(t: Trace, share: bool): bool = t.stage == NoTrace
pure def record(t: Trace, share: bool): Trace = { ...t, stage: Recording, share: share }
pure def canKeep(t: Trace): bool = t.stage == Recording
pure def keep(t: Trace): Trace = { ...t, stage: Kept }
```

### A trace is cleaned of secrets on this Mac before any of it leaves

Credentials, environment values, ignored files, anything outside the
repository and absolute paths are replaced with markers by slop.cash's own
cleaner, then scanned again for key-shaped text. The person can open the
cleaned file.

```quint
pure def canClean(t: Trace): bool = t.stage == Kept and t.share
pure def clean(t: Trace): Trace = { ...t, stage: Cleaned }
```

### A trace is stored against the pull request its run opened

slop.cash takes a trace only for a run that opened exactly one pull
request. A maintainer's run, and a contribution that opened none, stay on
this Mac, cleaned and ready.

```quint
pure def canLink(t: Trace): bool = not(t.linked) and t.stage != Stored and t.stage != Refused and t.stage != NoTrace
pure def link(t: Trace): Trace = { ...t, linked: true }
pure def canStore(t: Trace, mayWrite: bool): bool = t.stage == Cleaned and t.share and t.linked and mayWrite
pure def store(t: Trace, mayWrite: bool): Trace = { ...t, stage: Stored }
pure def waitsForSignIn(t: Trace): bool = t.stage == Cleaned and t.share and t.linked
```

### slop.cash can refuse a trace, and the pull request is never touched by that

Too large, or not in the form it accepts. The trace stays on this Mac.

```quint
pure def canRefuse(t: Trace): bool = t.stage == Cleaned and t.share and t.linked
pure def refuse(t: Trace): Trace = { ...t, stage: Refused }
```

### Turning the option off keeps everything not yet stored on this Mac

```quint
pure def canWithhold(t: Trace): bool = t.share and (t.stage == Recording or t.stage == Kept or t.stage == Cleaned)
pure def withhold(t: Trace): Trace = { ...t, share: false, stage: if (t.stage == Cleaned) Kept else t.stage }
```

### Nothing leaves with the option off, and nothing leaves uncleaned

A trace reaches slop.cash only through cleaning, and only while its option
is on.

```quint
pure def alwaysNothingLeavesWithTheOptionOff(t: Trace): bool =
  (t.stage == Cleaned or t.stage == Stored or t.stage == Refused) implies t.share
pure def alwaysOnlyALinkedTraceIsStored(t: Trace): bool = t.stage == Stored implies t.linked
pure def stepATraceIsCleanedBeforeItIsStored(before: Trace, after: Trace): bool =
  (after.stage == Stored and before.stage != Stored) implies before.stage == Cleaned
```

### A trace can be stored, and can be withheld

```quint
pure def sometimesStored(t: Trace): bool = t.stage == Stored
pure def sometimesWithheld(t: Trace): bool = t.stage == Kept and not(t.share)
```
