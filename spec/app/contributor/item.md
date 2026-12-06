# Work item

One thing Sloperator found to do in a funded project. Before it does
anything it takes a full inventory of the project on a local checkout: the
code, the issues and the pull requests. The maintainer's own words from
slop.cash, then the repository's AGENTS.md, CONTRIBUTING.md and README.md,
say what is wanted. Why: [PRD, Contributor](../../product/prd.md#contributor).

## Story: Do everything there is to do

> As a contributor, I want Sloperator to find the bugs nobody has fixed, the
> issues nobody has taken and the pull requests that need review or proof, do
> each one properly, and never duplicate someone else's work.

### An item is a gap in the code, an open issue, a pull request to review, or proof missing from my own

A gap is a bug or missing piece Sloperator reproduced itself. An issue is one
an agent can do. A review is of someone else's pull request, tested locally.
Proof is the evidence slop.cash asks for in a pull request's description,
missing from one of the person's own.

```quint
type Kind = Gap | Issue | Review | Proof
type Stage = Unseen | Found | Skipped | Working | Submitted | Done | Dropped
type Item = { kind: Kind, stage: Stage, taken: bool, proved: bool, attempts: int, opensPr: bool }

pure val maxAttempts = 2
pure val initial: Item = { kind: Gap, stage: Unseen, taken: false, proved: false, attempts: 0, opensPr: false }

pure def makesCode(k: Kind): bool = k == Gap or k == Issue
```

### An item someone else already has in hand is skipped

Taken means an open pull request already fixes the gap or closes the issue,
the issue is assigned or claimed, or the pull request is a draft, already
under review or the person's own. Sloperator never opens an issue and never
claims one.

```quint
pure def canFind(i: Item, kind: Kind, taken: bool): bool = i.stage == Unseen
pure def find(i: Item, kind: Kind, taken: bool): Item =
  { ...i, kind: kind, taken: taken, stage: if (taken) Skipped else Found }
pure def alwaysNothingTakenIsWorkedOn(i: Item): bool =
  i.taken implies (i.stage == Skipped or i.stage == Unseen)
```

### Sloperator checks again that the item is free, right before it starts and right before it submits

```quint
pure def canOvertake(i: Item): bool = i.stage == Found or i.stage == Working
pure def overtake(i: Item): Item = { ...i, taken: true, stage: Skipped }
pure def canBegin(i: Item): bool = i.stage == Found
pure def begin(i: Item): Item = { ...i, stage: Working }
```

### Nothing is submitted without proof

For code, proof is the failure reproduced on the base branch and the
repository's required tests passing on the fix. For a review, it is the pull
request checked out and tested. A piece of work that cannot be proved is
tried once more, then dropped: Sloperator never invents work.

```quint
pure def canProve(i: Item): bool = i.stage == Working and not(i.proved)
pure def prove(i: Item): Item = { ...i, proved: true }
pure def canFailToProve(i: Item): bool = i.stage == Working and not(i.proved)
pure def failToProve(i: Item): Item =
  val tried = i.attempts + 1
  { ...i, attempts: tried, stage: if (tried >= maxAttempts) Dropped else Found }
pure def canSubmit(i: Item): bool = i.stage == Working and i.proved
pure def submit(i: Item): Item = { ...i, stage: Submitted, opensPr: makesCode(i.kind) }
pure def alwaysNothingIsSubmittedUnproved(i: Item): bool = (i.stage == Submitted or i.stage == Done) implies i.proved
pure def alwaysAttemptsAreBounded(i: Item): bool = 0 <= i.attempts and i.attempts <= maxAttempts
pure def alwaysAnItemInHandHasAnAttemptLeft(i: Item): bool =
  (i.stage == Working or i.stage == Found or i.stage == Unseen) implies i.attempts < maxAttempts
```

### Only code opens a pull request: a review is posted, and proof is added to the pull request it belongs to

One item opens at most one pull request, with its evidence in the
description.

```quint
pure def alwaysOnlyCodeOpensAPullRequest(i: Item): bool = i.opensPr implies makesCode(i.kind)
pure def alwaysAPullRequestComesWithItsSubmission(i: Item): bool =
  i.opensPr implies (i.stage == Submitted or i.stage == Done)
```

### An item is done once it is submitted and recorded

```quint
pure def canComplete(i: Item): bool = i.stage == Submitted
pure def complete(i: Item): Item = { ...i, stage: Done }
pure def todo(i: Item): bool = i.stage == Found or i.stage == Working
```

### An item can be done, skipped because someone was faster, or dropped

```quint
pure def sometimesDone(i: Item): bool = i.stage == Done and i.opensPr
pure def sometimesAReviewIsDone(i: Item): bool = i.stage == Done and i.kind == Review
pure def sometimesOvertaken(i: Item): bool = i.stage == Skipped and i.proved
pure def sometimesDropped(i: Item): bool = i.stage == Dropped
```
