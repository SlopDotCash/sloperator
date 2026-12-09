# CI watch

One branch of a followed repository whose CI Sloperator keeps green: a branch
the person selected, while the project's "watch CI and fix" is on
([Maintainer](./index.md)). Why: [PRD, Maintainer](../../product/prd.md#maintainer).

## Story: Keep CI green on the branches I chose

> As a maintainer, I want a failing build on my main branches fixed without
> me, so that nobody is blocked by a red branch overnight.

### A watched branch is green, red, being fixed, or has a fix proposed

```quint
type Health = Green | Red | Fixing | Proposed | GaveUp
type Watch = { watching: bool, health: Health, attempts: int }

pure val maxAttempts = 10
pure val initial: Watch = { watching: false, health: Green, attempts: 0 }

pure def canSetWatching(w: Watch, on: bool): bool = on != w.watching
pure def setWatching(w: Watch, on: bool): Watch =
  { ...w, watching: on, health: if (w.health == Fixing) Red else w.health }
```

### A failing run on a watched branch is noticed, whoever caused it

A run that fails after a proposed fix merged is a new failure of the same
breakage, and counts against the same ten attempts.

```quint
pure def canGoRed(w: Watch): bool = w.health == Green or w.health == Proposed
pure def goRed(w: Watch): Watch = { ...w, health: if (w.attempts >= maxAttempts) GaveUp else Red }
```

### A fix arrives as a pull request, never as a push to the watched branch

Sloperator reads the failing job's log, makes the fix on a branch of its own,
and opens a pull request against the watched branch, titled the way the
repository asks pull request titles to be written. That pull request is
merged by the same rules as any other ([Pull request](./pr.md)).

```quint
pure def canBeginFix(w: Watch): bool = w.watching and w.health == Red and w.attempts < maxAttempts
pure def beginFix(w: Watch): Watch = { ...w, health: Fixing }
pure def canPropose(w: Watch): bool = w.health == Fixing
pure def propose(w: Watch): Watch = { ...w, health: Proposed, attempts: w.attempts + 1 }
```

### A fix that cannot be found is given up after ten attempts, and the person is told

```quint
pure def canAbandon(w: Watch): bool = w.health == Fixing
pure def abandon(w: Watch): Watch =
  val tried = w.attempts + 1
  { ...w, attempts: tried, health: if (tried >= maxAttempts) GaveUp else Red }
pure def alwaysAttemptsAreBounded(w: Watch): bool = 0 <= w.attempts and w.attempts <= maxAttempts
pure def alwaysAFixInHandHasAnAttemptLeft(w: Watch): bool = w.health == Fixing implies w.attempts < maxAttempts
pure def alwaysOnlyAWatchedBranchIsBeingFixed(w: Watch): bool = w.health == Fixing implies w.watching
pure def alwaysGivenUpOnlyAfterEveryAttempt(w: Watch): bool = w.health == GaveUp implies w.attempts >= maxAttempts
```

### A fix blocked before reaching GitHub does not spend an attempt

When pushing or opening the fix pull request fails because GitHub refused
authentication or OAuth access rather than because no fix was found, the
branch returns to red without counting an attempt.

```quint
pure def canDeferFix(w: Watch): bool = w.health == Fixing
pure def deferFix(w: Watch): Watch = { ...w, health: Red }
pure def stepDeferringAFixCountsNoAttempt(before: Watch, via: str, after: Watch): bool =
  via == "deferFix" implies (after.health == Red and after.attempts == before.attempts)
pure val eval_witness_canDeferFix =
  (("setWatching", true), "goRed", "beginFix", "deferFix")
```

### A passing run clears the count

```quint
pure def canGoGreen(w: Watch): bool = w.health != Green
pure def goGreen(w: Watch): Watch = { ...w, health: Green, attempts: 0 }
```

### A new commit on a watched branch starts fresh

When a new commit lands on a watched branch that was red, had a fix proposed,
or had been given up, Sloperator clears the old attempts and watches the new
commit's CI from a clean state.

```quint
pure def canNewCommit(w: Watch): bool = w.health == Red or w.health == Proposed or w.health == GaveUp
pure def newCommit(w: Watch): Watch = { ...w, health: Green, attempts: 0 }
pure def sometimesResetByNewCommit(w: Watch): bool = w.health == Green and w.attempts == 0 and w.watching
pure val eval_witness_canNewCommit =
  (("setWatching", true), "goRed", "beginFix", "propose", "newCommit")
```

### The person can send a given-up branch back for another round

Sent back, a given-up or proposed branch returns to red with ten fresh tries.

```quint
pure def canRetry(w: Watch): bool = w.health == GaveUp or w.health == Proposed
pure def retry(w: Watch): Watch = { ...w, health: Red, attempts: 0 }
pure def sometimesRetriedAfterGivingUp(w: Watch): bool = w.health == Red and w.attempts == 0 and w.watching
pure val eval_witness_canRetry =
  (("setWatching", true), "goRed",
   "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon",
   "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon",
   "retry")
```

### A red branch can be fixed, and a fix can be given up

```quint
pure def sometimesFixedByItself(w: Watch): bool = w.health == Proposed and w.attempts == 1
pure def sometimesGaveUp(w: Watch): bool = w.health == GaveUp
pure val eval_witness_sometimesGaveUp =
  (("setWatching", true), "goRed",
   "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon",
   "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon", "beginFix", "abandon")
```
