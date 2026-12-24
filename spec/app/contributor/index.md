# Contributor

Which funded slop.cash project Sloperator contributes to now. It lists the
projects slop.cash has cleared and funded, takes the one with the largest
monthly pool, does everything there is to do in it
([Work item](./item.md)), and moves to the next. A project's pool is shared
among its contributors by the Points their accepted work earns, so the pool
is what a project pays, not a price for one task. Pools are compared in US
cents; a pool in a token with no dollar price counts as zero, after every
priced one. The queue counts the projects with work left and the ones worked
dry; which they are, and each one's pool, is slop.cash's own list, which
Sloperator reads again before every choice.
Why: [PRD, Contributor](../../product/prd.md#contributor).

## Story: Contribute where it pays most

> As a contributor, I want Sloperator to work the best-funded project first
> and move on when nothing is left there, so that my subscriptions earn the
> most they can while I am away.

### The queue counts the funded projects with work left and the ones worked dry, and names the one in hand

A project is listed while slop.cash shows it active, with its skills
published and its vault holding this month's pool. Sloperator does not take
a project whose maintainer closed intake.

```quint
type ProjectId = str
type Hold = NotHeld | NoAccount | OutOfUsage | NoGitHub | Offline
type Queue = { on: bool, open: int, dry: int, current: ProjectId, pool: int, rival: int, hold: Hold, traces: bool,
  beat: int }

pure val initial: Queue = { on: false, open: 0, dry: 0, current: "", pool: 0, rival: 0, hold: NotHeld, traces: true,
  beat: 0 }

pure val idValues = Set("eliza", "asi", "")
pure val poolValues = Set(0, 500, 9000)
pure val poolsValues = Set(List(), List(500), List(9000, 500))
pure val holdValues = Set(NotHeld, NoAccount, OutOfUsage, NoGitHub, Offline)
pure val atValues = Set(5, 60, 300)

pure def waiting(q: Queue): int = q.open - (if (q.current != "") 1 else 0)
pure def canList(q: Queue): bool = true
pure def list(q: Queue): Queue = { ...q, open: q.open + 1 }
```

### A project that loses its funding or its listing is dropped, in hand or not

Work already submitted there stays submitted; nothing new starts.

```quint
pure def canDelistWaiting(q: Queue): bool = waiting(q) > 0
pure def delistWaiting(q: Queue): Queue = { ...q, open: q.open - 1 }
pure def canDelistDry(q: Queue): bool = q.dry > 0
pure def delistDry(q: Queue): Queue = { ...q, dry: q.dry - 1 }
pure def canDelistCurrent(q: Queue): bool = q.current != ""
pure def delistCurrent(q: Queue): Queue = { ...q, open: q.open - 1, current: "", pool: 0, rival: 0 }
```

### The person turns contributing on and off

Turning it off lets the turn that is running end, then starts nothing new.
The project in hand stays in the queue.

```quint
pure def canSetOn(q: Queue, on: bool): bool = on != q.on
pure def setOn(q: Queue, on: bool): Queue =
  if (on) { ...q, on: true } else { ...q, on: false, current: "", pool: 0, rival: 0, hold: NotHeld }
```

### Storing contribution traces in slop.cash is on until the person turns it off

This is the single setting that decides whether contribution runs may offer
their cleaned traces to slop.cash ([Traces](../traces/index.md)).

```quint
pure def canSetTraces(q: Queue, on: bool): bool = on != q.traces
pure def setTraces(q: Queue, on: bool): Queue = { ...q, traces: on }
```

### When contributing cannot run it is held with a cause, and a quiet loop is shown as stalled

No subscription account signed in, every account out of usage, no GitHub
account, no network, or custom contributor instructions. A custom prompt
never enters the contributor's work. Clear it to resume with the project's
rules. Include the complete README with the contribution rules so a late
restriction is not lost. Maintainer instructions are separate. Each pass marks the time.
After two minutes without a mark the contributor shows stalled.

```quint
type Shown = ShownOff | ShownLooking | ShownWorking | ShownHeld | ShownStalled
pure val staleAfter = 120
pure def contributorPromptAllowed(prompt: str): bool = prompt == ""
pure def canHoldFor(q: Queue, hold: Hold): bool = q.on and hold != NotHeld and q.hold != hold
pure def holdFor(q: Queue, hold: Hold): Queue = { ...q, hold: hold }
pure def canRelease(q: Queue): bool = q.hold != NotHeld
pure def release(q: Queue): Queue = { ...q, hold: NotHeld }
pure def canBeat(q: Queue, at: int): bool = q.on and at >= q.beat
pure def beat(q: Queue, at: int): Queue = { ...q, beat: at }
pure def shown(q: Queue, at: int): Shown =
  if (not(q.on)) ShownOff
  else if (q.hold != NotHeld) ShownHeld
  else if (at - q.beat > staleAfter) ShownStalled
  else if (q.current != "") ShownWorking
  else ShownLooking
pure def alwaysNotHeldWhileOff(q: Queue): bool = q.on or q.hold == NotHeld
pure def alwaysTheMarkIsNeverNegative(q: Queue): bool = q.beat >= 0
pure def lawRunningIsShownOnlyAfterARecentMark(q: Queue, at: int): bool =
  (shown(q, at) == ShownLooking or shown(q, at) == ShownWorking) implies at - q.beat <= staleAfter
pure def sometimesHeldForUsage(q: Queue): bool = q.on and q.hold == OutOfUsage
```

### The highest pool among the projects with work left is the one to beat

```quint
pure def highest(pools: List[int]): int = pools.foldl(0, (top, pool) => if (pool > top) pool else top)
pure def lawTheHighestIsNeverNegative(pools: List[int]): bool = highest(pools) >= 0
pure def lawNoPoolIsAboveTheHighest(pools: List[int], at: int): bool = pools.nthOr(at, 0) <= highest(pools)
```

### Sloperator takes the best-paid project that still has work

It gives the pools of every project with work left, as slop.cash lists them
at that moment, and the queue refuses a project that pays less than the
highest of them.

```quint
pure def canTake(q: Queue, id: ProjectId, pool: int, pools: List[int]): bool =
  q.on and q.hold == NotHeld and q.current == "" and q.open > 0 and id != "" and pool >= highest(pools)
pure def take(q: Queue, id: ProjectId, pool: int, pools: List[int]): Queue =
  { ...q, current: id, pool: pool, rival: highest(pools) }
pure def alwaysTheProjectInHandPaysNoLessThanAnyOther(q: Queue): bool = q.pool >= q.rival and q.rival >= 0
```

### When nothing is left to do in a project, it is worked dry and Sloperator moves on

Nothing left means its inventory holds no item that is still to do
([Work item](./item.md)).

```quint
pure def canDrain(q: Queue): bool = q.current != ""
pure def drain(q: Queue): Queue = { ...q, open: q.open - 1, dry: q.dry + 1, current: "", pool: 0, rival: 0 }
```

### A dry project is looked at again later

New issues and pull requests arrive. Sloperator revisits a dry project each
hour, and at once when slop.cash lists new wanted work for it.

```quint
pure def canRevisit(q: Queue): bool = q.dry > 0
pure def revisit(q: Queue): Queue = { ...q, dry: q.dry - 1, open: q.open + 1 }
```

### The project in hand is a funded one with work left, and only while contributing is on

```quint
pure def alwaysTheProjectInHandHasWorkLeft(q: Queue): bool = waiting(q) >= 0 and q.dry >= 0
pure def alwaysNothingInHandWhileOff(q: Queue): bool = q.on or q.current == ""
```

### Sloperator can move on to a second project, and can run out of work everywhere

```quint
pure def sometimesMovedOn(q: Queue): bool = q.dry > 0 and q.current != ""
pure def sometimesNothingLeftAnywhere(q: Queue): bool = q.on and q.open == 0 and q.dry > 1
pure val eval_witness_sometimesNothingLeftAnywhere =
  (("setOn", true), "list", "list", ("take", "eliza", 9000, List(9000, 500)), "drain",
   ("take", "asi", 500, List(500)), "drain")
```
