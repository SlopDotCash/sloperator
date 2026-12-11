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
verdict and each fix is one try, ten at most. A pull request from outside
the repository's collaborators is marked so when it is first seen, and one
that changes the files Sloperator and CI take their orders from (AGENTS.md,
CONTRIBUTING.md, workflows, agent settings) is marked guarded.

```quint
import index as M from "./index"

type Stage = Unseen | Found | Reviewing | Fixing | WaitingForAuthor | Approved | Merging | Merged | MergedExternally | NeedsPerson | Closed
type Ci = NoChecks | Pending | Passing | Failing
type Verdict = Approve | AskForFix | AskAuthor | Refuse
type CloseReason = NotClosedByReview | Duplicate | Superseded | Useless | Adversarial | OffScope | CustomRule
type Why = NoReason | OutOfAttempts | Refused | Guarded | NeedsABox | MergeRefused | NoVerdict | CannotPush | AuthorOnly
type Pr = { stage: Stage, ci: Ci, head: int, approvedHead: int, attempts: int, why: Why, outside: bool,
  guarded: bool, changesRequested: bool, mergedCi: Ci, mergedWithoutWaiting: bool,
  mergedGuardedPolicy: M::GuardedPolicy, closedBy: CloseReason, races: int }

pure val maxAttempts = 10
pure val initial: Pr = { stage: Unseen, ci: NoChecks, head: 0, approvedHead: -1, attempts: 0, why: NoReason,
  outside: false, guarded: false, changesRequested: false, mergedCi: NoChecks, mergedWithoutWaiting: false,
  mergedGuardedPolicy: M::GuardedNone, closedBy: NotClosedByReview, races: 0 }

pure val guardedPolicyValues = Set(M::GuardedNone, M::GuardedInsiders, M::GuardedAll)
pure val policyValues = Set(M::GuardedNone, M::GuardedInsiders, M::GuardedAll)
pure val handlingModeValues = Set(M::FixAndMerge, M::LeaveReview)
pure val reasonValues = Set(NotClosedByReview, Duplicate, Superseded, Useless, Adversarial, OffScope, CustomRule)

pure def open(p: Pr): bool = p.stage != Unseen and p.stage != Merged and p.stage != MergedExternally and p.stage != Closed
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
refused. The lost review counts as one of the ten tries; once none is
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
  (("see", false, false),
   "beginReview", "loseReview", "beginReview", "loseReview",
   "beginReview", "loseReview", "beginReview", "loseReview",
   "beginReview", "loseReview", "beginReview", "loseReview",
   "beginReview", "loseReview", "beginReview", "loseReview",
   "beginReview", "loseReview", "beginReview", "loseReview")
pure val eval_witness_sometimesApprovedAfterALostReview =
  (("see", false, false), "beginReview", "loseReview", "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge))
```

### An approval is for the commits that were reviewed, and guarded pull requests follow the project's guarded-file policy

A refusal sends the pull request to the person and leaves it open on GitHub.
An approval records the commits it was given, unless the pull request is
guarded and the project's guarded-file policy withholds it (`GuardedNone`
blocks every guarded pull request; `GuardedInsiders` allows insiders and
blocks outside contributors; `GuardedAll` allows all guarded pull requests):
then it goes to the person instead. A request for a fix posts the cleaned
review reasons on GitHub and follows the project's handling mode: under
`LeaveReview`, or whenever guarded-file policy or code-execution confinement
prevents Sloperator from fixing the pull request itself, it enters
`WaitingForAuthor` until the author pushes updates; under `FixAndMerge` when
Sloperator may run the fix, it starts fixing unless tries are used up, in
which case it goes to the person.

