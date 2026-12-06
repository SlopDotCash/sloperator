# Maintainer

One repository the person maintains and has asked Sloperator to keep
reviewed and merged. Sloperator reads the repository's README,
CONTRIBUTING.md and AGENTS.md from its default branch, then the person's own
instructions for this project, which come last and win. Each open pull
request has a life of its own ([Pull request](./pr.md)), and so does each
branch whose CI it keeps green ([CI watch](./ci.md)).
Why: [PRD, Maintainer](../../product/prd.md#maintainer).

## Story: Follow a repository I maintain

> As a maintainer, I want to pick a repository, say which subscription and
> model works on it and how careful to be, and leave it running, so that open
> pull requests get reviewed, fixed, finished and merged without me.

### A project is its settings and what its loop is doing

Sloperator offers only repositories where the active GitHub account may
merge. A project starts unfollowed and stopped, with no model or
instructions of its own and no branch watched: waiting for CI before it
merges, not fixing CI, working on this Mac, never running an outsider's code
here, and with its traces setting on. Following it changes nothing else.

```quint
import index as A from "../accounts/index"

type Phase = Stopped | Watching | Working | Held
type Hold = NotHeld | NoAccount | OutOfUsage | NoGitHub | Offline
type Project = { followed: bool, phase: Phase, hold: Hold, provider: A::Provider, account: str, model: str,
  prompt: str, waitForCi: bool, fixCi: bool, branches: Set[str], inBox: bool, runsOutsideCode: bool,
  traces: bool, beat: int }

pure val initial: Project = { followed: false, phase: Stopped, hold: NotHeld, provider: A::Claude, account: "",
  model: "", prompt: "", waitForCi: true, fixCi: false, branches: Set(), inBox: false, runsOutsideCode: false,
  traces: true, beat: 0 }

pure val modelValues = Set("", "opus", "sonnet")
pure val accountValues = Set("", "a")
pure val promptValues = Set("", "Squash everything.")
pure val branchValues = Set("main", "develop")
pure val providerValues = Set(A::Claude, A::ChatGPT)
pure val atValues = Set(5, 60, 300)
pure val holdValues = Set(NotHeld, NoAccount, OutOfUsage)

pure def canFollow(p: Project): bool = not(p.followed)
pure def follow(p: Project): Project = { ...p, followed: true }
```

### The person chooses the subscription and the model for each project

The provider is one they hold an account with, and the model one that
provider's plan offers; Sloperator lists both from what is signed in. With no
account named, the project uses whichever of that provider's accounts is
active, so it follows a switch.

```quint
pure def canSetAgent(p: Project, provider: A::Provider, account: str, model: str): bool = p.followed and model != ""
pure def setAgent(p: Project, provider: A::Provider, account: str, model: str): Project =
  { ...p, provider: provider, account: account, model: model }
```

### The person's own instructions for the project are added after the repository's

```quint
pure def canSetPrompt(p: Project, prompt: str): bool = p.followed
pure def setPrompt(p: Project, prompt: str): Project = { ...p, prompt: prompt }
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

### The person chooses whether CI is watched and fixed, and on which branches

```quint
pure def canSetFixCi(p: Project, on: bool): bool = p.followed and on != p.fixCi
pure def setFixCi(p: Project, on: bool): Project = { ...p, fixCi: on }
pure def canWatchBranch(p: Project, branch: str): bool = p.followed and branch != "" and not(p.branches.contains(branch))
pure def watchBranch(p: Project, branch: str): Project = { ...p, branches: p.branches.union(Set(branch)) }
pure def canUnwatchBranch(p: Project, branch: str): bool = p.followed and p.branches.contains(branch)
pure def unwatchBranch(p: Project, branch: str): Project = { ...p, branches: p.branches.exclude(Set(branch)) }
pure def watches(p: Project, branch: str): bool = p.fixCi and p.branches.contains(branch)
```

### Traces are kept in slop.cash until the person turns that off

The setting says whether the project's traces may leave this Mac. slop.cash
takes a trace only for a contribution's pull request
([Traces](../traces/index.md)), so a maintainer's run stays on this Mac,
cleaned, with the setting on or off, and the setting's label says so.

```quint
pure def canSetTraces(p: Project, on: bool): bool = p.followed and on != p.traces
pure def setTraces(p: Project, on: bool): Project = { ...p, traces: on }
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

### It watches until there is something to do, works on one thing, then watches again

```quint
pure def canTake(p: Project): bool = p.phase == Watching
pure def take(p: Project): Project = { ...p, phase: Working }
pure def canWrapUp(p: Project): bool = p.phase == Working
pure def wrapUp(p: Project): Project = { ...p, phase: Watching }
```

### When it cannot work it is held, and says why

No account signed in with the provider, every account out of usage, no
GitHub account, or no network. A held project resumes by itself when the
cause clears: when an account comes back, the work it was doing is taken up
again.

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

### A project can be working, and can be held for usage

```quint
pure def sometimesWorking(p: Project): bool = p.phase == Working and p.fixCi and p.branches.size() > 0
pure def sometimesHeldForUsage(p: Project): bool = p.phase == Held and p.hold == OutOfUsage
```
