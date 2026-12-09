# Issue

One open GitHub issue of a followed repository whose maintainer enabled issue
watching ([Maintainer](./index.md)). Sloperator watches only real issues
(never pull requests), checks existing comments and open pull requests to skip
issues already handled, triages each new issue against strict bug-only and
AI-resolvability criteria plus the project's custom issue instructions, and
implements qualifying bugs on a branch of its own as a pull request.
Why: [PRD, Maintainer](../../product/prd.md#maintainer).

## Story: Watch issues and fix real bugs automatically

> As a maintainer, I want Sloperator to watch new open issues on my
> repositories, skip non-bugs, already-handled issues, and issues needing a
> human, and open a pull request fixing genuine bugs an AI can resolve cleanly
> on its own, so that real bug reports get fixed without noise.

### An issue is its stage, why it was skipped or handed over, how often Sloperator tried it, and any pull request opened for it

An issue starts unseen and is recorded as found when first seen open on GitHub.
At most three attempts are made to triage or implement a fix for an issue;
after that it goes to the person.

```quint
type Stage = Unseen | Found | Triaging | Fixing | Proposed | Skipped | NeedsPerson | Closed
type SkipReason = NotSkipped | NotABug | AlreadyHandled | OutOfScope
type Why = NoReason | NeedsHuman | OutOfAttempts | NoVerdict | CannotPush | ToolOwnedOnly
type TriageVerdict = FixBug | SkipNotABug | SkipOutOfScope | SkipAlreadyHandled | AskHuman
type Issue = { stage: Stage, skipReason: SkipReason, why: Why, attempts: int, pullNumber: int }

pure val maxAttempts = 3
pure val initial: Issue = { stage: Unseen, skipReason: NotSkipped, why: NoReason, attempts: 0, pullNumber: 0 }

pure val verdictValues = Set(FixBug, SkipNotABug, SkipOutOfScope, SkipAlreadyHandled, AskHuman)
pure val pullNumberValues = Set(101)
pure val whyValues = Set(CannotPush, ToolOwnedOnly)

pure def open(i: Issue): bool = i.stage != Unseen and i.stage != Closed
pure def canSee(i: Issue): bool = i.stage == Unseen
pure def see(i: Issue): Issue = { ...i, stage: Found }
```

### Already-handled issues are skipped or adopted without running an agent

Before triaging an issue, Sloperator inspects its comments and open pull
requests. If an open pull request already fixes the issue or a Sloperator
comment already recorded an outcome, the issue is skipped as already handled;
if a Sloperator fix pull request for the issue is already open, it is adopted
as proposed.

```quint
pure def canSkipExisting(i: Issue): bool = i.stage == Found
pure def skipExisting(i: Issue): Issue = { ...i, stage: Skipped, skipReason: AlreadyHandled, why: NoReason }
pure def canAdoptPull(i: Issue, pullNumber: int): bool = (i.stage == Found or i.stage == Fixing) and pullNumber > 0
pure def adoptPull(i: Issue, pullNumber: int): Issue = { ...i, stage: Proposed, skipReason: NotSkipped, why: NoReason, pullNumber: pullNumber }
```

### Sloperator triages a found issue strictly for real AI-resolvable bugs before touching code

The triage reads the issue, its comments, open pull requests, the repository's
rules (`README.md`, `CONTRIBUTING.md`, `AGENTS.md`), and the project's custom
issue criteria, without editing files. Only an issue triaged as `FixBug`
enters `Fixing`. A triage that ends without a verdict spends an attempt and
hands over to the person once attempts are exhausted.

```quint
pure def canBeginTriage(i: Issue): bool = i.stage == Found
pure def beginTriage(i: Issue): Issue = { ...i, stage: Triaging }
pure def canLoseTriage(i: Issue): bool = i.stage == Triaging
pure def loseTriage(i: Issue): Issue =
  val tried = if (i.attempts >= maxAttempts) i.attempts else i.attempts + 1
  if (tried >= maxAttempts) { ...i, stage: NeedsPerson, why: NoVerdict, attempts: tried }
  else { ...i, stage: Found, attempts: tried }
pure def canTriage(i: Issue, verdict: TriageVerdict): bool = i.stage == Triaging
pure def triage(i: Issue, verdict: TriageVerdict): Issue =
  if (verdict == SkipNotABug) { ...i, stage: Skipped, skipReason: NotABug, why: NoReason }
  else if (verdict == SkipOutOfScope) { ...i, stage: Skipped, skipReason: OutOfScope, why: NoReason }
  else if (verdict == SkipAlreadyHandled) { ...i, stage: Skipped, skipReason: AlreadyHandled, why: NoReason }
  else if (verdict == AskHuman) { ...i, stage: NeedsPerson, skipReason: NotSkipped, why: NeedsHuman }
  else if (i.attempts >= maxAttempts) { ...i, stage: NeedsPerson, skipReason: NotSkipped, why: OutOfAttempts }
  else { ...i, stage: Fixing, skipReason: NotSkipped, why: NoReason }
pure def stepOnlyTriagedBugIsFixed(before: Issue, via: str, after: Issue): bool =
  (after.stage == Fixing and before.stage != Fixing) implies (via == "triage" and before.stage == Triaging)
```

### A bug fix arrives as a pull request, and bounded attempts prevent infinite retries

Sloperator implements the fix on a dedicated branch, opens a pull request
referencing the issue, titled the way the repository asks pull request titles
to be written, and comments on the issue with a marker so it is never
handled twice. A fix that cannot be made spends an attempt and returns to
`Found`, handing over after the third try. A transient block or restart defers
the fix without spending an attempt, while an unpushable or tool-owned-only
fix hands over immediately with its reason.

```quint
pure def canPropose(i: Issue, pullNumber: int): bool = i.stage == Fixing and pullNumber > 0
pure def propose(i: Issue, pullNumber: int): Issue =
  { ...i, stage: Proposed, attempts: i.attempts + 1, pullNumber: pullNumber }
pure def canGiveUpFix(i: Issue): bool = i.stage == Fixing
pure def giveUpFix(i: Issue): Issue =
  val tried = i.attempts + 1
  if (tried >= maxAttempts) { ...i, stage: NeedsPerson, why: OutOfAttempts, attempts: tried }
  else { ...i, stage: Found, attempts: tried }
pure def canDeferFix(i: Issue): bool = i.stage == Fixing
pure def deferFix(i: Issue): Issue = { ...i, stage: Found }
pure def canFailFix(i: Issue, why: Why): bool = i.stage == Fixing and (why == CannotPush or why == ToolOwnedOnly)
pure def failFix(i: Issue, why: Why): Issue = { ...i, stage: NeedsPerson, why: why }
```

### Work is bounded, and every skipped, proposed, or handed-over issue records why

```quint
pure def alwaysAttemptsAreBounded(i: Issue): bool = 0 <= i.attempts and i.attempts <= maxAttempts
pure def alwaysAFixInHandHasAnAttemptLeft(i: Issue): bool = i.stage == Fixing implies i.attempts < maxAttempts
pure def alwaysSkippedSaysWhy(i: Issue): bool = (i.stage == Skipped) iff (i.skipReason != NotSkipped)
pure def alwaysNeedsPersonSaysWhy(i: Issue): bool = (i.stage == NeedsPerson) iff (i.why != NoReason)
pure def alwaysProposedHasAPullRequest(i: Issue): bool = (i.stage == Proposed) iff (i.pullNumber > 0)
```

### The person can send an issue back for another round, and GitHub can close or reopen it

```quint
pure def canRetry(i: Issue): bool = i.stage == NeedsPerson or i.stage == Skipped or i.stage == Proposed
pure def retry(i: Issue): Issue =
  { ...i, stage: Found, skipReason: NotSkipped, why: NoReason, attempts: 0, pullNumber: 0 }
pure def canClose(i: Issue): bool = open(i)
pure def close(i: Issue): Issue =
  { ...i, stage: Closed, skipReason: NotSkipped, why: NoReason, pullNumber: 0 }
pure def canReopen(i: Issue): bool = i.stage == Closed
pure def reopen(i: Issue): Issue =
  { ...i, stage: Found, skipReason: NotSkipped, why: NoReason, attempts: 0, pullNumber: 0 }
pure def stepClosedIssueComesBackOnlyAsNew(before: Issue, after: Issue): bool =
  (before.stage == Closed and after.stage != Closed) implies (after.stage == Found and after.attempts == 0)
```

### An issue can be fixed with a PR, skipped as not a bug or already handled, handed to a human, or closed

```quint
pure def sometimesBugFixedWithPr(i: Issue): bool = i.stage == Proposed and i.pullNumber > 0
pure def sometimesSkippedNotABug(i: Issue): bool = i.stage == Skipped and i.skipReason == NotABug
pure def sometimesSkippedAlreadyHandled(i: Issue): bool = i.stage == Skipped and i.skipReason == AlreadyHandled
pure def sometimesNeedsHuman(i: Issue): bool = i.stage == NeedsPerson and i.why == NeedsHuman
pure def sometimesOutOfAttempts(i: Issue): bool = i.stage == NeedsPerson and i.why == OutOfAttempts
pure def sometimesClosed(i: Issue): bool = i.stage == Closed
pure val eval_witness_sometimesBugFixedWithPr =
  ("see", "beginTriage", ("triage", FixBug), ("propose", 101))
pure val eval_witness_sometimesOutOfAttempts =
  ("see", "beginTriage", ("triage", FixBug), "giveUpFix",
   "beginTriage", ("triage", FixBug), "giveUpFix",
   "beginTriage", ("triage", FixBug), "giveUpFix")
```
