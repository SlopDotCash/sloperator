# Terminal

Sloperator in a terminal, on macOS and on Linux: the same engine, the same
rules and the same loops as the window ([App](../app/)), shown in one
keyboard-driven screen. Each area of the window has its place here:
Accounts (GitHub, the coding subscriptions, the command-line tools and
boat.dev), Maintainer (the followed repositories, each with its settings,
its pull requests and its log), Contributor (the funded projects, their work
and the contributor's settings), Traces, and Diagnostics. The maintainer and
contributor loops run while the terminal is open and stop when it quits; it
can be left open in a `tmux` or `screen` session to keep working.

It works through the same host as the window: the allowed command-line
tools, HTTPS to GitHub and slop.cash only, files in its own data folder, and
the system's keyring. Its data folder is `~/Library/Application
Support/Sloperator Terminal` on macOS, `$XDG_DATA_HOME/sloperator` on Linux
(`~/.local/share/sloperator` without it), or the folder `SLOPERATOR_HOME`
names. A notification goes to the system (`osascript` on macOS,
`notify-send` on Linux) where it can, and is always written to Diagnostics.
`sloperator --demo` runs the same screens on the simulation the web demo
uses, and signs in to nothing.

## Story: Run Sloperator in a terminal

> As a maintainer who works in a terminal, or on a Linux machine, I want
> every part of Sloperator in one keyboard-driven screen, so that I can set
> it up, watch it and leave it running without the window.

### The terminal shows one area at a time, and one key reaches each

The number keys 1 to 5 go to Accounts, Maintainer, Contributor, Traces and
Diagnostics from anywhere nothing is being asked. Going to an area leaves
any project that was open.

```quint
type Area = Accounts | Maintainer | Contributor | Traces | Diagnostics
type Tab = PullRequests | Logs
type Asking = NotAsking | Confirming | Typing | Choosing | Reading | Helping
type Terminal = { area: Area, project: str, tab: Tab, finished: bool, asking: Asking, quitting: bool }

pure val initial: Terminal =
  { area: Accounts, project: "", tab: PullRequests, finished: false, asking: NotAsking, quitting: false }

pure val projectValues = Set("ada-lovelace/engine", "ada-lovelace/mill")

pure def canGo(t: Terminal, area: Area): bool = not(t.quitting) and t.asking == NotAsking
pure def go(t: Terminal, area: Area): Terminal =
  { ...t, area: area, project: "", tab: PullRequests, finished: false }
```

### A project opens from the Maintainer list on its pull requests, and Esc goes back to the list

```quint
pure def canPick(t: Terminal, project: str): bool =
  t.area == Maintainer and t.project == "" and project != "" and t.asking == NotAsking and not(t.quitting)
pure def pick(t: Terminal, project: str): Terminal = { ...t, project: project, tab: PullRequests, finished: false }
pure def canLeave(t: Terminal): bool = t.project != "" and t.asking == NotAsking and not(t.quitting)
pure def leave(t: Terminal): Terminal = { ...t, project: "", tab: PullRequests, finished: false }
pure def alwaysAProjectIsOpenOnlyInMaintainer(t: Terminal): bool = t.project != "" implies t.area == Maintainer
```

### An open project shows its pull requests or its log, and finished pull requests only when asked

Tab switches between the two. Merged and closed pull requests are hidden
until the person shows them, as in the window.

```quint
pure def canFlip(t: Terminal): bool = t.project != "" and t.asking == NotAsking and not(t.quitting)
pure def flip(t: Terminal): Terminal =
  { ...t, tab: if (t.tab == PullRequests) Logs else PullRequests, finished: false }
pure def canShowFinished(t: Terminal, on: bool): bool =
  t.project != "" and t.tab == PullRequests and t.asking == NotAsking and not(t.quitting) and t.finished != on
pure def showFinished(t: Terminal, on: bool): Terminal = { ...t, finished: on }
pure def alwaysFinishedShowsOnlyOnPullRequests(t: Terminal): bool =
  t.finished implies (t.project != "" and t.tab == PullRequests)
pure def sometimesReadingAProjectLog(t: Terminal): bool = t.project != "" and t.tab == Logs
pure def sometimesShowingFinished(t: Terminal): bool = t.finished
```

### While the terminal asks something, the keys answer it and nothing else moves

A question is a confirmation, a text field, a list to choose from, a file
to read, or the list of keys. Enter answers it and Esc puts it away; until
then the area, the open project and its tab stay where they were.

```quint
pure def canAsk(t: Terminal, asking: Asking): bool = t.asking == NotAsking and asking != NotAsking and not(t.quitting)
pure def ask(t: Terminal, asking: Asking): Terminal = { ...t, asking: asking }
pure def canAnswer(t: Terminal): bool = t.asking != NotAsking and not(t.quitting)
pure def answer(t: Terminal): Terminal = { ...t, asking: NotAsking }
pure def stepAQuestionHoldsThePlace(before: Terminal, after: Terminal): bool =
  before.asking != NotAsking implies
    (after.area == before.area and after.project == before.project and after.tab == before.tab)
pure def sometimesTypingInAProject(t: Terminal): bool = t.project != "" and t.asking == Typing
```

### What cannot be undone is done only from a confirmation the person answered yes

Removing an account, a GitHub account or a trace, and unfollowing a
project, each ask first and name what goes; `y` does it, any other key keeps
it. The terminal does the removal only once this machine has accepted the
`confirm`, so a confirmation shown while something else was being asked does
nothing.

```quint
pure def canConfirm(t: Terminal): bool = t.asking == Confirming and not(t.quitting)
pure def confirm(t: Terminal): Terminal = { ...t, asking: NotAsking }
pure def stepConfirmedOnlyWhenAsked(before: Terminal, via: str, after: Terminal): bool =
  via == "confirm" implies before.asking == Confirming
pure def sometimesConfirmingInAProject(t: Terminal): bool = t.project != "" and t.asking == Confirming
```

### Quitting stops the loops, keeps what was stored, and gives the terminal back

`q` asks first; Ctrl+C quits at once, even from a question. Every running
command is stopped, the logs are written to the data folder, and the
terminal is left as it was found.

```quint
pure def canQuit(t: Terminal): bool = not(t.quitting)
pure def quit(t: Terminal): Terminal = { ...t, quitting: true, asking: NotAsking }
pure def stepNothingMovesAfterQuitting(before: Terminal, after: Terminal): bool =
  before.quitting implies after == before
pure def sometimesQuitFromAProject(t: Terminal): bool = t.quitting and t.project != ""
```

### One terminal works a data folder at a time

The first to start writes the folder's lock whole, in one step, with its
process number and the time that process started. Another start on the same
folder says which process holds it and exits, so that two loops never work
the same repositories. A lock is taken over only when the process that wrote
it has ended: the same number now used by another program, another person's
process, or a process started at another time does not hold it. Of two starts
that find the same stale lock, one takes it over and the other sees it held.

```quint
pure def mayHold(holder: int, holderStillRuns: bool, me: int): bool = holder == 0 or holder == me or not(holderStillRuns)
pure def lawARunningHolderKeepsTheFolder(holder: int, me: int): bool =
  (holder != 0 and holder != me) implies not(mayHold(holder, true, me))
pure def lawAnEndedHolderGivesTheFolderUp(holder: int, me: int): bool = mayHold(holder, false, me)
```

## Story: Keep my sign-ins safe on any machine

> As a person running Sloperator in a terminal on a Mac or a Linux machine,
> I want its sign-ins kept where the system keeps passwords, so that no token
> sits where another person could read it.

### Sign-ins go to the system's keyring, or to a file only the person can read when there is none

On macOS the login keychain, through `security`; on Linux the Secret
Service (GNOME Keyring, KWallet), through `secret-tool`. Where neither
answers, as on a server with no keyring or a session without D-Bus, the
sign-ins are kept in `secrets.json` in the data folder, readable by the
person alone (mode 600, in a folder of mode 700). Each data folder keeps its
sign-ins under its own name in the keyring, apart from every other data
folder and from the window's, so removing one here never signs out another.

The keeper is remembered in the data folder. Once the keyring has kept a
folder's sign-ins it keeps them: a keyring that does not answer at a later
start fails loudly instead of sending sign-ins to the file. A folder that
used the file moves its sign-ins into the keyring, and deletes the file, at
the first start where the keyring answers. Diagnostics says which keeper
holds the sign-ins, and why.

```quint
type System = MacOS | Linux
type Keeper = NotChosen | Keychain | SecretService | PrivateFile

pure def keyringOf(system: System): Keeper = if (system == MacOS) Keychain else SecretService
pure def keeperFor(system: System, keyring: bool, chosen: Keeper): Keeper =
  if (chosen == keyringOf(system)) chosen else if (keyring) keyringOf(system) else PrivateFile
pure def lawTheKeyringIsUsedWheneverItAnswers(system: System, chosen: Keeper): bool =
  keeperFor(system, true, chosen) == keyringOf(system)
pure def lawAKeyringOnceChosenIsKept(system: System, keyring: bool): bool =
  keeperFor(system, keyring, keyringOf(system)) == keyringOf(system)
pure def lawTheFileIsUsedOnlyWithoutAKeyring(system: System, keyring: bool, chosen: Keeper): bool =
  (keeperFor(system, keyring, chosen) == PrivateFile) iff (not(keyring) and chosen != keyringOf(system))
pure def lawEachSystemUsesItsOwnKeyring(system: System): bool =
  (keyringOf(system) == Keychain) iff (system == MacOS)
```
