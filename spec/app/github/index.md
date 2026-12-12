# GitHub accounts

The GitHub accounts the person signed in to, and which one Sloperator acts as.
Each followed repository acts as the GitHub account that was active when it was
followed; new follows and contributor forks and pull requests use the active
account. Sloperator offers local GitHub CLI accounts first. Browser sign-in
through the OAuth callback at `app.slop.cash` is optional. Both paths act as
the person and require no repository bot installation. The token goes to
the system keychain (the Keychain on macOS, the Secret Service
on Linux), never into this record. The record tracks the accounts held, which
ones have lapsed, and the active one; the tokens stay in that keychain or in
`gh`. Why: [PRD, GitHub](../../product/prd.md#github).

## Story: Add a GitHub account

> As a maintainer with a personal and a work GitHub account, I want to sign in
> to each, so that Sloperator can act as either.

### The record is how many accounts are signed in, the active one, and a sign-in in progress

An account is named by its GitHub login. The first one added becomes active.

On macOS and Linux, Accounts checks Git and GitHub CLI with `--version`.
For a missing or broken tool the person can choose Install. Sloperator
checks the result again. On macOS the Apple Command Line Tools installer
can require the person to finish a dialog before checking Git again.
If GitHub CLI has no account to add, the person can run `gh auth login`
in a terminal and refresh the list. Picking an account leaves the global
Git configuration and the CLI's active account alone.

```quint
type Handle = str
type GitHub = { held: int, active: Handle, signingIn: bool, handles: Set[Handle], lapsed: Set[Handle] }

pure val initial: GitHub = { held: 0, active: "", signingIn: false, handles: Set(), lapsed: Set() }

pure val handleValues = Set("ada", "grace", "")
pure val heirValues = Set("", "ada", "grace")
```

### One sign-in runs at a time, and the person can abandon it

The sign-in page is good for five minutes; a sign-in that ran out or was
refused is abandoned the same way.

```quint
pure def canStartSignIn(g: GitHub): bool = not(g.signingIn)
pure def startSignIn(g: GitHub): GitHub = { ...g, signingIn: true }
pure def canAbandonSignIn(g: GitHub): bool = g.signingIn
pure def abandonSignIn(g: GitHub): GitHub = { ...g, signingIn: false }
```

### A finished sign-in adds the account GitHub says it is

Signing in again to an account already held replaces its token and clears any
lapse on that account.

```quint
pure def canFinishSignIn(g: GitHub, handle: Handle, known: bool): bool =
  g.signingIn and handle != "" and (known iff g.handles.contains(handle)) and (known implies g.held > 0)
pure def finishSignIn(g: GitHub, handle: Handle, known: bool): GitHub =
  { held: if (known) g.held else g.held + 1, active: if (g.active == "") handle else g.active, signingIn: false,
    handles: g.handles.union(Set(handle)), lapsed: g.lapsed.exclude(Set(handle)) }
```

### A `gh` sign-in is offered for import while GitHub is only rate-limiting it

`gh auth status` marks a sign-in it could not check as an error, and GitHub's
rate limit is one such reason. The token is still good, so that sign-in is
offered for import like one `gh` checked; a sign-in `gh` reports broken for any
other reason is not.

```quint
pure def offersImport(checked: bool, throttled: bool): bool = checked or throttled
```

### A token GitHub no longer accepts has lapsed, and signing in again restores it

When GitHub rejects an account's token with 401, that account is marked lapsed
so projects using it are held and the Accounts screen asks the person to sign in
again.

```quint
pure def canLapse(g: GitHub, handle: Handle): bool =
  handle != "" and g.handles.contains(handle) and not(g.lapsed.contains(handle))
pure def lapse(g: GitHub, handle: Handle): GitHub =
  { ...g, lapsed: g.lapsed.union(Set(handle)) }
pure def usable(g: GitHub, handle: Handle): bool =
  handle != "" and g.handles.contains(handle) and not(g.lapsed.contains(handle))
pure def alwaysOnlyHeldAccountsCanLapse(g: GitHub): bool = g.lapsed.subseteq(g.handles)
pure def sometimesLapsed(g: GitHub): bool = g.lapsed.size() > 0
```

### The person can add two accounts

```quint
pure def sometimesTwoAccounts(g: GitHub): bool = g.held > 1
```

## Story: Switch the active GitHub account

> As someone with several GitHub accounts, I want to choose which one is
> active, so that work is done under the right name.

### The person makes any other account they hold active

```quint
pure def canChoose(g: GitHub, handle: Handle): bool =
  handle != "" and handle != g.active and g.handles.contains(handle) and g.held > 1
pure def choose(g: GitHub, handle: Handle): GitHub = { ...g, active: handle }
```

### Removing the active account makes another one active

Sloperator offers the account added first among those left; with none left
there is no active account, and work that needs GitHub waits.

```quint
pure def canRemoveActive(g: GitHub, heir: Handle): bool =
  g.active != "" and heir != g.active and
  (if (g.held == 1) heir == "" else heir != "" and g.handles.contains(heir))
pure def removeActive(g: GitHub, heir: Handle): GitHub =
  { ...g, held: g.held - 1, active: heir, handles: g.handles.exclude(Set(g.active)),
    lapsed: g.lapsed.exclude(Set(g.active)) }
pure def canRemoveOther(g: GitHub, handle: Handle): bool =
  handle != "" and handle != g.active and g.handles.contains(handle) and g.held > 1
pure def removeOther(g: GitHub, handle: Handle): GitHub =
  { ...g, held: g.held - 1, handles: g.handles.exclude(Set(handle)), lapsed: g.lapsed.exclude(Set(handle)) }
```

### There is an active account whenever the person holds any

```quint
pure def alwaysThereIsAnActiveAccountWheneverOneIsHeld(g: GitHub): bool =
  g.held >= 0 and ((g.active == "") iff (g.held == 0)) and
  (g.active != "" implies g.handles.contains(g.active))
```

### The person can switch to their second account

```quint
pure def sometimesSwitched(g: GitHub): bool = g.held > 1 and g.active == "grace"
```
