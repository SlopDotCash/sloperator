# Box

One boat.dev machine running one project's work. Sloperator makes a box when
a job is placed in a container, reuses it for the next job of the same
project, and stops it once it has sat idle. Times are whole seconds. A box
always has a time to live on boat's side, so one that Sloperator loses track
of stops by itself. Why: [PRD, Containers](../../product/prd.md#containers).

## Story: Run a job off my Mac

> As someone running agents all day, I want each project's work on its own
> machine in the cloud, so that my Mac stays quiet and one project's code
> never touches another's.

### A box starts, takes one job at a time, and is stopped

```quint
import index as B from "./index"

type Phase = NoBox | Starting | Idle | Busy | Stopping
type Box = { phase: Phase, size: B::Size, idleFor: int, upFor: int, milliDollarSeconds: int, jobs: int,
  failedStart: bool }

pure val idleLimit = 600
pure val initial: Box = { phase: NoBox, size: B::Small, idleFor: 0, upFor: 0, milliDollarSeconds: 0, jobs: 0,
  failedStart: false }

pure val secondsValues = Set(1, 300, 600)
pure val needGbValues = Set(0, 3, 6, 12, 28, 64)

pure def up(b: Box): bool = b.phase == Idle or b.phase == Busy or b.phase == Stopping
pure def canStart(b: Box, needGb: int): bool = b.phase == NoBox and needGb >= 0
pure def start(b: Box, needGb: int): Box =
  { ...b, phase: Starting, size: B::sizeFor(needGb), idleFor: 0, failedStart: false }
pure def canCameUp(b: Box): bool = b.phase == Starting
pure def cameUp(b: Box): Box = { ...b, phase: Idle }
```

### A box that does not come up leaves the job on the Mac

boat may have no machine free, or the plan may refuse the size. The job then
runs on the Mac, and its log says why.

```quint
pure def canFailToStart(b: Box): bool = b.phase == Starting
pure def failToStart(b: Box): Box = { ...b, phase: NoBox, failedStart: true }
pure def sometimesAStartFails(b: Box): bool = b.failedStart
```

### A start cut short is abandoned, and the box can be started again

Quitting Sloperator while a box starts leaves nobody waiting for it. On the
next launch the start is abandoned: nothing failed, so the box does not say
that its last start did, and its next job starts it afresh. A machine that
did come up on boat's side stops by its own time to live.

```quint
pure def canAbandonStart(b: Box): bool = b.phase == Starting
pure def abandonStart(b: Box): Box = { ...b, phase: NoBox, idleFor: 0 }
pure def stepAnAbandonedStartIsNotAFailedOne(before: Box, via: str, after: Box): bool =
  via == "abandonStart" implies (after.phase == NoBox and after.failedStart == before.failedStart)
pure val eval_witness_canAbandonStart = (("start", 4), "abandonStart")
```

### Only an idle box that fits the job takes it, and it is idle again when the job ends

An idle box is reused only while its memory is at least the machine size the
job needs; a larger job stops the smaller box and starts one that fits.

```quint
pure def fits(s: B::Size, needGb: int): bool = B::memoryOf(s) >= B::memoryOf(B::sizeFor(needGb))
pure def canBegin(b: Box, needGb: int): bool = b.phase == Idle and needGb >= 0 and fits(b.size, needGb)
pure def begin(b: Box, needGb: int): Box = { ...b, phase: Busy, idleFor: 0 }
pure def canFinish(b: Box): bool = b.phase == Busy
pure def finish(b: Box): Box = { ...b, phase: Idle, idleFor: 0, jobs: b.jobs + 1 }
pure def lawAFittingBoxCoversTheNeed(s: B::Size, needGb: int): bool =
  (needGb <= 28 and fits(s, needGb)) implies B::covers(s, needGb)
pure def sometimesReusedForASecondJob(b: Box): bool = b.jobs > 1
```

### Time counts what the box costs, and how long it has sat idle

A box accrues cost at its current size's list price from the moment it is up
until it is stopped, so restarting at a smaller size never reduces what was
already spent. The figure is estimated compute uptime only: boat.dev
extra-start and saved-snapshot fees are excluded, and boat's invoice is the
authority.

```quint
pure def canElapse(b: Box, seconds: int): bool = seconds > 0 and up(b)
pure def elapse(b: Box, seconds: int): Box =
  { ...b, upFor: b.upFor + seconds,
    milliDollarSeconds: b.milliDollarSeconds + seconds * B::milliDollarsPerHourOf(b.size),
    idleFor: if (b.phase == Idle) b.idleFor + seconds else b.idleFor }
pure def costCents(b: Box): int = b.milliDollarSeconds / 36000
```

### A box idle for ten minutes is stopped, and one with a job is never stopped by the clock

The person can stop an idle box at any time. Stopping keeps its disk, so the
next job of the project starts warm.

```quint
pure def canStop(b: Box): bool = b.phase == Idle
pure def stop(b: Box): Box = { ...b, phase: Stopping }
pure def canStopped(b: Box): bool = b.phase == Stopping
pure def stopped(b: Box): Box = { ...b, phase: NoBox, idleFor: 0 }
pure def overdue(b: Box): bool = b.phase == Idle and b.idleFor >= idleLimit
pure def stepOnlyAnIdleBoxIsStopped(before: Box, via: str, after: Box): bool =
  after.phase == Stopping implies (before.phase == Idle or before.phase == Stopping)
```

### A box lost while it works leaves its job to be run again

boat can reclaim a machine, and the network can drop. The job is not lost:
it is placed again, as a new job.

```quint
pure def canLose(b: Box): bool = up(b) or b.phase == Starting
pure def lose(b: Box): Box = { ...b, phase: NoBox, idleFor: 0 }
```

### Counts never go backwards or below zero, and only an idle box counts idle time

```quint
pure def alwaysCountsAreNeverNegative(b: Box): bool =
  b.idleFor >= 0 and b.upFor >= 0 and b.milliDollarSeconds >= 0 and b.jobs >= 0
pure def alwaysOnlyAnIdleBoxCountsIdleTime(b: Box): bool = b.phase == Idle or b.phase == Stopping or b.idleFor == 0
pure def stepTheBillNeverShrinks(before: Box, after: Box): bool =
  after.upFor >= before.upFor and after.milliDollarSeconds >= before.milliDollarSeconds and
  costCents(after) >= costCents(before) and after.jobs >= before.jobs
```

### An idle box past its limit is stopped

```quint
pure def leadsToAnOverdueBoxStops(b: Box, later: Box): bool = overdue(b) implies not(overdue(later))
pure val fair_stop = "weak"
```
