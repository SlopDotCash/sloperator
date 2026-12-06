# GitHub accounts

The GitHub accounts the person signed in to, and which one Sloperator acts as.
Every pull request it reviews, pushes to or merges, and every fork it
contributes from, is that account's. A sign-in is GitHub's own device page:
Sloperator shows a code, the person enters it at github.com, and the token
GitHub returns goes to the macOS Keychain, never into this record. The record
counts the accounts held and names the active one; the list on screen is the
Keychain's. Why: [PRD, GitHub](../../product/prd.md#github).

## Story: Add a GitHub account

> As a maintainer with a personal and a work GitHub account, I want to sign in
> to each, so that Sloperator can act as either.

### The record is how many accounts are signed in, the active one, and a sign-in in progress

An account is named by its GitHub login. The first one added becomes active.

```quint
type Handle = str
type GitHub = { held: int, active: Handle, signingIn: bool }

pure val initial: GitHub = { held: 0, active: "", signingIn: false }

pure val handleValues = Set("ada", "grace", "")
pure val heirValues = Set("", "ada", "grace")
```

### One sign-in runs at a time, and the person can abandon it

The code GitHub gives is good for fifteen minutes; a sign-in whose code ran
out is abandoned the same way.

```quint
pure def canStartSignIn(g: GitHub): bool = not(g.signingIn)
pure def startSignIn(g: GitHub): GitHub = { ...g, signingIn: true }
pure def canAbandonSignIn(g: GitHub): bool = g.signingIn
pure def abandonSignIn(g: GitHub): GitHub = { ...g, signingIn: false }
```

### A finished sign-in adds the account GitHub says it is

Signing in again to an account already held only replaces its token.

```quint
pure def canFinishSignIn(g: GitHub, handle: Handle, known: bool): bool =
  g.signingIn and handle != "" and (known implies g.held > 0) and (handle == g.active implies known)
pure def finishSignIn(g: GitHub, handle: Handle, known: bool): GitHub =
  { held: if (known) g.held else g.held + 1, active: if (g.active == "") handle else g.active, signingIn: false }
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
pure def canChoose(g: GitHub, handle: Handle): bool = handle != "" and handle != g.active and g.held > 1
pure def choose(g: GitHub, handle: Handle): GitHub = { ...g, active: handle }
```

### Removing the active account makes another one active

Sloperator offers the account added first among those left; with none left
there is no active account, and work that needs GitHub waits.

```quint
pure def canRemoveActive(g: GitHub, heir: Handle): bool =
  g.active != "" and heir != g.active and ((heir == "") iff (g.held == 1))
pure def removeActive(g: GitHub, heir: Handle): GitHub = { ...g, held: g.held - 1, active: heir }
pure def canRemoveOther(g: GitHub, handle: Handle): bool = handle != "" and handle != g.active and g.held > 1
pure def removeOther(g: GitHub, handle: Handle): GitHub = { ...g, held: g.held - 1 }
```

### There is an active account whenever the person holds any

```quint
pure def alwaysThereIsAnActiveAccountWheneverOneIsHeld(g: GitHub): bool =
  g.held >= 0 and ((g.active == "") iff (g.held == 0))
```

### The person can switch to their second account

```quint
pure def sometimesSwitched(g: GitHub): bool = g.held > 1 and g.active == "grace"
```
