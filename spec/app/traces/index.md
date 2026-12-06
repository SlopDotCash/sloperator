# Traces

What one run recorded: the prompts, the agent's replies, its tool calls and
their results, from the start of the work to its last check. Every run keeps
its trace on this Mac, where the project's log view reads it, until the
person discards that copy. Storing it in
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
type Trace = { stage: Stage, share: bool, linked: bool, scrubbed: bool, sending: bool, discarded: bool }

pure val initial: Trace = { stage: NoTrace, share: true, linked: false, scrubbed: false, sending: false,
  discarded: false }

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
pure def canClean(t: Trace): bool = t.stage == Kept and t.share and not(t.discarded)
pure def clean(t: Trace): Trace = { ...t, stage: Cleaned, scrubbed: true }
```

### Every kept trace is cleaned, whether or not it will be stored

The copy on this Mac is read by the person and by the project's log view,
so it is cleaned of secrets like one that leaves. Cleaning a trace does not
offer it to slop.cash: a withheld trace is cleaned and stays where it is.

```quint
pure def canScrub(t: Trace): bool = t.stage == Kept and not(t.scrubbed) and not(t.discarded)
pure def scrub(t: Trace): Trace = { ...t, scrubbed: true }
pure def alwaysWhatIsOfferedIsCleaned(t: Trace): bool =
  (t.stage == Cleaned or t.stage == Stored or t.stage == Refused) implies t.scrubbed
pure def stepACleanedTraceStaysClean(before: Trace, after: Trace): bool = before.scrubbed implies after.scrubbed
pure def sometimesCleanedAndWithheld(t: Trace): bool = t.stage == Kept and not(t.share) and t.scrubbed
pure def leadsToAKeptTraceIsCleaned(t: Trace, later: Trace): bool =
  (t.stage == Kept and not(t.discarded)) implies (later.scrubbed or later.discarded)
pure val fair_scrub = "weak"
```

### A trace is stored against the pull request its run opened

slop.cash takes a trace only for a run that opened exactly one pull
request. A maintainer's run, and a contribution that opened none, stay on
this Mac, cleaned and ready. A linked trace is stored once the person is
signed in to slop.cash; until then it waits.

```quint
pure def canLink(t: Trace): bool =
  not(t.linked) and t.stage != Stored and t.stage != Refused and t.stage != NoTrace and not(t.discarded)
pure def link(t: Trace): Trace = { ...t, linked: true }
pure def canStore(t: Trace, mayWrite: bool): bool = t.stage == Cleaned and t.share and t.linked and mayWrite
pure def store(t: Trace, mayWrite: bool): Trace = { ...t, stage: Stored, sending: false }
pure def waitsForSignIn(t: Trace): bool = t.stage == Cleaned and t.share and t.linked
```

### slop.cash can refuse a trace, and the pull request is never touched by that

Too large, or not in the form it accepts. The trace stays on this Mac.

```quint
pure def canRefuse(t: Trace): bool = t.stage == Cleaned and t.share and t.linked
pure def refuse(t: Trace): Trace = { ...t, stage: Refused, sending: false }
```

### An upload under way is finished or given up, and the trace is not withheld meanwhile

Storing takes several requests. From the first of them until slop.cash
answers, the trace is on its way: it cannot be withheld or sent a second
time, so the screen never says a trace stayed here while slop.cash took it.
What slop.cash accepted is stored even if the sign-in ended meanwhile. An
upload that fails, or that was cut short when Sloperator quit, is given up
and the trace waits again.

```quint
pure def canBeginUpload(t: Trace, mayWrite: bool): bool = waitsForSignIn(t) and mayWrite and not(t.sending)
pure def beginUpload(t: Trace, mayWrite: bool): Trace = { ...t, sending: true }
pure def canFinishUpload(t: Trace): bool = t.sending
pure def finishUpload(t: Trace): Trace = { ...t, stage: Stored, sending: false }
pure def canFailUpload(t: Trace): bool = t.sending
pure def failUpload(t: Trace): Trace = { ...t, sending: false }
pure def alwaysOnlyAWaitingTraceIsOnItsWay(t: Trace): bool = t.sending implies waitsForSignIn(t)
pure def stepATraceOnItsWayIsNeverWithheld(before: Trace, after: Trace): bool = before.sending implies after.share
pure def sometimesOnItsWay(t: Trace): bool = t.sending
pure val eval_witness_canFinishUpload =
  (("record", true), "keep", "clean", "link", ("beginUpload", true), "finishUpload")
pure val eval_witness_canFailUpload = (("record", true), "keep", "clean", "link", ("beginUpload", true), "failUpload")
```

### Turning the option off keeps everything not yet stored on this Mac

A trace ready to leave goes back to the ones kept here. One already on its
way cannot be withheld until slop.cash answers.

```quint
pure def canWithhold(t: Trace): bool =
  t.share and (t.stage == Recording or t.stage == Kept or t.stage == Cleaned) and not(t.sending) and
  not(t.discarded)
pure def withhold(t: Trace): Trace = { ...t, share: false, stage: if (t.stage == Cleaned) Kept else t.stage }
```

### A withheld trace that has not been stored can be shared again

Withholding is one click, and a contribution can be captured while the
option is off. Sharing the trace again puts it back in line: it is cleaned
if it was not, and stored against its pull request like any other.

```quint
pure def canShareAgain(t: Trace): bool =
  not(t.share) and (t.stage == Recording or t.stage == Kept) and not(t.discarded)
pure def shareAgain(t: Trace): Trace = { ...t, share: true }
pure val eval_witness_canShareAgain = (("record", true), "keep", "withhold", "shareAgain")
```

### The copy on this Mac can be discarded, and what slop.cash holds is not touched by that

Discarding removes the file from this Mac and nothing else. A stored trace
stays stored, for good. A trace waiting to be stored is withheld first, so
that one click never forfeits what storing it would earn. Nothing can be
done with a discarded trace afterwards, and one still being recorded cannot
be discarded yet.

```quint
pure def canDiscard(t: Trace): bool =
  not(t.discarded) and
  (t.stage == Kept or t.stage == Stored or t.stage == Refused or (t.stage == Cleaned and not(t.linked)))
pure def discard(t: Trace): Trace = { ...t, discarded: true }
pure def onThisMac(t: Trace): bool = t.stage != NoTrace and not(t.discarded)
pure def inSlopCash(t: Trace): bool = t.stage == Stored
pure def alwaysADiscardedTraceNeverLeaves(t: Trace): bool = t.discarded implies not(waitsForSignIn(t))
pure def alwaysOnlyAKeptTraceIsDiscarded(t: Trace): bool =
  t.discarded implies (t.stage != NoTrace and t.stage != Recording)
pure def stepAStoredTraceStaysStored(before: Trace, after: Trace): bool =
  before.stage == Stored implies after.stage == Stored
pure def stepADiscardedTraceIsLeftAlone(before: Trace, after: Trace): bool = before.discarded implies after == before
pure def sometimesDiscardedButStored(t: Trace): bool = t.discarded and inSlopCash(t)
pure def sometimesDiscardedAndNeverStored(t: Trace): bool = t.discarded and not(inSlopCash(t)) and not(t.share)
```

### Nothing leaves with the option off, and nothing leaves uncleaned

A trace reaches slop.cash only through cleaning, only while its option is
on, and only against its pull request.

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