```quint
pure def mayTouchGuarded(guarded: bool, outside: bool, policy: M::GuardedPolicy): bool =
  not(guarded) or policy == M::GuardedAll or (policy == M::GuardedInsiders and not(outside))
pure def lawGuardedPolicyControlsGuardedChanges(guarded: bool, outside: bool, policy: M::GuardedPolicy): bool =
  (guarded and policy == M::GuardedNone implies not(mayTouchGuarded(guarded, outside, policy))) and
  (guarded and outside and policy == M::GuardedInsiders implies not(mayTouchGuarded(guarded, outside, policy))) and
  (guarded and not(outside) and policy == M::GuardedInsiders implies mayTouchGuarded(guarded, outside, policy)) and
  (guarded and policy == M::GuardedAll implies mayTouchGuarded(guarded, outside, policy))
pure def handOver(why: Why, p: Pr): Pr = { ...p, stage: NeedsPerson, why: why }
pure def canJudge(p: Pr, verdict: Verdict, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): bool =
  p.stage == Reviewing
pure def judge(p: Pr, verdict: Verdict, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): Pr =
  if (verdict == Refuse) handOver(Refused, p)
  else if (verdict == Approve)
    (if (not(mayTouchGuarded(p.guarded, p.outside, guardedPolicy))) handOver(Guarded, p)
     else { ...p, stage: Approved, approvedHead: p.head })
  else if (verdict == AskAuthor) { ...p, stage: WaitingForAuthor, why: NoReason }
  else if (handlingMode == M::LeaveReview or not(mayTouchGuarded(p.guarded, p.outside, guardedPolicy)) or not(mayRun))
    { ...p, stage: WaitingForAuthor, why: NoReason }
  else if (p.attempts >= maxAttempts) handOver(OutOfAttempts, p)
  else { ...p, stage: Fixing }
```

### A change only its author can make waits for the author, and is never approved

A fix changes only the files on the branch. When a pull request needs what
only its author can give — a new title or description, a sign-off, or
rewritten history — the review says so with a verdict of its own: the reasons
are posted on GitHub and the pull request waits for its author in either
handling mode. It is never approved for that and never handed to a fix. An
edit of its title or description brings it back for review, as new commits do.

```quint
pure def lawAnAuthorOnlyChangeWaitsForTheAuthor(outside: bool, guarded: bool, mayRun: bool,
    guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): bool =
  val after = judge({ ...initial, stage: Reviewing, outside: outside, guarded: guarded }, AskAuthor, mayRun, guardedPolicy, handlingMode)
  after.stage == WaitingForAuthor and after.approvedHead < after.head
pure val eval_witness_sometimesWaitingForAuthorOnAnAuthorOnlyChange =
  (("see", false, false), "beginReview", ("judge", AskAuthor, true, M::GuardedInsiders, M::FixAndMerge))
pure def sometimesWaitingForAuthorOnAnAuthorOnlyChange(p: Pr): bool = p.stage == WaitingForAuthor and p.head == 0
pure def canEdited(p: Pr): bool = p.stage == WaitingForAuthor
pure def edited(p: Pr): Pr = { ...p, stage: Found, why: NoReason }
pure def stepAnEditIsReviewedAgainWithoutATry(before: Pr, via: str, after: Pr): bool =
  via == "edited" implies (after.stage == Found and after.attempts == before.attempts and after.head == before.head)
pure val eval_witness_canEdited =
  (("see", false, false), "beginReview", ("judge", AskAuthor, true, M::GuardedInsiders, M::LeaveReview), "edited")
```

### A pull request Sloperator opened itself never waits for its author

Sloperator's own pull requests are the ones its project's GitHub account
opened, from the repository itself and not a fork, on a branch Sloperator
made for an issue or a failing CI run. When a
review asks one of them for what only its author can give, Sloperator gives
it, and that counts as one of its tries: it rewrites the title or description
on GitHub when the review names a different one, or signs off its own commits
where they stand, without moving them onto a newer base, and pushes them only
if nobody pushed to the branch meanwhile. The pull request is reviewed again
on a later pass, never in the same one. A review that also asks for anything
else, or names nothing that would change, sends it to the person, saying so;
so does running out of tries. It never waits for an author who is itself, and
nobody else's pull request is ever rewritten this way.

