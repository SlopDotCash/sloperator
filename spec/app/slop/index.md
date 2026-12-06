# slop.cash sign-in

Whether Sloperator may write to slop.cash for the person: record a run and
store its trace. Reading the funded projects needs no sign-in. slop.cash
signs a person in through GitHub, on its own page, and what it grants lasts
ten minutes; Sloperator asks again on the Contributor screen only when
contribution traces wait to be stored, and the person, never the agent,
approves each time.
Why: [PRD, Traces](../../product/prd.md#traces).

## Story: Sign in to slop.cash

> As a contributor, I want to approve Sloperator on slop.cash's own page, so
> that my runs and traces are recorded under my name.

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
