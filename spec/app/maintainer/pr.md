# Pull request

One open pull request of a followed repository, from the moment Sloperator
sees it until it is merged, closed, or handed to the person. The agent that
reviews and fixes never holds the right to merge: Sloperator itself asks
GitHub to merge, for the exact commit that was approved, once the rules here
allow it. Why: [PRD, Maintainer](../../product/prd.md#maintainer).

## Story: Review, fix, finish and merge

> As a maintainer, I want each open pull request reviewed against my
> repository's rules, fixed where it falls short, and merged once it is
> right, so that the queue empties without me.

### A pull request is its stage, its commits, its checks and how often Sloperator has worked on it

Commits are counted: each push is one more. Each review that gives no
verdict and each fix is one try, three at most. A pull request from outside
the repository's collaborators is marked so when it is first seen, and one
that changes the files Sloperator and CI take their orders from (AGENTS.md,
CONTRIBUTING.md, workflows, agent settings) is marked guarded.

```quint
type Stage = Unseen | Found | Reviewing | Fixing | Approved | Merging | Merged | NeedsPerson | Closed
type Ci = NoChecks | Pending | Passing | Failing
type Verdict = Approve | AskForFix | Refuse
type Why = NoReason | OutOfAttempts | Refused | Guarded | NeedsABox | MergeRefused | NoVerdict | CannotPush
type Pr = { stage: Stage, ci: Ci, head: int, approvedHead: int, attempts: int, why: Why, outside: bool,
  guarded: bool, changesRequested: bool, mergedCi: Ci, mergedWithoutWaiting: bool }

pure val maxAttempts = 3
pure val initial: Pr = { stage: Unseen, ci: NoChecks, head: 0, approvedHead: -1, attempts: 0, why: NoReason,
  outside: false, guarded: false, changesRequested: false, mergedCi: NoChecks, mergedWithoutWaiting: false }

pure def open(p: Pr): bool = p.stage != Unseen and p.stage != Merged and p.stage != Closed
pure def canSee(p: Pr, outside: bool, guarded: bool): bool = p.stage == Unseen
pure def see(p: Pr, outside: bool, guarded: bool): Pr = { ...p, stage: Found, outside: outside, guarded: guarded }
```

### Sloperator reviews a pull request it has found, and the review ends in a verdict

The review reads the change against the repository's rules and the person's
instructions, and never runs the change's code.

```quint
pure def canBeginReview(p: Pr): bool = p.stage == Found
pure def beginReview(p: Pr): Pr = { ...p, stage: Reviewing }
```

### A review that ends without a verdict is run again, and after the last try the pull request goes to the person

An agent can stop short, or end with something that is not a verdict.
Nothing was judged, so nothing is posted to the pull request and it is not
refused. The lost review counts as one of the three tries; once none is
left the pull request waits for the person, and says that its review gave
no verdict.

```quint
pure def canLoseReview(p: Pr): bool = p.stage == Reviewing
pure def loseReview(p: Pr): Pr =
  val tried = if (p.attempts >= maxAttempts) p.attempts else p.attempts + 1
  if (tried >= maxAttempts) handOver(NoVerdict, { ...p, attempts: tried }) else { ...p, attempts: tried, stage: Found }
pure def stepOnlyAVerdictRefuses(before: Pr, via: str, after: Pr): bool =
  (after.why == Refused and before.why != Refused) implies via == "judge"
pure def sometimesAReviewGaveNoVerdict(p: Pr): bool = p.stage == NeedsPerson and p.why == NoVerdict
pure def sometimesApprovedAfterALostReview(p: Pr): bool = p.stage == Approved and p.attempts > 0 and p.head == 0
pure val eval_witness_sometimesAReviewGaveNoVerdict =
  (("see", false, false), "beginReview", "loseReview", "beginReview", "loseReview", "beginReview", "loseReview")
pure val eval_witness_sometimesApprovedAfterALostReview =
  (("see", false, false), "beginReview", "loseReview", "beginReview", ("judge", Approve, true))
```

### An approval is for the commits that were reviewed, and a guarded pull request goes to the person

A refusal sends the pull request to the person. An approval records the
commits it was given, unless the pull request is guarded: then it goes to the
person instead. A request for a fix starts one, unless the tries are used up
or the code may not run where the work is placed; then it goes to the person.

```quint
pure def handOver(why: Why, p: Pr): Pr = { ...p, stage: NeedsPerson, why: why }
pure def canJudge(p: Pr, verdict: Verdict, mayRun: bool): bool = p.stage == Reviewing
pure def judge(p: Pr, verdict: Verdict, mayRun: bool): Pr =
  if (verdict == Refuse) handOver(Refused, p)
  else if (verdict == Approve)
    (if (p.guarded) handOver(Guarded, p) else { ...p, stage: Approved, approvedHead: p.head })
  else if (p.attempts >= maxAttempts) handOver(OutOfAttempts, p)
  else if (not(mayRun)) handOver(NeedsABox, p)
  else { ...p, stage: Fixing }
```

### A fix runs the code, so an outsider's code is fixed only in a container or with the person's leave

Sloperator works out whether it may run the code from where the work is
placed and the project's setting, and the pull request waits for the person
when it may not.

```quint
pure def mayRunCode(outside: bool, inABox: bool, runsOutsideCode: bool): bool =
  not(outside) or inABox or runsOutsideCode
pure def lawOutsideCodeNeverRunsOnTheMacUnasked(outside: bool, inABox: bool, runsOutsideCode: bool): bool =
  (outside and not(inABox) and not(runsOutsideCode)) implies not(mayRunCode(outside, inABox, runsOutsideCode))
```

### A fix is pushed to the pull request and reviewed again, at most three times

A fix that could not be made counts too. A pushed fix is one more commit,
CI starts again on it, and it is reviewed again — including the third fix, so
a third fix that passes review and CI can merge. If another fix is still
needed after three tries, or a third fix could not be made, the pull request
goes to the person.

```quint
pure def worked(commits: int, p: Pr): Pr =
  val counted = { ...p, attempts: p.attempts + 1, head: p.head + commits, ci: if (commits > 0) Pending else p.ci }
  if (commits == 0 and counted.attempts >= maxAttempts) handOver(OutOfAttempts, counted) else { ...counted, stage: Found }
pure def canPushFix(p: Pr): bool = p.stage == Fixing
pure def pushFix(p: Pr): Pr = worked(1, p)
pure def canGiveUpFix(p: Pr): bool = p.stage == Fixing
pure def giveUpFix(p: Pr): Pr = worked(0, p)
```

### A fix that changes the guarded files makes the pull request guarded

Sloperator's own fix can touch the files it and CI take their orders from,
most often a workflow it edited to make CI pass. That fix is pushed like any
other and reviewed again, and the pull request is guarded from then on, so
an approval sends it to the person instead of merging.

```quint
pure def canPushGuardedFix(p: Pr): bool = p.stage == Fixing
pure def pushGuardedFix(p: Pr): Pr = worked(1, { ...p, guarded: true })
pure def stepAGuardedFixGuardsThePullRequest(before: Pr, via: str, after: Pr): bool =
  via == "pushGuardedFix" implies (after.guarded and after.head > before.head)
pure def sometimesAGuardedFixGoesToThePerson(p: Pr): bool =
  p.stage == NeedsPerson and p.why == Guarded and p.attempts > 0
pure val eval_witness_sometimesAGuardedFixGoesToThePerson =
  (("see", false, false), "beginReview", ("judge", AskForFix, true), "pushGuardedFix", "beginReview",
   ("judge", Approve, true))
```

### A fix that cannot be pushed goes to the person

A pull request from a fork takes a maintainer's push only while its author
allows that. Where GitHub refuses the push the fix stays on this Mac, and
the pull request waits for the person and says that it could not be pushed.

```quint
pure def canRefusePush(p: Pr): bool = p.stage == Fixing
pure def refusePush(p: Pr): Pr = handOver(CannotPush, p)
pure def sometimesAFixCouldNotBePushed(p: Pr): bool = p.stage == NeedsPerson and p.why == CannotPush
```

### An outsider's fix whose box cannot be had waits for the person

A box can fail to start after the review asked for a fix: the plan's limit,
boat signed out, the container setting turned off. No fix ran, so none is
counted. The pull request leaves the fix and waits for the person, saying it
needs a box.

```quint
pure def canLoseBox(p: Pr): bool = p.stage == Fixing and p.outside
pure def loseBox(p: Pr): Pr = handOver(NeedsABox, p)
pure def stepLosingABoxCountsNoAttempt(before: Pr, via: str, after: Pr): bool =
  via == "loseBox" implies (after.attempts == before.attempts and after.head == before.head)
pure val eval_witness_canLoseBox = (("see", true, false), "beginReview", ("judge", AskForFix, true), "loseBox")
```

### CI reports on the newest commits

```quint
pure def canReportCi(p: Pr, ci: Ci): bool = open(p) and ci != p.ci
pure def reportCi(p: Pr, ci: Ci): Pr = { ...p, ci: ci }
```

### An approved pull request whose CI fails is fixed like any other

```quint
pure def canRepair(p: Pr, mayRun: bool): bool = p.stage == Approved and p.ci == Failing
pure def repair(p: Pr, mayRun: bool): Pr =
  if (p.attempts >= maxAttempts) handOver(OutOfAttempts, p)
  else if (not(mayRun)) handOver(NeedsABox, p)
  else { ...p, stage: Fixing }
```

### A human reviewer's unresolved request for changes stops the merge

While any human reviewer's latest review on GitHub requests changes,
Sloperator does not merge the pull request even when its own review approved
it and CI passes.

```quint
pure def canReportChangesRequested(p: Pr, requested: bool): bool =
  open(p) and p.stage != Merging and requested != p.changesRequested
pure def reportChangesRequested(p: Pr, requested: bool): Pr = { ...p, changesRequested: requested }
pure def alwaysNeverMergedWithChangesRequested(p: Pr): bool =
  (p.stage == Merging or p.stage == Merged) implies not(p.changesRequested)
pure def sometimesHeldByChangesRequested(p: Pr): bool = p.stage == Approved and p.changesRequested
```

### Sloperator merges only what it approved, never on failing CI, and waits for CI unless told not to

The project's setting says whether a merge waits for CI to finish. Without
waiting, a pull request merges while its checks still run; a check that has
already failed, or an unresolved human request for changes, stops the merge
either way.

```quint
pure def canMerge(p: Pr, waitForCi: bool): bool =
  p.stage == Approved and p.approvedHead == p.head and not(p.guarded) and not(p.changesRequested) and
  p.ci != Failing and (p.ci != Pending or not(waitForCi))
pure def merge(p: Pr, waitForCi: bool): Pr =
  { ...p, stage: Merging, mergedCi: p.ci, mergedWithoutWaiting: not(waitForCi) }
pure def canMerged(p: Pr): bool = p.stage == Merging
pure def merged(p: Pr): Pr = { ...p, stage: Merged }
pure def alwaysOnlyApprovedCommitsMerge(p: Pr): bool =
  (p.stage == Merging or p.stage == Merged) implies (p.approvedHead == p.head and not(p.guarded))
pure def alwaysNeverMergedOnFailingCi(p: Pr): bool =
  (p.stage == Merging or p.stage == Merged) implies
    (p.mergedCi != Failing and (p.mergedCi != Pending or p.mergedWithoutWaiting))
```

### A merge GitHub refuses goes to the person

Branch protection, a conflict or a queue can refuse it. Sloperator does not
try to get around the refusal.

```quint
pure def canRefuseMerge(p: Pr): bool = p.stage == Merging
pure def refuseMerge(p: Pr): Pr = handOver(MergeRefused, p)
```

### New commits from anyone else void the approval and start the review again

This holds wherever the pull request stands, even with the person, until it
is being merged. CI starts again, and the pull request is guarded or not by
what it changes now. The tries already spent still count.

```quint
pure def canPushed(p: Pr, guarded: bool): bool = open(p) and p.stage != Merging
pure def pushed(p: Pr, guarded: bool): Pr =
  { ...p, stage: Found, why: NoReason, head: p.head + 1, ci: Pending, guarded: guarded }
pure def alwaysAnApprovalIsNeverAheadOfTheCommits(p: Pr): bool = p.approvedHead <= p.head and p.head >= 0
pure def stepNewCommitsVoidTheApproval(before: Pr, after: Pr): bool =
  after.head > before.head implies after.approvedHead < after.head
```

### Work on one pull request is bounded, and a pull request with the person always says why

```quint
pure def alwaysAttemptsAreBounded(p: Pr): bool = 0 <= p.attempts and p.attempts <= maxAttempts
pure def alwaysAFixInHandHasAnAttemptLeft(p: Pr): bool = p.stage == Fixing implies p.attempts < maxAttempts
pure def alwaysWaitingForThePersonSaysWhy(p: Pr): bool = (p.stage == NeedsPerson) iff (p.why != NoReason)
```

### The person can send a pull request back for another round, and GitHub can close it

Sent back, it is reviewed again with three fresh tries. GitHub can close an
open pull request at any stage.

```quint
pure def canRetry(p: Pr): bool = p.stage == NeedsPerson
pure def retry(p: Pr): Pr = { ...p, stage: Found, why: NoReason, attempts: 0 }
pure def canClose(p: Pr): bool = open(p)
pure def close(p: Pr): Pr = { ...p, stage: Closed, why: NoReason }
```

### A pull request reopened on GitHub is seen again and reviewed from the start

Whatever was approved before it was closed no longer counts: its commits are
taken as new, its tries start over, and it is guarded or not by what it
changes now.

```quint
pure def canReopen(p: Pr, guarded: bool): bool = p.stage == Closed
pure def reopen(p: Pr, guarded: bool): Pr =
  { ...p, stage: Found, why: NoReason, attempts: 0, head: p.head + 1, ci: Pending, guarded: guarded }
pure def stepAClosedPullRequestComesBackOnlyAsNew(before: Pr, after: Pr): bool =
  (before.stage == Closed and after.stage != Closed) implies
    (after.stage == Found and after.attempts == 0 and after.approvedHead < after.head)
pure val eval_witness_canReopen = (("see", false, false), "close", ("reopen", false))
```

### A pull request can merge after a fix, merge without waiting, and end with the person

```quint
pure def sometimesMergedAfterAFix(p: Pr): bool = p.stage == Merged and p.attempts > 0 and p.mergedCi == Passing
pure def sometimesMergedWithoutWaiting(p: Pr): bool = p.stage == Merged and p.mergedCi == Pending
pure def sometimesOutOfAttempts(p: Pr): bool = p.stage == NeedsPerson and p.why == OutOfAttempts
pure val eval_witness_sometimesMergedAfterAFix =
  (("see", false, false), "beginReview", ("judge", AskForFix, true), "pushFix", "beginReview",
   ("judge", Approve, true), ("reportCi", Passing), ("merge", true), "merged")
```