```quint
pure def ownPullRequest(openedByThisAccount: bool, onABranchSloperatorMade: bool, fromAFork: bool): bool =
  openedByThisAccount and onABranchSloperatorMade and not(fromAFork)
pure def lawNobodyElsesPullRequestIsItsOwn(openedByThisAccount: bool, onABranchSloperatorMade: bool, fromAFork: bool): bool =
  (not(openedByThisAccount) or not(onABranchSloperatorMade) or fromAFork) implies
    not(ownPullRequest(openedByThisAccount, onABranchSloperatorMade, fromAFork))
pure def authorOnlyOutcome(own: bool, canGive: bool): Stage =
  if (not(own)) WaitingForAuthor else if (canGive) Found else NeedsPerson
pure def lawOwnPullRequestsNeverWaitForTheirAuthor(own: bool, canGive: bool): bool =
  own implies authorOnlyOutcome(own, canGive) != WaitingForAuthor
pure def canAnswerAsAuthor(p: Pr): bool = p.stage == WaitingForAuthor and p.attempts < maxAttempts
pure def answerAsAuthor(p: Pr): Pr = { ...p, stage: Found, why: NoReason, attempts: p.attempts + 1 }
pure def stepAnsweringAsAuthorSpendsATry(before: Pr, via: str, after: Pr): bool =
  via == "answerAsAuthor" implies (after.attempts == before.attempts + 1 and after.stage == Found)
pure def canGiveUpAsAuthor(p: Pr): bool = p.stage == WaitingForAuthor
pure def giveUpAsAuthor(p: Pr): Pr = handOver(AuthorOnly, p)
pure def sometimesAnOwnPullRequestNeedsThePerson(p: Pr): bool = p.stage == NeedsPerson and p.why == AuthorOnly
pure val eval_witness_canAnswerAsAuthor =
  (("see", false, false), "beginReview", ("judge", AskAuthor, true, M::GuardedInsiders, M::FixAndMerge), "answerAsAuthor")
pure val eval_witness_sometimesAnOwnPullRequestNeedsThePerson =
  (("see", false, false), "beginReview", ("judge", AskAuthor, true, M::GuardedInsiders, M::FixAndMerge), "giveUpAsAuthor")
```

### A verdict is posted on a commit once, as GitHub shows it

Sloperator reads the reviews it already left on the pull request. A commit
reviewed again with the same verdict, after a fix that could not be made or
after a restart, gets no second review on GitHub; the log says the review was
already there.

```quint
pure def postsAReview(postedOnThisCommit: Set[Verdict], verdict: Verdict): bool = not(postedOnThisCommit.contains(verdict))
pure def lawAVerdictIsPostedOnACommitOnce(verdict: Verdict): bool =
  postsAReview(Set(), verdict) and not(postsAReview(Set(verdict), verdict))
```

### Sloperator closes a pull request through review only when it is duplicate, superseded, useless, or adversarial

