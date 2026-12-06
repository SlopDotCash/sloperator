# boat.dev

Whether Sloperator may run work in boat.dev containers, and how large a
machine a job gets. The person signs in to boat.dev through boat's own
command, in the browser; Sloperator never holds a boat token. A job's
container is a [box](./box.md). Sizes and prices are boat's four machine
types. Why: [PRD, Containers](../../product/prd.md#containers).

## Story: Connect boat.dev

> As someone whose Mac slows down under agent work, I want to sign in to
> boat.dev once, so that Sloperator can run work on machines there instead.

### The link is signed out, signing in, or signed in

Sloperator reads who is signed in from boat itself each time it starts and
whenever a boat command is refused, so signing out in a terminal is seen here
too.

```quint
type Link = SignedOut | SigningIn | SignedIn
type Boat = { link: Link, offered: bool }

pure val initial: Boat = { link: SignedOut, offered: false }

pure def canStartSignIn(b: Boat): bool = b.link == SignedOut
pure def startSignIn(b: Boat): Boat = { ...b, link: SigningIn }
pure def canFinishSignIn(b: Boat): bool = b.link != SignedIn
pure def finishSignIn(b: Boat): Boat = { link: SignedIn, offered: true }
pure def canAbandonSignIn(b: Boat): bool = b.link == SigningIn
pure def abandonSignIn(b: Boat): Boat = { ...b, link: SignedOut }
pure def canSignOut(b: Boat): bool = b.link == SignedIn
pure def signOut(b: Boat): Boat = { link: SignedOut, offered: false }
```

### Work is offered a container only while the person is signed in to boat.dev

A project set to run in a container runs on the Mac while the link is down,
and its screen says so: work is never dropped because boat.dev is unreachable.

```quint
type Place = OnThisMac | InABox
pure def placeFor(b: Boat, wantsBox: bool): Place = if (wantsBox and b.link == SignedIn) InABox else OnThisMac
pure def alwaysContainersOnlyWhenSignedIn(b: Boat): bool = b.offered iff b.link == SignedIn
pure def lawNoBoxWithoutASignIn(b: Boat, wantsBox: bool): bool =
  placeFor(b, wantsBox) == InABox implies (wantsBox and b.link == SignedIn)
pure def sometimesSignedIn(b: Boat): bool = b.link == SignedIn
```

## Story: Give each job a machine that fits it

> As the person paying for boat.dev, I want each job on the smallest machine
> that can run it, so that I pay for no more than the work needs.

### A job gets the smallest machine whose memory covers what it needs with a tenth to spare

A price is in thousandths of a dollar per hour. The need is the memory, in gigabytes, of the heaviest command the repository
runs: what its `vibestack.json` asks for, else 6. Nothing is larger than the
largest machine, so a job that needs more runs there and may run out.

```quint
type Size = Small | Standard | Large | XLarge
pure def memoryOf(s: Size): int = if (s == Small) 4 else if (s == Standard) 8 else if (s == Large) 16 else 32
pure def milliDollarsPerHourOf(s: Size): int = if (s == Small) 18 else if (s == Standard) 36 else if (s == Large) 72 else 200
pure def covers(s: Size, needGb: int): bool = memoryOf(s) * 9 >= needGb * 10
pure def sizeFor(needGb: int): Size =
  if (covers(Small, needGb)) Small else if (covers(Standard, needGb)) Standard
  else if (covers(Large, needGb)) Large else XLarge
pure val defaultNeedGb = 6

pure val needGbValues = Set(0, 3, 4, 7, 8, 14, 15, 28, 29, 64)
pure def lawTheMachineCoversTheNeed(needGb: int): bool = needGb <= 28 implies covers(sizeFor(needGb), needGb)
pure def lawNoSmallerMachineWouldDo(needGb: int, smaller: Size): bool =
  (memoryOf(smaller) < memoryOf(sizeFor(needGb))) implies not(covers(smaller, needGb))
pure def lawABiggerNeedNeverGetsASmallerMachine(needGb: int, more: int): bool =
  more >= 0 implies memoryOf(sizeFor(needGb)) <= memoryOf(sizeFor(needGb + more))
```
