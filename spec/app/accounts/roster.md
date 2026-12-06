# Roster

The accounts the person holds with one provider, and which of them new work
uses. There is one roster for each provider. It counts how many accounts the
person holds and how many of those have room; which ones they are is each
[account](./index.md)'s own record, where an account is ready while it is
signed in with room and spent otherwise, a lapsed sign-in included.
Sloperator reads those records to say which account an event is about and to
offer a successor: the ready account with the most room left on its tightest
window. Why: [PRD, Accounts](../../product/prd.md#accounts).

## Story: Switch the active account

> As someone with several accounts of one provider, I want to pick which one
> is active at any time, so that I choose whose allowance my work spends.

### A roster counts the accounts held and the ones with room, and names the active one

The first account added becomes the active one, and so does one added while
automatic switching is on and work waits on a spent account. An account is
named by the identifier Sloperator gave it when it was added, never by its
email address.

```quint
type AccountId = str
type Said = Switched | AskedToSwitch | NothingLeft | Resumed
type Roster = { held: int, ready: int, active: AccountId, activeSpent: bool, auto: bool, asking: bool,
  members: Set[AccountId] }
type Told = { state: Roster, out: List[Said] }

pure val initial: Roster = { held: 0, ready: 0, active: "", activeSpent: false, auto: true, asking: false,
  members: Set() }

pure val idValues = Set("a", "b", "c")
pure val heirValues = Set("", "a", "b", "c")

pure def readyOthers(r: Roster): int = r.ready - (if (r.active != "" and not(r.activeSpent)) 1 else 0)
pure def spentOthers(r: Roster): int = r.held - r.ready - (if (r.activeSpent) 1 else 0)
pure def takesOver(r: Roster): bool = r.active == "" or (r.auto and r.activeSpent)
pure def canAdd(r: Roster, id: AccountId): bool = id != "" and not(r.members.contains(id))
pure def add(r: Roster, id: AccountId): Roster =
  val added = r.members.union(Set(id))
  if (takesOver(r)) { ...r, held: r.held + 1, ready: r.ready + 1, active: id, activeSpent: false, asking: false,
    members: added }
  else { ...r, held: r.held + 1, ready: r.ready + 1, members: added }
```

### The person makes any other account they hold active

Picking a ready account answers an open question about a spent one. While
automatic switching is on and an account is ready, a spent one cannot be made
active: work would leave it at once.

```quint
pure def canChoose(r: Roster, id: AccountId, spent: bool): bool =
  id != "" and id != r.active and r.members.contains(id) and
  (if (spent) spentOthers(r) > 0 and (r.ready == 0 or not(r.auto)) else readyOthers(r) > 0)
pure def choose(r: Roster, id: AccountId, spent: bool): Roster =
  { ...r, active: id, activeSpent: spent, asking: r.asking and spent }
```

### Removing the active account makes another one active, a ready one first

With none left there is no active account, and work for this provider waits
for a sign-in.

```quint
pure def heirFits(r: Roster, heir: AccountId, heirSpent: bool): bool =
  if (r.held == 1) heir == "" and not(heirSpent)
  else heir != "" and heir != r.active and r.members.contains(heir) and heirSpent == (readyOthers(r) == 0)
pure def canRemoveActive(r: Roster, heir: AccountId, heirSpent: bool): bool =
  r.active != "" and heirFits(r, heir, heirSpent)
pure def removeActive(r: Roster, heir: AccountId, heirSpent: bool): Roster =
  { ...r, held: r.held - 1, ready: r.ready - (if (r.activeSpent) 0 else 1), active: heir, activeSpent: heirSpent,
    asking: false, members: r.members.exclude(Set(r.active)) }
pure def canRemoveOther(r: Roster, id: AccountId, spent: bool): bool =
  id != "" and id != r.active and r.members.contains(id) and (if (spent) spentOthers(r) > 0 else readyOthers(r) > 0)
pure def removeOther(r: Roster, id: AccountId, spent: bool): Roster =
  { ...r, held: r.held - 1, ready: r.ready - (if (spent) 0 else 1), members: r.members.exclude(Set(id)) }
```

### There is an active account whenever the person holds any, and the counts agree with it

```quint
pure def alwaysThereIsAnActiveAccountWheneverOneIsHeld(r: Roster): bool = (r.active == "") iff (r.held == 0)
pure def alwaysTheCountsAgree(r: Roster): bool =
  0 <= r.ready and r.ready <= r.held and readyOthers(r) >= 0 and spentOthers(r) >= 0 and
  (r.activeSpent implies r.active != "") and (r.active != "" implies r.members.contains(r.active))
```

## Story: Keep working when an account runs out

> As someone who leaves work running, I want Sloperator to tell me when the
> active account runs to zero and move to another of mine by itself, so that
> the work carries on while I am away.

### When the active account runs out, work moves to a ready one, or the person is asked

With automatic switching on, which it is until the person turns it off, work
moves to the ready account Sloperator offers, the turn that was cut short is
run again there, and the person is told it switched. With it off, or with no
ready account left, the active account stays and the person is asked what to
do: sign in with another account, switch by hand, or wait for the reset.

```quint
pure def switches(r: Roster): bool = r.auto and readyOthers(r) > 0
pure def canRunOutActive(r: Roster, heir: AccountId): bool =
  r.active != "" and not(r.activeSpent) and
  (if (switches(r)) heir != "" and heir != r.active and r.members.contains(heir) else heir == "")
pure def runOutActive(r: Roster, heir: AccountId): Told =
  if (heir != "") { state: { ...r, ready: r.ready - 1, active: heir, asking: false }, out: List(Switched) }
  else { state: { ...r, ready: r.ready - 1, activeSpent: true, asking: true },
    out: List(if (readyOthers(r) > 0) AskedToSwitch else NothingLeft) }
```

### An account that is not active runs out silently here

Its own record says so, and the accounts screen shows it.

```quint
pure def canRunOutOther(r: Roster, id: AccountId): bool =
  id != "" and id != r.active and r.members.contains(id) and readyOthers(r) > 0
pure def runOutOther(r: Roster, id: AccountId): Roster = { ...r, ready: r.ready - 1 }
```

### With automatic switching on, work sits on a spent account only when none is ready

```quint
pure def alwaysAutoLeavesNoReadyAccountIdle(r: Roster): bool = (r.auto and r.activeSpent) implies r.ready == 0
```

### The person is asked only about a spent active account

```quint
pure def alwaysAskedOnlyWhenTheActiveAccountIsSpent(r: Roster): bool = r.asking implies r.activeSpent
```

### An account that comes back is ready again, and waiting work resumes on it

When the active account itself comes back, work resumes there. When another
one does while the active account is still spent, automatic switching moves
work to it.

```quint
pure def canComeBackActive(r: Roster): bool = r.activeSpent
pure def comeBackActive(r: Roster): Told =
  { state: { ...r, ready: r.ready + 1, activeSpent: false, asking: false }, out: List(Resumed) }
pure def canComeBackOther(r: Roster, id: AccountId): bool =
  id != "" and id != r.active and r.members.contains(id) and spentOthers(r) > 0
pure def comeBackOther(r: Roster, id: AccountId): Told =
  if (r.auto and r.activeSpent)
    { state: { ...r, ready: r.ready + 1, active: id, activeSpent: false, asking: false }, out: List(Switched) }
  else { state: { ...r, ready: r.ready + 1 }, out: List() }
```

### Turning automatic switching on moves waiting work to a ready account at once

```quint
pure def canSetAuto(r: Roster, on: bool, heir: AccountId): bool =
  on != r.auto and
  (if (on and r.activeSpent and r.ready > 0) heir != "" and heir != r.active and r.members.contains(heir) else heir == "")
pure def setAuto(r: Roster, on: bool, heir: AccountId): Told =
  if (heir != "") { state: { ...r, auto: on, active: heir, activeSpent: false, asking: false }, out: List(Switched) }
  else { state: { ...r, auto: on }, out: List() }
```

### The person can dismiss the question and wait for the reset

```quint
pure def canDismiss(r: Roster): bool = r.asking
pure def dismiss(r: Roster): Roster = { ...r, asking: false }
```

### Whenever work switches by itself, it lands on a ready account, and the person is told

```quint
pure def stepSwitchingLandsOnAReadyAccount(before: Roster, after: Roster, out: List[Said]): bool =
  out == List(Switched) implies (not(after.activeSpent) and after.active != "" and after.active != before.active)
```

### Work can switch by itself, and every account can be spent at once

```quint
pure def sometimesSwitchedByItself(r: Roster): bool =
  r.held > r.ready and not(r.activeSpent) and r.active == "b" and r.auto
pure def sometimesEveryAccountIsSpent(r: Roster): bool = r.asking and r.ready == 0 and r.held > 1
pure val eval_witness_sometimesSwitchedByItself = (("add", "a"), ("add", "b"), ("runOutActive", "b"))
pure val eval_witness_sometimesEveryAccountIsSpent =
  (("add", "a"), ("add", "b"), ("runOutActive", "b"), ("runOutActive", ""))
```