A normal refusal hands the pull request to the person and leaves it open on
GitHub (or recommends closing under `LeaveReview`). Sloperator closes a pull
request itself during review only with one of six explicit reasons for any pull
request — `Duplicate`, `Superseded`, `Useless`, `Adversarial`, `OffScope`
(does not conform to `CONTRIBUTING.md`, `AGENTS.md`, or the repository's
goals), or `CustomRule` (matches the maintainer's custom close criteria).
Approvals, fix requests, and general refusals never close a pull request.

```quint
pure def isReviewCloseReason(reason: CloseReason): bool =
  reason == Duplicate or reason == Superseded or reason == Useless or reason == Adversarial or reason == OffScope or reason == CustomRule
pure def isAllowedCloseReason(outside: bool, reason: CloseReason): bool =
  (outside or not(outside)) and isReviewCloseReason(reason)
pure def canCloseByReview(p: Pr, reason: CloseReason): bool =
  p.stage == Reviewing and isAllowedCloseReason(p.outside, reason)
pure def closeByReview(p: Pr, reason: CloseReason): Pr =
  { ...p, stage: Closed, why: NoReason, closedBy: reason }
pure def alwaysClosedByReviewHasAValidReason(p: Pr): bool =
  p.closedBy != NotClosedByReview implies (p.stage == Closed and isAllowedCloseReason(p.outside, p.closedBy))
pure def stepJudgeNeverClosesAPullRequest(before: Pr, via: str, after: Pr): bool =
  via == "judge" implies after.stage != Closed
pure def stepReviewOnlyClosesWithAValidReason(before: Pr, via: str, after: Pr): bool =
  via == "closeByReview" implies (before.stage == Reviewing and after.stage == Closed and isAllowedCloseReason(before.outside, after.closedBy))
pure def sometimesClosedByReview(p: Pr): bool =
  p.stage == Closed and isReviewCloseReason(p.closedBy)
pure def sometimesOutsideOffScopePrClosed(p: Pr): bool =
  p.stage == Closed and p.outside and p.closedBy == OffScope
pure def sometimesClosedByCustomRule(p: Pr): bool =
  p.stage == Closed and p.closedBy == CustomRule
pure val eval_witness_sometimesClosedByReview =
  (("see", false, false), "beginReview", ("closeByReview", Duplicate))
pure val eval_witness_sometimesOutsideOffScopePrClosed =
  (("see", true, false), "beginReview", ("closeByReview", OffScope))
pure val eval_witness_sometimesClosedByCustomRule =
  (("see", false, false), "beginReview", ("closeByReview", CustomRule))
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

### A fix is pushed to the pull request and reviewed again, at most ten times

A fix that could not be made counts too. A pushed fix is one more commit,
CI starts again on it, and it is reviewed again — including the tenth fix, so
a tenth fix that passes review and CI can merge. If another fix is still
needed after ten tries, or a tenth fix could not be made, the pull request
goes to the person.

```quint
pure def worked(commits: int, p: Pr): Pr =
  val counted = { ...p, attempts: p.attempts + 1, head: p.head + commits, ci: if (commits > 0) Pending else p.ci,
    races: if (commits > 0) 0 else p.races }
  if (commits == 0 and counted.attempts >= maxAttempts) handOver(OutOfAttempts, counted) else { ...counted, stage: Found }
pure def canPushFix(p: Pr): bool = p.stage == Fixing
pure def pushFix(p: Pr): Pr = worked(1, { ...p, guarded: false })
pure def canGiveUpFix(p: Pr): bool = p.stage == Fixing
pure def giveUpFix(p: Pr): Pr = worked(0, p)
```

### A fix that changes the guarded files makes the pull request guarded

Sloperator's own fix can touch the files it and CI take their orders from,
most often a workflow it edited to make CI pass. That fix is pushed like any
other and reviewed again, and the pull request is guarded whenever its current
diff touches guarded files, or cleared when a fix removes every guarded-file
edit, so approval and merge follow the project's guarded-file policy.

```quint
pure def canPushGuardedFix(p: Pr): bool = p.stage == Fixing
pure def pushGuardedFix(p: Pr): Pr = worked(1, { ...p, guarded: true })
pure def stepAGuardedFixGuardsThePullRequest(before: Pr, via: str, after: Pr): bool =
  via == "pushGuardedFix" implies (after.guarded and after.head > before.head)
pure def sometimesAGuardedFixGoesToThePerson(p: Pr): bool =
  p.stage == NeedsPerson and p.why == Guarded and p.attempts > 0
pure val eval_witness_sometimesAGuardedFixGoesToThePerson =
  (("see", false, false), "beginReview", ("judge", AskForFix, true, M::GuardedNone, M::FixAndMerge), "pushGuardedFix", "beginReview",
   ("judge", Approve, true, M::GuardedNone, M::FixAndMerge))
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

### A fix Sloperator cannot run or push waits for the author without spending an attempt

When maintainer edits are disabled on a fork pull request or the project's
guarded-file policy stops Sloperator from modifying the pull request while a
fix is queued, Sloperator posts guidance for the author and waits for new
commits without spending an attempt.

```quint
pure def canDeferToAuthor(p: Pr): bool = p.stage == Fixing
pure def deferToAuthor(p: Pr): Pr = { ...p, stage: WaitingForAuthor, why: NoReason }
pure def stepDeferringToAuthorCountsNoAttempt(before: Pr, via: str, after: Pr): bool =
  via == "deferToAuthor" implies (after.stage == WaitingForAuthor and after.attempts == before.attempts and after.head == before.head)
pure val eval_witness_canDeferToAuthor =
  (("see", false, false), "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "deferToAuthor")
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
pure val eval_witness_canLoseBox = (("see", true, false), "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "loseBox")
```

### CI reports on the newest commits

```quint
pure def canReportCi(p: Pr, ci: Ci): bool = open(p) and ci != p.ci
pure def reportCi(p: Pr, ci: Ci): Pr = { ...p, ci: ci }
```

### A commit too new to have checks yet is still waiting for them

GitHub starts the checks of a pushed commit a few seconds after the push, and
until then reports none. For its first minute after Sloperator first sees a
commit, "no checks" on it is read as checks still pending, so neither a merge
nor a review takes a commit's checks to be absent before they could start.
A commit with no checks after that minute has none.

```quint
pure val checksStartWithin = 60
pure val sinceSeenValues = Set(0, 30, 59, 60, 300)
pure def readCi(reported: Ci, sinceSeen: int): Ci =
  if (reported == NoChecks and sinceSeen < checksStartWithin) Pending else reported
pure def lawNoChecksOnANewCommitIsStillPending(reported: Ci, sinceSeen: int): bool =
  (reported == NoChecks and sinceSeen < checksStartWithin implies readCi(reported, sinceSeen) == Pending) and
  ((reported != NoChecks or sinceSeen >= checksStartWithin) implies readCi(reported, sinceSeen) == reported)
```

### An approved pull request whose CI fails is fixed like any other

Under `FixAndMerge` when Sloperator may run the fix and has tries left, it
enters `Fixing`. Under `LeaveReview`, or whenever Sloperator cannot run the
fix itself, it posts a concise cleaned comment on GitHub and enters
`WaitingForAuthor`. If tries are used up under `FixAndMerge`, it goes to the
person.

```quint
pure def canRepair(p: Pr, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): bool =
  p.stage == Approved and p.ci == Failing
pure def repair(p: Pr, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): Pr =
  if (handlingMode == M::LeaveReview or not(mayTouchGuarded(p.guarded, p.outside, guardedPolicy)) or not(mayRun))
    { ...p, stage: WaitingForAuthor, why: NoReason }
  else if (p.attempts >= maxAttempts) handOver(OutOfAttempts, p)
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

The project's settings say whether a merge waits for CI to finish and whether
guarded pull requests may be merged. Without waiting, a pull request merges
while its checks still run; a check that has already failed, an unresolved
human request for changes, or a guarded change disallowed by the project's
guarded-file policy stops the merge either way.

```quint
pure def canMerge(p: Pr, waitForCi: bool, guardedPolicy: M::GuardedPolicy): bool =
  p.stage == Approved and p.approvedHead == p.head and
  mayTouchGuarded(p.guarded, p.outside, guardedPolicy) and
  not(p.changesRequested) and
  p.ci != Failing and (p.ci != Pending or not(waitForCi))
pure def merge(p: Pr, waitForCi: bool, guardedPolicy: M::GuardedPolicy): Pr =
  { ...p, stage: Merging, mergedCi: p.ci, mergedWithoutWaiting: not(waitForCi), mergedGuardedPolicy: guardedPolicy }
pure def canMerged(p: Pr): bool = p.stage == Merging
pure def merged(p: Pr): Pr = { ...p, stage: Merged }
pure def alwaysOnlyApprovedCommitsMerge(p: Pr): bool =
  (p.stage == Merging or p.stage == Merged) implies
    (p.approvedHead == p.head and mayTouchGuarded(p.guarded, p.outside, p.mergedGuardedPolicy))
pure def alwaysNeverMergedOnFailingCi(p: Pr): bool =
  (p.stage == Merging or p.stage == Merged) implies
    (p.mergedCi != Failing and (p.mergedCi != Pending or p.mergedWithoutWaiting))
```

### A merge GitHub refuses goes to the person

Branch protection, permissions, a queue, or an unresolvable conflict can refuse
it. Sloperator does not try to bypass branch protection or permissions.

```quint
pure def canRefuseMerge(p: Pr): bool = p.stage == Merging
pure def refuseMerge(p: Pr): Pr = handOver(MergeRefused, p)
```

### A merge paused by expected status checks returns to waiting for CI

Right after a push, GitHub can report no checks yet while branch protection
expects required status checks to start. When GitHub refuses a merge because
required status checks are still expected or pending, Sloperator returns the
pull request to `Approved` with `Pending` CI and tries again once checks finish.

```quint
pure def canDeferMerge(p: Pr): bool = p.stage == Merging
pure def deferMerge(p: Pr): Pr = { ...p, stage: Approved, ci: Pending }
pure def stepDeferringMergeWaitsForCi(before: Pr, via: str, after: Pr): bool =
  via == "deferMerge" implies (after.stage == Approved and after.ci == Pending and after.head == before.head)
pure val eval_witness_canDeferMerge =
  (("see", false, false), "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge),
   ("merge", true, M::GuardedInsiders), "deferMerge")
```

### A merge that loses a race for its base branch is asked for again

When another merge or push lands on the base branch while GitHub is merging,
GitHub refuses with "Base branch was modified". Nothing conflicts and the pull
request did not change, so it keeps its approval, its checks and its tries,
and Sloperator asks for the merge again on its next pass. Sloperator merges
into one base branch one pull request at a time, so its own parallel work
does not race itself. A base that keeps moving is asked about six times; after
that the merge goes to the person as refused, saying the base kept moving.
New commits or the person sending it back start the count again.

```quint
pure val maxMergeRaces = 6
pure def canRetryMerge(p: Pr): bool = p.stage == Merging and p.races < maxMergeRaces
pure def retryMerge(p: Pr): Pr = { ...p, stage: Approved, races: p.races + 1 }
pure def stepALostMergeRaceKeepsTheApproval(before: Pr, via: str, after: Pr): bool =
  via == "retryMerge" implies
    (after.stage == Approved and after.approvedHead == before.approvedHead and after.head == before.head and
     after.ci == before.ci and after.attempts == before.attempts and after.races == before.races + 1)
pure def alwaysMergeRacesAreBounded(p: Pr): bool = 0 <= p.races and p.races <= maxMergeRaces
pure def sometimesTheBaseKeptMoving(p: Pr): bool = p.stage == NeedsPerson and p.why == MergeRefused and p.races == maxMergeRaces
pure val eval_witness_canRetryMerge =
  (("see", false, false), "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge),
   ("reportCi", Passing), ("merge", true, M::GuardedInsiders), "retryMerge")
pure val eval_witness_sometimesTheBaseKeptMoving =
  (("see", false, false), "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge),
   ("reportCi", Passing),
   ("merge", true, M::GuardedInsiders), "retryMerge", ("merge", true, M::GuardedInsiders), "retryMerge",
   ("merge", true, M::GuardedInsiders), "retryMerge", ("merge", true, M::GuardedInsiders), "retryMerge",
   ("merge", true, M::GuardedInsiders), "retryMerge", ("merge", true, M::GuardedInsiders), "retryMerge",
   ("merge", true, M::GuardedInsiders), "refuseMerge")
```

### A merge conflict on an approved pull request is resolved as a fix

When an approved pull request conflicts with or falls behind its base branch
before or during merge, Sloperator enters `Fixing` under `FixAndMerge` to merge
the base branch and resolve conflicts, subject to the guarded-file policy,
attempt limit, and code execution rules. Under `LeaveReview`, or whenever
Sloperator cannot run the fix itself, it posts a concise cleaned comment on
GitHub and enters `WaitingForAuthor`. The conflict-resolution commit is pushed,
reviewed, and checked before merging.

```quint
pure def canRepairConflict(p: Pr, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): bool =
  p.stage == Approved or p.stage == Merging
pure def repairConflict(p: Pr, mayRun: bool, guardedPolicy: M::GuardedPolicy, handlingMode: M::HandlingMode): Pr =
  if (handlingMode == M::LeaveReview or not(mayTouchGuarded(p.guarded, p.outside, guardedPolicy)) or not(mayRun))
    { ...p, stage: WaitingForAuthor, why: NoReason }
  else if (p.attempts >= maxAttempts) handOver(OutOfAttempts, p)
  else { ...p, stage: Fixing }
pure def stepConflictRepairRequiresAnAttemptLeft(before: Pr, via: str, after: Pr): bool =
  (via == "repairConflict" and after.stage == Fixing) implies before.attempts < maxAttempts
pure def sometimesConflictResolvedAndMerged(p: Pr): bool =
  p.stage == Merged and p.attempts > 0 and p.head > 0
pure val eval_witness_sometimesConflictResolvedAndMerged =
  (("see", false, false), "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge),
   ("reportCi", Passing), ("merge", true, M::GuardedInsiders),
   ("repairConflict", true, M::GuardedInsiders, M::FixAndMerge), "pushFix", "beginReview",
   ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge), ("reportCi", Passing),
   ("merge", true, M::GuardedInsiders), "merged")
