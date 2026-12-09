# Subscription accounts

One coding subscription the person signed in to on this Mac: a Claude, ChatGPT,
Grok Build or Antigravity (Google account) plan. Sloperator holds as many of each as the person adds,
either in isolated CLI directories or using the person's existing local CLI profile on this Mac;
this is the record of one. Which of a provider's accounts new work uses, and
what happens when that one runs out, is the [roster](./roster.md).

The sign-in itself is the provider's own, and its tokens stay in the provider's
own store (on macOS, the Keychain for Claude, Codex and Antigravity; mode-0600 files
inside the account's mode-0700 directory for Grok Build): the record holds when
the sign-in lapses, never the token. On Linux, Claude keeps its file in the
account's directory, Codex uses the Secret Service when one runs and that file
otherwise, and an added Antigravity account keeps its file there too, because
Antigravity's Secret Service item is one per person and would make every added
account the local one. Usage is a
whole percent of a window, as the provider reports it, and times are whole
seconds since 1970. Every provider has a long window: a week for Claude,
ChatGPT and Antigravity, and the week or month Grok Build bills by. The
record keeps its length in days, and the screen names it by that length
("Weekly", "Daily", "Monthly"). Why: [PRD, Accounts](../../product/prd.md#accounts).

## Story: See what is left on each account

> As someone who pays for several coding subscriptions, I want each account's
> five-hour and weekly usage and when each resets, so that I know which one to
> work on.

### An account is one provider's sign-in with its five-hour and long windows

A window the provider does not report, or has not reported yet, is unknown:
the screen shows a dash for it, never zero.

```quint
type Provider = Claude | ChatGPT | Grok | Antigravity
type Login = SignedOut | SignedIn | Lapsed
type Said = RanOut | CameBack | SignInAgain
type Account = { provider: Provider, login: Login, session: int, sessionReset: int, long: int, longReset: int,
  longDays: int, expires: int }
type Told = { state: Account, out: List[Said] }

pure val unknown = -1
pure val full = 100
pure val initial: Account = { provider: Claude, login: SignedOut, session: unknown, sessionReset: 0,
  long: unknown, longReset: 0, longDays: 7, expires: 0 }

pure val providerValues = Set(Claude, Grok)
pure val sessionValues = Set(-1, 0, 40, 100)
pure val longValues = Set(-1, 0, 60, 100)
pure val sessionResetValues = Set(0, 50)
pure val longResetValues = Set(0, 90)
pure val longDaysValues = Set(1, 7)
pure val atValues = Set(10, 60, 100)
pure val expiresValues = Set(20, 70)
```

### Claude, ChatGPT and Antigravity have a five-hour window

Grok Build has one pool for its billing period. A Claude, ChatGPT or Antigravity
plan without a five-hour limit reports none.

```quint
pure def hasSession(p: Provider): bool = p == Claude or p == ChatGPT or p == Antigravity
```

### Signing in starts an account with nothing known about its usage

The person signs in through the provider's own page. Signing in again after a
sign-in lapsed keeps the provider the account was added with.

```quint
pure def canSignIn(a: Account, provider: Provider, expires: int): bool =
  expires > 0 and (a.login == SignedOut or (a.login == Lapsed and provider == a.provider))
pure def signIn(a: Account, provider: Provider, expires: int): Account =
  { ...initial, provider: provider, login: SignedIn, expires: expires }
```

### An account has run out when either window is full

It has room while it is signed in and neither window is full; unknown usage
counts as room, since the provider is the one that refuses.

```quint
pure def spent(a: Account): bool = a.session >= full or a.long >= full
pure def room(a: Account): bool = a.login == SignedIn and not(spent(a))
```

### Reading usage replaces what is shown, and says so when the account runs out or comes back

```quint
pure def aPercent(used: int): bool = unknown <= used and used <= full
pure def said(before: Account, after: Account): List[Said] =
  if (room(before) and spent(after)) List(RanOut)
  else if (spent(before) and room(after)) List(CameBack)
  else List()
pure def canReadUsage(a: Account, session: int, sessionReset: int, long: int, longReset: int, longDays: int): bool =
  a.login == SignedIn and aPercent(session) and aPercent(long) and sessionReset >= 0 and longReset >= 0 and
  longDays > 0 and (hasSession(a.provider) or session == unknown)
pure def readUsage(a: Account, session: int, sessionReset: int, long: int, longReset: int, longDays: int): Told =
  val after = { ...a, session: session, sessionReset: sessionReset, long: long, longReset: longReset,
    longDays: longDays }
  { state: after, out: said(a, after) }
```

### A window that passed its reset is empty again

Sloperator does not wait for the next reading to say an account came back:
once the clock passes a used window's known reset, that window is empty. When
a window's reset time is unknown (`0`), passing time does not clear it.

```quint
pure def due(used: int, reset: int, at: int): bool = used > 0 and reset > 0 and at >= reset
pure def canElapse(a: Account, at: int): bool =
  a.login == SignedIn and (due(a.session, a.sessionReset, at) or due(a.long, a.longReset, at))
pure def elapse(a: Account, at: int): Told =
  val after = { ...a, session: if (due(a.session, a.sessionReset, at)) 0 else a.session,
    long: if (due(a.long, a.longReset, at)) 0 else a.long }
  { state: after, out: said(a, after) }
```

### Usage is a percent or unknown, and nothing is shown for an account that is not signed in

```quint
pure def alwaysUsageIsAPercentOrUnknown(a: Account): bool = aPercent(a.session) and aPercent(a.long) and a.longDays > 0
pure def alwaysNoUsageWithoutASignIn(a: Account): bool =
  a.login == SignedOut implies (a.session == unknown and a.long == unknown)
pure def alwaysFiveHourWindowOnlyWhereThereIsOne(a: Account): bool = hasSession(a.provider) or a.session == unknown
```

### Running out is said once, when it happens

```quint
pure def stepRunningOutIsSaid(before: Account, after: Account, out: List[Said]): bool =
  (room(before) and after.login == SignedIn and spent(after)) iff out == List(RanOut)
```

### An account can run out and come back

```quint
pure def sometimesRanOut(a: Account): bool = a.login == SignedIn and spent(a)
pure def sometimesCameBackAfterTheReset(a: Account): bool =
  a.login == SignedIn and a.long == 0 and a.longReset > 0
pure val eval_witness_sometimesCameBackAfterTheReset =
  (("signIn", Claude, 70), ("readUsage", 40, 50, 100, 90, 7), ("elapse", 100))
```

## Story: Stay signed in

> As someone who leaves Sloperator running, I want each sign-in renewed before
> it lapses, so that work never stops to ask me for a password.

### A sign-in is renewed ahead of its expiry, and renewing changes nothing else

Sloperator renews five minutes ahead. A renewal only moves the expiry later.

```quint
pure val renewAhead = 300
pure def renewDue(a: Account, at: int): bool = a.login == SignedIn and at >= a.expires - renewAhead
pure def canRenew(a: Account, expires: int): bool = a.login == SignedIn and expires > a.expires
pure def renew(a: Account, expires: int): Account = { ...a, expires: expires }
pure def stepRenewingKeepsTheAccount(before: Account, via: str, after: Account): bool =
  via == "renew" implies (after == { ...before, expires: after.expires } and after.expires > before.expires)
```

### An added account's agent runs every command as the person

An added Antigravity account keeps its sign-in apart by giving the Antigravity CLI
its own `HOME`, because that is the only place it looks for its file. The
commands the agent runs must not inherit that: each one gets back the person's
own `HOME`, and the person's own SSH marker and `BASH_ENV` (or none, as they had
them), before it starts; the person's `BASH_ENV` is then read the way bash reads
it, with `$HOME` and the like expanded and a missing file skipped quietly. So git, gh, mise and ssh read the person's own files and
keys, follow `~` to the person's home, honour the person's global ignore file,
and commit as the person. A local account, or one whose provider keeps its
sign-in apart without moving `HOME`, changes nothing.

```quint
pure def runsApart(p: Provider, local: bool): bool = p == Antigravity and not(local)
pure def restoresTheTools(p: Provider, local: bool, agent: bool): bool = agent and runsApart(p, local)
```

### An added Codex account keeps its sign-in in the Keychain on a Mac

On a Mac an added Codex account's sign-in stays in the Keychain alone: a locked
or refused Keychain fails the sign-in rather than leaving the token in a file.
Elsewhere Codex uses the Secret Service when one runs and its file in the
account's directory when none does, because a keyring that is not there would
fail every sign-in.

```quint
pure def codexKeyringOnly(onMac: bool): bool = onMac
```

### A sign-in the provider no longer renews has lapsed, and the person is asked to sign in again

Its last usage stays on screen, marked as lapsed.

```quint
pure def canLapse(a: Account): bool = a.login == SignedIn
pure def lapse(a: Account): Told = { state: { ...a, login: Lapsed }, out: List(SignInAgain) }
pure def sometimesLapsed(a: Account): bool = a.login == Lapsed
```

### Removing an account forgets its usage

```quint
pure def canSignOut(a: Account): bool = a.login != SignedOut
pure def signOut(a: Account): Account = { ...initial, provider: a.provider }
```
