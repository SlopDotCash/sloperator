# Maintainer

One repository the person maintains and has asked Sloperator to keep
reviewed and merged. Sloperator reads the repository's README,
CONTRIBUTING.md (including `.github/CONTRIBUTING.md`) and AGENTS.md from its
default branch, then the person's own instructions for this project, which come
last and win. Each open pull request has a life of its own
([Pull request](./pr.md)), each open issue watched for bugs has a life of its
own ([Issue](./issue.md)), and so does each branch whose CI it keeps green
([CI watch](./ci.md)).
Why: [PRD, Maintainer](../../product/prd.md#maintainer).

## Story: Follow a repository I maintain

> As a maintainer, I want to pick a repository, say which subscription and
> model works on it and how careful to be, and leave it running, so that open
> pull requests get reviewed, fixed, finished and merged without me.

### A project is its settings and what its loop is doing

Sloperator offers only repositories where the active GitHub account may
merge. A project starts unfollowed and stopped, with no instructions of its
own, no custom close or issue criteria, not watching
issues, and no branch watched: cycling across all signed-in providers when an
account runs out, waiting for CI before it merges, not fixing CI, working on
this Mac, never running an outsider's code here, fixing and merging pull
requests that need changes automatically when allowed, letting insiders'
guarded-file changes be auto-fixed and merged while holding outsiders'
guarded-file changes for the person, and running up to ten pull-request, issue
and CI jobs in parallel. A maintainer run's trace always stays on this Mac,
cleaned ([Traces](../traces/index.md)). Following it gives it its provider's
default model and changes nothing else.

```quint
import index as A from "../accounts/index"

type Phase = Stopped | Watching | Working | Held
type Hold = NotHeld | NoAccount | OutOfUsage | NoGitHub | Offline | ModelUnavailable
type GuardedPolicy = GuardedNone | GuardedInsiders | GuardedAll
type HandlingMode = FixAndMerge | LeaveReview
type CycleScope = CycleAccount | CycleProvider | CycleAll
type Project = { followed: bool, phase: Phase, hold: Hold, provider: A::Provider, account: str, model: str,
  cycleScope: CycleScope, prompt: str, closePrompt: str, watchIssues: bool, issuePrompt: str, waitForCi: bool,
  fixCi: bool, branches: Set[str], inBox: bool, runsOutsideCode: bool, guardedPolicy: GuardedPolicy,
  handlingMode: HandlingMode, parallel: int, beat: int }

pure val minParallel = 1
pure val maxParallel = 10

pure val initial: Project = { followed: false, phase: Stopped, hold: NotHeld, provider: A::Claude, account: "",
  model: "", cycleScope: CycleAll, prompt: "", closePrompt: "", watchIssues: false, issuePrompt: "",
  waitForCi: true, fixCi: false, branches: Set(), inBox: false, runsOutsideCode: false,
  guardedPolicy: GuardedInsiders, handlingMode: FixAndMerge, parallel: maxParallel, beat: 0 }

pure val modelValues = Set("", "opus", "sonnet")
pure val accountValues = Set("", "a")
pure val promptValues = Set("", "Squash everything.")
pure val branchValues = Set("main", "develop")
pure val providerValues = Set(A::Claude, A::ChatGPT)
pure val policyValues = Set(GuardedNone, GuardedInsiders, GuardedAll)
pure val modeValues = Set(FixAndMerge, LeaveReview)
pure val scopeValues = Set(CycleAccount, CycleProvider, CycleAll)
pure val parallelValues = Set(1, 4, 10)
pure val atValues = Set(5, 60, 300)
pure val holdValues = Set(NotHeld, NoAccount, OutOfUsage, ModelUnavailable)

pure def defaultModel(provider: A::Provider): str =
  if (provider == A::Claude) "opus"
  else if (provider == A::ChatGPT) "gpt-6.2-sol"
  else if (provider == A::Grok) "grok-4.7"
  else "gemini-4-neon-high"

pure def canFollow(p: Project): bool = not(p.followed)
pure def follow(p: Project): Project =
  { ...p, followed: true, model: if (p.model == "") defaultModel(p.provider) else p.model }
```

### The person chooses the subscription and the model for each project

The provider is one they hold an account with, and the model one that
provider's plan offers; Sloperator lists both from what is signed in. With no
account named, the project starts on whichever of that provider's accounts is
active, so it follows a switch. Until the person chooses, each provider has a
default model: the latest Opus on Claude (`opus`), Sol 6.2 on ChatGPT
(`gpt-6.2-sol`), Grok 4.7 on Grok Build (`grok-4.7`) and Neon on Antigravity
(`gemini-4-neon-high`). Contributing with no model chosen uses the same ones.

```quint
pure def canSetAgent(p: Project, provider: A::Provider, account: str, model: str): bool = p.followed and model != ""
pure def setAgent(p: Project, provider: A::Provider, account: str, model: str): Project =
  { ...p, provider: provider, account: account, model: model }
```

### The person chooses how accounts cycle when one runs out

When the starting account runs out of usage or lapses, `cycleScope` chooses
how far Sloperator cycles: `CycleAccount` stays on the selected account only;
`CycleProvider` cycles through every ready account of the same provider;
`CycleAll` (the default) cycles through the starting provider's ready accounts
first and then ready accounts across the other providers (Claude, ChatGPT,
Antigravity, and Grok when held), each on its own default model, never passing
one provider's model name to another provider.

```quint
pure def canSetCycleScope(p: Project, scope: CycleScope): bool =
  p.followed and scope != p.cycleScope
pure def setCycleScope(p: Project, scope: CycleScope): Project =
  { ...p, cycleScope: scope }
pure def mayCycleWithinProvider(scope: CycleScope): bool =
  scope == CycleProvider or scope == CycleAll
pure def mayCycleAcrossProviders(scope: CycleScope): bool =
  scope == CycleAll
```

### The person's own instructions for the project are added after the repository's

```quint
pure def canSetPrompt(p: Project, prompt: str): bool = p.followed
pure def setPrompt(p: Project, prompt: str): Project = { ...p, prompt: prompt }
```

### The person can customize pull-request close criteria and watch issues for bugs

The close criteria prompt customizes when pull requests should be closed or
recommended for closing alongside `CONTRIBUTING.md` and `AGENTS.md`. Turning
on issue watching watches open non-PR issues and implements qualifying
AI-resolvable bugs as pull requests according to the project's issue criteria.

```quint
pure def canSetClosePrompt(p: Project, prompt: str): bool = p.followed
pure def setClosePrompt(p: Project, prompt: str): Project = { ...p, closePrompt: prompt }
pure def canSetWatchIssues(p: Project, on: bool): bool = p.followed and on != p.watchIssues
pure def setWatchIssues(p: Project, on: bool): Project = { ...p, watchIssues: on }
pure def canSetIssuePrompt(p: Project, prompt: str): bool = p.followed
pure def setIssuePrompt(p: Project, prompt: str): Project = { ...p, issuePrompt: prompt }
```

### The person chooses whether a merge waits for CI, and whether work runs in a container

Running in a container is offered only while boat.dev is signed in
([boat.dev](../boat/index.md)). Code from an outside contributor's pull
request runs in a container, or not at all, unless the person allows it on
this Mac for this project.

```quint
pure def canSetWaitForCi(p: Project, on: bool): bool = p.followed and on != p.waitForCi
pure def setWaitForCi(p: Project, on: bool): Project = { ...p, waitForCi: on }
pure def canSetInBox(p: Project, on: bool): bool = p.followed and on != p.inBox
pure def setInBox(p: Project, on: bool): Project = { ...p, inBox: on }
pure def canSetRunsOutsideCode(p: Project, on: bool): bool = p.followed and on != p.runsOutsideCode
pure def setRunsOutsideCode(p: Project, on: bool): Project = { ...p, runsOutsideCode: on }
```

### The person chooses whether pull requests that touch guarded files may be auto-fixed and merged

Pull requests that change the files Sloperator and CI take their orders from
(AGENTS.md, CONTRIBUTING.md, workflows, agent settings) follow the project's
guarded-file policy. `GuardedNone` hands every guarded pull request to the
person; `GuardedInsiders` (the default) lets Sloperator auto-fix and merge
guarded pull requests from repository insiders while handing outside
contributors' guarded pull requests to the person; `GuardedAll` lets
Sloperator auto-fix and merge any guarded pull request, while outside code
still obeys container confinement.

```quint
pure def canSetGuardedPolicy(p: Project, policy: GuardedPolicy): bool =
  p.followed and policy != p.guardedPolicy
pure def setGuardedPolicy(p: Project, policy: GuardedPolicy): Project =
  { ...p, guardedPolicy: policy }
```

### The person chooses whether Sloperator fixes pull requests itself or leaves a review for the author

When a pull request needs changes, fails CI after approval, or hits a merge
conflict, the project's handling mode chooses how Sloperator responds.
`FixAndMerge` (the default) lets Sloperator fix and merge pull requests
automatically whenever code execution and guarded-file rules allow, and leaves
an actionable review on GitHub for the author when Sloperator cannot run a fix
itself. `LeaveReview` always posts the review or CI/conflict guidance on
GitHub and waits for the author or their coding agent to push updates, then
re-reviews and merges automatically once the change passes review and CI.

```quint
pure def canSetHandlingMode(p: Project, mode: HandlingMode): bool =
  p.followed and mode != p.handlingMode
pure def setHandlingMode(p: Project, mode: HandlingMode): Project =
  { ...p, handlingMode: mode }
```

### The person chooses whether CI is watched and fixed, and on which branches

Multiple branches may be watched and kept green at once.

```quint
pure def canSetFixCi(p: Project, on: bool): bool = p.followed and on != p.fixCi
pure def setFixCi(p: Project, on: bool): Project = { ...p, fixCi: on }
pure def canWatchBranch(p: Project, branch: str): bool = p.followed and branch != "" and not(p.branches.contains(branch))
pure def watchBranch(p: Project, branch: str): Project = { ...p, branches: p.branches.union(Set(branch)) }
pure def canUnwatchBranch(p: Project, branch: str): bool = p.followed and p.branches.contains(branch)
pure def unwatchBranch(p: Project, branch: str): Project = { ...p, branches: p.branches.exclude(Set(branch)) }
pure def watches(p: Project, branch: str): bool = p.fixCi and p.branches.contains(branch)
```

### The person chooses how many pull-request and CI jobs run in parallel

Up to ten reviews, fixes, merges, and branch CI fixes may run at the same
time, each in its own isolated checkout or boat.dev container.

```quint
pure def canSetParallel(p: Project, parallel: int): bool =
  p.followed and minParallel <= parallel and parallel <= maxParallel and parallel != p.parallel
pure def setParallel(p: Project, parallel: int): Project = { ...p, parallel: parallel }
pure def alwaysParallelIsWithinBounds(p: Project): bool =
  minParallel <= p.parallel and p.parallel <= maxParallel
```

### Unfollowing stops the project and forgets nothing on GitHub

Its pull requests stay as they are; a turn that is running ends first.

```quint
pure def canUnfollow(p: Project): bool = p.followed
pure def unfollow(p: Project): Project = { ...initial, provider: p.provider }
```

## Story: See that it is running

> As a maintainer who left Sloperator running, I want each project to show
> whether it is watching, working, waiting or stopped, and why, so that I
> never wonder whether anything is happening.

### A project runs only once it is followed and has a model, and the person can stop it

```quint
pure def canStart(p: Project): bool = p.followed and p.model != "" and p.phase == Stopped
pure def start(p: Project): Project = { ...p, phase: Watching }
pure def canStop(p: Project): bool = p.phase != Stopped
pure def stop(p: Project): Project = { ...p, phase: Stopped, hold: NotHeld }
pure def alwaysOnlyAFollowedProjectWithAModelRuns(p: Project): bool =
  p.phase != Stopped implies (p.followed and p.model != "")
```

### It watches until there is something to do, works on up to its parallel limit at once, then watches again

```quint
pure def canTake(p: Project): bool = p.phase == Watching
pure def take(p: Project): Project = { ...p, phase: Working }
pure def canWrapUp(p: Project): bool = p.phase == Working
pure def wrapUp(p: Project): Project = { ...p, phase: Watching }
```

### When it cannot work it is held, and says why

No eligible account signed in for the project's cycling scope, every eligible
account out of usage, no GitHub account, no network, or a model the plan no
longer offers. A held project resumes by itself when the cause clears: when an
account comes back, the work it was doing is taken up again. Watched branches
continue polling GitHub CI status even while agent work is held.

```quint
pure def canHoldFor(p: Project, hold: Hold): bool = (p.phase == Watching or p.phase == Working) and hold != NotHeld
pure def holdFor(p: Project, hold: Hold): Project = { ...p, phase: Held, hold: hold }
pure def canRelease(p: Project): bool = p.phase == Held
pure def release(p: Project): Project = { ...p, phase: Watching, hold: NotHeld }
pure def alwaysHeldSaysWhy(p: Project): bool = (p.phase == Held) iff (p.hold != NotHeld)
```

### The loop marks each pass, and a project whose loop went quiet is shown as stalled, never as running

Each pass over the repository marks the time. After two minutes without a
mark the project shows stalled, with the time of the last one.

```quint
type Shown = ShownStopped | ShownWatching | ShownWorking | ShownHeld | ShownStalled
pure val staleAfter = 120
pure def canBeat(p: Project, at: int): bool = p.phase != Stopped and at >= p.beat
pure def beat(p: Project, at: int): Project = { ...p, beat: at }
pure def shown(p: Project, at: int): Shown =
  if (p.phase == Stopped) ShownStopped
  else if (p.phase == Held) ShownHeld
  else if (at - p.beat > staleAfter) ShownStalled
  else if (p.phase == Working) ShownWorking
  else ShownWatching
pure def lawRunningIsShownOnlyAfterARecentMark(p: Project, at: int): bool =
  (shown(p, at) == ShownWatching or shown(p, at) == ShownWorking) implies at - p.beat <= staleAfter
pure def alwaysTheMarkIsNeverNegative(p: Project): bool = p.beat >= 0
```

### A project can be working, watching multiple branches in parallel, and held for usage

```quint
pure def sometimesWorking(p: Project): bool = p.phase == Working and p.fixCi and p.branches.size() > 0
pure def sometimesWatchingMultipleBranches(p: Project): bool = p.fixCi and p.branches.size() > 1
pure def sometimesParallel(p: Project): bool = p.phase == Working and p.parallel == maxParallel
pure def sometimesHeldForUsage(p: Project): bool = p.phase == Held and p.hold == OutOfUsage
pure def sometimesLeaveReview(p: Project): bool = p.followed and p.handlingMode == LeaveReview
pure def sometimesCycleProvider(p: Project): bool = p.followed and p.cycleScope == CycleProvider
pure def sometimesWatchingIssues(p: Project): bool = p.followed and p.watchIssues
```