```

### New commits from anyone else void the approval and start the review again

This holds wherever the pull request stands, even with the person, until it
is being merged. CI starts again, and the pull request is guarded or not by
what it changes now. The tries already spent still count.

```quint
pure def canPushed(p: Pr, guarded: bool): bool = open(p) and p.stage != Merging
pure def pushed(p: Pr, guarded: bool): Pr =
  { ...p, stage: Found, why: NoReason, head: p.head + 1, ci: Pending, guarded: guarded, races: 0 }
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

Sent back from `NeedsPerson` or `WaitingForAuthor`, it is reviewed again with
ten fresh tries. GitHub can close an open pull request at any stage.
Sloperator sends one back by itself when its base branch advances, if it went
to the person out of tries or because GitHub refused its merge; never one whose
merge lost the race for a base that kept moving, since a moving base is what
refused it. That one stays with the person until they send it back or new
commits arrive.

```quint
pure def canRetry(p: Pr): bool = p.stage == NeedsPerson or p.stage == WaitingForAuthor
pure def retry(p: Pr): Pr = { ...p, stage: Found, why: NoReason, attempts: 0, races: 0 }
pure def retriesWhenTheBaseAdvances(p: Pr): bool =
  p.stage == NeedsPerson and (p.why == OutOfAttempts or (p.why == MergeRefused and p.races < maxMergeRaces))
pure val racesValues = Set(0, 5, 6)
pure def lawABaseThatKeptMovingIsNotRetriedByItsMovement(races: int): bool =
  races >= maxMergeRaces implies not(retriesWhenTheBaseAdvances({ ...initial, stage: NeedsPerson, why: MergeRefused, races: races }))
pure def canClose(p: Pr): bool = open(p)
pure def close(p: Pr): Pr = { ...p, stage: Closed, why: NoReason, closedBy: NotClosedByReview }
```

