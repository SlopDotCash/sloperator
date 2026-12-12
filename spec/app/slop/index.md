# slop.cash sign-in

Whether Sloperator may write to slop.cash for the person: record a run and
store its trace. Reading the funded projects needs no sign-in. slop.cash
signs a person in through GitHub, on its own page, and what it grants lasts
ten minutes. When an eligible trace is due, Sloperator starts sign-in
automatically if needed. GitHub and slop.cash decide whether the person
needs to interact with the page. Sloperator never answers on their behalf.
Why: [PRD, Traces](../../product/prd.md#traces).

## Story: Sign in to slop.cash

> As a contributor, I want Sloperator to upload eligible traces automatically
> under my name, with slop.cash handling sign-in when needed.

### The sign-in is absent, waiting for my approval, or granted until a time

Times are whole seconds since 1970. An approval page is good for five
minutes.

```quint
type Link = SignedOut | Asking | Granted
type Slop = { link: Link, until: int }

pure val initial: Slop = { link: SignedOut, until: 0 }

pure val untilValues = Set(600, 1200)
pure val atValues = Set(100, 600, 1300)

pure def canAsk(s: Slop): bool = s.link == SignedOut
pure def ask(s: Slop): Slop = { ...s, link: Asking }
pure def canGrant(s: Slop, until: int): bool = s.link == Asking and until > 0
pure def grant(s: Slop, until: int): Slop = { link: Granted, until: until }
pure def canGiveUp(s: Slop): bool = s.link == Asking
pure def giveUp(s: Slop): Slop = { ...s, link: SignedOut }
```

### Start sign-in once for eligible traces waiting to upload

When sharing is on, a cleaned and linked contribution that is due for
upload starts sign-in automatically if there is no grant or sign-in in
progress. One request covers all waiting traces. A cancelled, failed or
expired request leaves them here for a manual retry, even across restarts.
A grant or an empty queue clears that reminder. Only slop.cash can grant
access. Before any upload, the GitHub login on the grant must match the
pull request author. An unknown or different login keeps the trace local.

```quint
pure def sameTraceOwner(author: str, login: str): bool =
  author != "" and author == login
pure def startForTraces(s: Slop, sharing: bool, due: bool, requested: bool): bool =
  canAsk(s) and sharing and due and not(requested)
pure def lawOnlyAskOnceForEligibleTraces(s: Slop, sharing: bool, due: bool, requested: bool): bool =
  startForTraces(s, sharing, due, requested) implies
    (s.link == SignedOut and sharing and due and not(requested))
```

### A grant ends at its time, and nothing is written after it

```quint
pure def canExpire(s: Slop, at: int): bool = s.link == Granted and at >= s.until
pure def expire(s: Slop, at: int): Slop = { link: SignedOut, until: 0 }
pure def mayWrite(s: Slop, at: int): bool = s.link == Granted and at < s.until
pure def lawNothingIsWrittenAfterTheGrantEnds(s: Slop, at: int): bool =
  mayWrite(s, at) implies (s.link == Granted and at < s.until)
pure def alwaysAGrantHasAnEnd(s: Slop): bool = (s.link == Granted) iff (s.until > 0)
pure def sometimesGrantedAgain(s: Slop): bool = s.link == Granted and s.until == 1200
```