### A pull request merged directly on GitHub is recorded as merged externally

When someone else merges an open pull request directly on GitHub, Sloperator
records it as `MergedExternally` rather than `Closed`, keeping merged pull
requests distinct from closed ones without relaxing Sloperator's own merge
invariants.

```quint
pure def canMergeExternally(p: Pr): bool = open(p)
pure def mergeExternally(p: Pr): Pr = { ...p, stage: MergedExternally, why: NoReason, closedBy: NotClosedByReview }
pure def sometimesMergedExternally(p: Pr): bool = p.stage == MergedExternally
pure val eval_witness_sometimesMergedExternally = (("see", false, false), "mergeExternally")
```

### A pull request reopened on GitHub is seen again and reviewed from the start

Whatever was approved before it was closed no longer counts: its commits are
taken as new, its tries start over, and it is guarded or not by what it
changes now.

```quint
pure def canReopen(p: Pr, guarded: bool): bool = p.stage == Closed
pure def reopen(p: Pr, guarded: bool): Pr =
  { ...p, stage: Found, why: NoReason, closedBy: NotClosedByReview, attempts: 0, head: p.head + 1, ci: Pending, guarded: guarded, races: 0 }
pure def stepAClosedPullRequestComesBackOnlyAsNew(before: Pr, after: Pr): bool =
  (before.stage == Closed and after.stage != Closed) implies
    (after.stage == Found and after.attempts == 0 and after.approvedHead < after.head)
pure val eval_witness_canReopen = (("see", false, false), "close", ("reopen", false))
```

### A pull request can merge after a fix, merge without waiting, merge a guarded insider change, and end with the person

```quint
pure def sometimesMergedAfterAFix(p: Pr): bool = p.stage == Merged and p.attempts > 0 and p.mergedCi == Passing
pure def sometimesMergedWithoutWaiting(p: Pr): bool = p.stage == Merged and p.mergedCi == Pending
pure def sometimesInsiderGuardedPrMerges(p: Pr): bool =
  p.stage == Merged and p.guarded and not(p.outside) and p.mergedGuardedPolicy == M::GuardedInsiders
pure def sometimesOutOfAttempts(p: Pr): bool = p.stage == NeedsPerson and p.why == OutOfAttempts
pure val eval_witness_sometimesOutOfAttempts =
  (("see", false, false),
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix",
   "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "giveUpFix")
pure val eval_witness_sometimesMergedAfterAFix =
  (("see", false, false), "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::FixAndMerge), "pushFix", "beginReview",
   ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge), ("reportCi", Passing), ("merge", true, M::GuardedInsiders), "merged")
pure val eval_witness_sometimesInsiderGuardedPrMerges =
  (("see", false, true), "beginReview", ("judge", Approve, true, M::GuardedInsiders, M::FixAndMerge), ("reportCi", Passing),
   ("merge", true, M::GuardedInsiders), "merged")
```

### A pull request can wait for its author and merge once updated

```quint
pure def sometimesWaitingForAuthor(p: Pr): bool = p.stage == WaitingForAuthor
pure def sometimesMergedAfterAuthorPush(p: Pr): bool = p.stage == Merged and p.head > 0 and p.attempts == 0
pure val eval_witness_sometimesWaitingForAuthor =
  (("see", false, false), "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::LeaveReview))
pure val eval_witness_sometimesMergedAfterAuthorPush =
  (("see", false, false), "beginReview", ("judge", AskForFix, true, M::GuardedInsiders, M::LeaveReview), ("pushed", false), "beginReview",
   ("judge", Approve, true, M::GuardedInsiders, M::LeaveReview), ("reportCi", Passing), ("merge", true, M::GuardedInsiders), "merged")
```
