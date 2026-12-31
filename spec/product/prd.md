# Sloperator PRD

What Sloperator is for and what a person does with it. The rules that hold in
every state are in the [spec](../index.md); what was learned before building
is in the [research](./research.md). Where this document and the spec
disagree, the spec is right and this document is wrong.

## Who it is for

One person who:

- pays for more than one coding subscription (Claude, ChatGPT, Grok Build, Antigravity), often several accounts of the same one, and runs agents on them most of the day;
- maintains repositories on GitHub, under more than one GitHub account (personal and work), and has a queue of pull requests they do not get to;
- wants their idle subscription allowance to earn something by contributing to funded slop.cash projects;
- works on a Mac that slows down when several agents build and test at once.

One person runs Sloperator on macOS or Linux, in a window or a terminal.
The engines run locally. A Cloudflare Worker serves the site and brokers
GitHub OAuth. Each installation keeps its own state and sign-ins.

## The problem

1. **Limits stop work.** Each subscription has a five-hour and a weekly (or daily, or monthly) allowance. When one runs out mid-task the work stops until the person notices, signs in elsewhere and starts again. Nothing shows all accounts' usage and reset times in one place.
2. **Accounts are global.** Each vendor CLI and `gh` keep one signed-in account per machine. Using a second means logging out and in, and running sessions get confused.
3. **Review queues rot.** Pull requests wait for days for a review that an agent could do in minutes, with the maintainer only needed for the ones that are risky.
4. **Agent work eats the Mac.** Installs, builds and test suites from several projects fight for memory, and running a stranger's pull request on the Mac exposes everything on it.
5. **Paid work is hard to find and easy to duplicate.** slop.cash funds projects, but finding the best-funded one, finding something nobody else is doing, and proving the work takes more effort than the work.
6. **Nothing says whether it is running.** An unattended loop that has silently stopped looks the same as one with nothing to do.

## Principles

1. **The vendor's own sign-in, always.** Every subscription account is signed in by the vendor's own unmodified CLI in a directory of its own, and that CLI keeps the sign-in current. Sloperator never reads, stores or relays a subscription credential. The same holds for boat.dev: its own command signs in, and Sloperator never holds a boat token.
2. **Show the truth, including "unknown".** A usage window the provider has not reported is a dash, never zero. A loop that has gone quiet is "stalled", never "running".
3. **Never stop silently.** Anything that is held, waiting for the person or given up says why, on the screen where the person will look.
4. **The agent proposes; Sloperator disposes.** The agent that reviews and fixes never holds the right to merge. Merging is a fixed set of rules applied to the exact commit that was approved.
5. **Bounded work.** The limits are ten attempts for a pull request or CI breakage and two attempts to prove a contribution. Submission has a separate limit of three refusals.
6. **Other people's code runs somewhere else.** Code from an outside contributor runs in a container, or not at all, unless the person allows it on the Mac for that project.
7. **Work is never dropped because a service is away.** No boat.dev means work runs on the Mac; no account with room means the project is held and resumes by itself.
8. **Nothing leaves the Mac uncleaned or unasked.** A trace is cleaned of secrets on the Mac before any of it is sent, and only while its option is on.
9. **Never invent work.** A contribution that cannot be proved is dropped, and an item someone else has in hand is skipped.

## Where the brief and reality differ

| The brief says | What is true | What Sloperator does |
|---|---|---|
| "Trace contributors earn a share of any data sales." | slop.cash retired trace data sales on 30 Nov 2026. Under its trace contract v4 no trace is exported or sold. A qualifying trace instead doubles the author's Points for the pull request it belongs to. | Contributor's trace option says nothing about sales. |
| Traces are stored in slop.cash by default, for everything. | slop.cash accepts a trace only for a contributor run that opened exactly one pull request. It has no trace path for maintainer work. | A single trace storage option lives on Contributor and is on by default. A maintainer run's trace, and a contribution that opened no pull request, stay on the Mac, cleaned and ready. |
| Usage is "5-hour and weekly" for every provider. | Claude, ChatGPT and Antigravity have a five-hour and weekly window, though some plans (such as ChatGPT Pro or Antigravity Free/Plus) have no five-hour limit. Grok Build has one pool per week or month. | Each account shows the windows its provider reports, hiding the five-hour bar when a plan has none, and naming the long window by its length: Weekly, Daily or Monthly. |
| Automatic switching between accounts. | No vendor permits rotating accounts to outrun limits in writing, and OpenAI's terms (rate-limit circumvention) and Anthropic's usage policy (multiple accounts bypassing guardrails) speak against it ([research, risks](./research.md#11-risks-and-terms-of-service)). VibeCloud (hosted multi-tenant cloud) disables silent rotation for this reason; Sloperator runs locally on one person's own Mac with their own subscriptions. | It is built as asked and on by default on this Mac; every switch is shown, logged and notified, and can be turned off per provider. The owner accepts the account-suspension risk. |
| slop.cash sign-in happens once. | What slop.cash grants lasts ten minutes, with no renewal. | Sloperator asks again when it next has something to store, and the person approves each time. |

## How it is built, in one paragraph

A Tauri 2 app for macOS 14.0 or later (universal Apple silicon and Intel) and
for x86-64 Linux (AppImage, Arch, .deb and .rpm) and ARM64 Linux (AppImage and
.deb), on WebKitGTK 4.1.
The engine (VibeLang on Effect) runs inside the app's webview together with the
React UI; there is no Electron and no Node process. The Rust side is a thin
host exposing 17 scoped IPC commands across its boundaries: running allowlisted
CLIs (`claude`, `codex`, `grok`, `agy`, `gh`, `git`, `boat`) with a given
environment, PTY support and streamed output; running hardcoded install
recipes for those same 7 CLIs on demand (`host_install`); making allowlisted
HTTPS requests (including `app.slop.cash`'s GitHub OAuth callback Worker)
without the browser's CORS rules; symlink-safe file I/O under the app's support
directory; system keychain storage (the Keychain on macOS, the Secret Service on
Linux); opening browser URLs; native notifications; and updating the menu-bar
tray (a StatusNotifier/AppIndicator tray icon on Linux). The window hides to the
menu bar instead of closing and background throttling is off, so the loops keep running.
On Linux without a StatusNotifier host (stock GNOME, or an X11 panel that only
shows the older XEmbed tray icon) closing the window quits instead, and a window
menu's Quit (Ctrl+Q) always quits. The same
engine runs in a browser on a simulated host, with fake vendor CLIs, GitHub,
boat and slop.cash at the process and HTTP boundary: that build is the
prototype Studio shows, the test double, and what app.slop.cash serves.

The [terminal](../tui/index.md) runs the same engine on Node.js 22 or later.
Its five areas include dedicated Traces and Diagnostics screens. A terminal
holds its data folder while running. It uses a separate system keyring entry
or a private file on machines without a working keyring. Closing the terminal
stops its loops.

## Screens

### Menu-bar tray

Opened from the menu-bar icon. In the current desktop shell it is a native
menu showing:

- a count badge on the menu-bar icon whenever something waits for the person;
- up to eight waiting items (open switch questions, lapsed sign-ins, pull requests needing a decision, given-up CI fixes, stalled/held loops, traces waiting for slop.cash approval), each opening the main window when clicked;
- "Open Sloperator" and "Quit".

A richer popover with inline usage bars and one-click switch actions is a
planned enhancement once the core desktop loop is settled.

### Main window

A sidebar with three areas — **Accounts**, **Maintainer**, and **Contributor** —
plus per-area waiting badges, and a detail pane. Closing the window hides it to
the menu bar; the loops go on.

| Sidebar item | What it shows |
|---|---|
| **Accounts** | Three sections, where each product has a single **Sign In** button, and each provider and boat.dev its logo: **GitHub** (accounts held, active mark, lapsed warnings, a Sign In dialog offering local `gh` accounts first and browser sign-in as an option, make active, remove, and installation for missing Git or GitHub CLI tools), **LLM providers** (Claude, ChatGPT, Grok Build, Antigravity — each with a green **Installed** tag once its CLI is found, and an **Install** button in place of Sign In until it is; a Sign In dialog offering the sign-in already on this Mac or the browser; automatic switching toggle, five-hour and long-window usage bars with reset times, expiry, make active, sign in again, remove), and **boat.dev** (a green **Installed** or red **Not installed** tag, an **Install boat** button in place of Sign In until it is installed, sign in/cancel/sign out, plan machine sizes/prices, and active boxes with phase, idle time, up time, estimated cost, and stop). |
| **Maintainer** | The followed repositories with live dot status indicators (with hover tooltips for status and open/working/approved/waiting counts). Follow a repository. Selecting one opens its project detail. |
| **Contributor** | The on/off switch; the funded projects in pool order with each one's pool, and whether it has work left or is worked dry; the project in hand; its inventory of work items by kind and stage; contributor settings including the single option to store contribution traces; a compact recent traces list (open cleaned file, withhold, share again, discard from Mac); and an inline slop.cash approval prompt shown only when traces wait to be uploaded. |

### Project detail

The Maintainer project view has the following controls. Contributor shows the funded queue, inventory, settings, logs and traces in its own pane.

- **Header:** repository, the GitHub account it acts as, state, the heartbeat ("last pass 12 s ago"), start and stop.
- **Settings** (maintainer): starting subscription/account, model, account cycling scope (`Account`, `Provider`, `All`), the person's own instructions, PR close criteria, bug-issue watching with custom criteria, PR handling mode (`Fix & merge` or `Leave review`), guarded-file policy, wait for CI, watch CI and fix with its branches, parallel jobs, run in a container, allow outside code on this Mac.
- **Now:** clean status dot and current activity summary (without tag/pill clutter), with live heartbeat ("last pass 12 s ago").
- **Pull requests / Issues / Logs:** pull requests grouped distinctly into **In Progress**, **Merged**, and **Closed** (with attempt meters, CI dots, close reasons, and retry/close actions); watched **Issues** triaged strictly for AI-resolvable bugs; and the **Live log** following newest lines at the bottom.

## Status and logs

Every loop shows that it is running.

- **Heartbeat.** Each pass of a loop marks the time. A project shows the time of the last mark. After two minutes without one, the project is shown as **stalled**, with the time of the last mark, and never as watching or working.
- **Phase.** A loop is stopped, watching, working or held. Working names the one thing in hand. Held always names its cause: no account signed in with the provider, every account out of usage, no GitHub account, an unavailable model, or no network.
- **Per-project log.** Every state change is written to the project's log before the action it leads to, so the log is never behind what happened. A line carries the time, the subject (a pull request, a branch, a work item, a box), what happened and why. The agent's own messages and tool calls for a run are read from that run's trace on the Mac and can be opened from the log line.
- **What a log line never contains:** a token, or an environment value.
- **Empty states.** A project with nothing to do says "Watching. Nothing to do. Last pass 8 s ago." An empty log says when the loop started.
- **Notifications** are always on and sent for: an account ran out and work switched; a question is open; a sign-in lapsed; a pull request was handed to the person; a CI fix was given up; a loop stalled.

## First run

1. The person opens Sloperator. The main window opens on **Accounts**, showing three clear sections: **GitHub**, **LLM providers**, and **boat.dev** (optional).
2. Each section automatically checks its required CLI(s) (`git`, `gh`, `claude`/`codex`/`grok`/`agy`, `boat`). When a provider's or boat's CLI is missing, an **Install** button stands in place of its **Sign In**; the GitHub section offers **Install git** and **Install gh** for missing tools. Clicking it runs the installation, streams status live, and says why when it fails.
3. Once a GitHub account and an LLM provider account are added, the person switches to **Maintainer** to follow a repository or **Contributor** to turn contributing on. Nothing runs until a project is started or the contributor is turned on.

## Accounts

Spec: [account](../app/accounts/index.md), [roster](../app/accounts/roster.md).

### What the person can do

Hold any number of Claude, ChatGPT, Grok Build and Antigravity accounts; see each
one's usage and when it resets; choose which account of a provider is active;
be told when the active one runs out; and let work move to another account by
itself.

### What an account is

One provider's sign-in, either using the person's existing local CLI profile
on this Mac in place (without copying credentials or deleting their home directory on removal)
or held in a directory of its own
(`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GROK_HOME` or `HOME` for `agy`), so
several accounts of one provider are signed in at once and isolated accounts never
touch the person's own `~/.claude`, `~/.codex`, `~/.grok` or `~/.gemini`.
Sloperator names an account by an identifier it gave it when it was added,
never by its email address. Its record holds the provider, whether it is
signed in, the two usage windows and their resets, the long window's length
in days, and when the sign-in lapses. It never holds the token.

| Provider | Five-hour window | Long window |
|---|---|---|
| Claude | yes (none on plans without one) | Weekly |
| ChatGPT | yes (none on plans without one) | Weekly |
| Grok Build | none | Weekly or Monthly, as it bills |
| Antigravity | yes (none on plans without one; reported by `agy usage --json`) | Weekly (uses Google account via the unmodified Antigravity CLI `agy`) |

Usage is a whole percent of a window as the provider reports it, or unknown.

### Journeys

**Add an account.**

1. In the **LLM providers** section of **Accounts**, the person picks a provider's **Sign In**. If that provider's CLI is missing, an **Install** button stands in its place and installs the CLI. Sign In opens a dialog offering the sign-in already on this Mac, where there is one, and the browser.
2. Sloperator makes the account's directory and runs the provider's own sign-in command in it. The provider's page opens in the browser; where the provider gives a code to paste back, the dialog shows a field for it. Closing the dialog leaves the sign-in going; Sign In opens it again.
3. The person signs in on the provider's page.
4. The account appears, signed in, with a dash in each window: nothing is known about its usage yet.
5. The first account of a provider becomes the active one. So does one added while automatic switching is on and work waits on a spent account: the waiting work moves to it at once.
6. If the person closes the page or the sign-in fails, no account is added and the directory is removed.

**See usage.**

1. Accounts and the menu-bar popover show, per account, the five-hour bar (for Claude, ChatGPT and Antigravity when the plan has one) and the long-window bar, each with percent used and time until reset.
2. Sloperator reads usage from what the provider's CLI reports, and replaces what is shown with each reading.
3. When the clock passes a used window's reset, that window shows empty at once, without waiting for the next reading.
4. An account whose either window is full has **run out**. An account that is signed in with neither window full has **room**; unknown usage counts as room, since the provider is the one that refuses.

**Switch by hand.**

1. The person picks another account of the same provider and "Make active".
2. New work for that provider uses it from then on. Projects that name no account follow the switch; projects that name one do not.
3. A spent account can be made active only when no other is ready or automatic switching is off: with it on and another ready, work would leave the spent one at once.

**Run-out prompt.**

1. The active account's usage reaches 100% of either window, or the provider refuses a turn for usage.
2. Sloperator says so once. With automatic switching off, or with no other account ready, the active account stays and a question opens in the popover, on Accounts and as a notification: sign in with another account, switch by hand, or wait for the reset (with the time).
3. The wording differs: "Another account is ready" when one is, "Nothing left" when none is.
4. Picking a ready account answers the question. So does adding an account. The person can also dismiss it and wait.
5. Work for that provider is held meanwhile, and projects show "Held: every account is out of usage" with the next reset.

**Automatic switching.**

1. It is on for each provider until the person turns it off.
2. When the active account runs out and another has room, work moves to the ready account with the most room left on its tightest window.
3. The turn that was cut short is run again on the new account.
4. The person is told it switched: a notification, a line in every affected project's log, and the new active mark on Accounts.
5. An account that is not active runs out silently; its own row shows it.
6. When an account comes back (its window reset): if it is the active one, waiting work resumes there; if it is another one while the active is still spent, work moves to it.
7. Turning automatic switching on while work waits on a spent account moves that work to a ready account at once.
8. With it on, work sits on a spent account only when none is ready.

**Sign-in lapsed.**

1. The provider's CLI keeps each sign-in current. Sloperator has it do so five minutes ahead of expiry, and renewing changes nothing but the expiry.
2. A sign-in the provider no longer renews has **lapsed**. The account keeps its last usage on screen, marked lapsed, and the person is asked to sign in again.
3. A lapsed account is not ready: work does not switch to it, and if it was active the run-out journey applies.
4. "Sign in again" runs the provider's sign-in in the same directory. It must be the same provider; the account comes back with its usage unknown.
5. Claude sign-ins have a fixed end date that use does not extend; the row shows the date ahead of time.

**Remove.**

1. The person picks the X on an account's row, then **Confirm**.
2. Its usage is forgotten, its directory deleted, and the provider's CLI is asked to sign out there.
3. If it was active, another becomes active, a ready one first. With none left there is no active account, and work for that provider waits for a sign-in.

### States

| What | States |
|---|---|
| Sign-in | signed out, signed in, lapsed |
| Account | ready (signed in with room), spent (ran out or lapsed) |
| Roster, per provider | no accounts; active with room; active spent and asking; active spent, question dismissed |

Empty and error states: no accounts; CLI not installed (an Install button in
place of Sign In, with live progress); usage unknown (dash); provider
unreachable (last reading kept, with its age); sign-in abandoned (nothing
added).

### Out of scope

API keys and pay-per-token billing; buying extra usage; reading the token to
call a provider's private usage endpoint; a proxy in front of any provider;
sharing an account between people; sending prompts to start
or stagger a window; carrying a live conversation's memory across accounts
beyond re-running the cut-short turn. (Per-project cycling across Claude,
ChatGPT/Codex, and Antigravity is supported when `CycleAll` is chosen, while
`CycleAccount` and `CycleProvider` keep work on one account or provider.)

## GitHub

Spec: [GitHub accounts](../app/github/index.md).

### What the person can do

Sign in to several GitHub accounts and choose which one Sloperator acts as.
Each followed repository keeps the GitHub account that was active when it was
followed (so personal and work repositories run side by side); new follows and
every fork or pull request the contributor opens use the active account.

### Journeys

**Use a personal GitHub account.** Accounts checks Git and GitHub CLI on
macOS and Linux. The person can install a missing tool, sign in with
`gh auth login` in a terminal, then select their login in Sloperator.
Commits, forks and pull requests use the person's account. No repository
bot installation is required.

**Add an account in the browser.**

1. In the **GitHub** section of **Accounts**, the person picks **Sign In** and, in its dialog, the browser (no manual OAuth client ID is needed).
2. Sloperator starts a 5-minute OAuth flow on `app.slop.cash` and opens the authorization page in the browser.
3. The person approves on github.com and is redirected to `app.slop.cash`'s callback, which exchanges the code once and hands the token back to Sloperator on its next poll.
4. The account GitHub says it is appears in the list, named by its login. The token goes to the system keychain. The first account added becomes active.
5. One sign-in runs at a time. The person can abandon it; a flow that ran out or was refused is abandoned the same way.
6. Signing in again to an account already held only replaces its token.

**Import from gh.** Where the `gh` command is signed in, the Sign In dialog
lists its accounts first. Picking one records that account and reads its token via
`gh auth token --user <login>` when needed, with no code to enter. Sloperator
never changes which account `gh` itself uses.

**Switch.** The person picks another account and "Make active". Work started
after that is done under it; a turn already running finishes under the
account it started with.

**Remove.** The person picks the X on an account's row, then **Confirm**; its token is deleted
from the Keychain. If it was active, the account added first among those left
becomes active. With none left there is no active account, and work that
needs GitHub waits: projects show "Held: no GitHub account".

### States

No accounts; signing in (code shown, time left); one or more held with one
active. Errors: code expired; approval refused; token no longer accepted by
GitHub (the row says "sign in again"; projects using it are held); GitHub
unreachable or rate-limited (projects show "Held: no network" and resume by
themselves).

### Out of scope

Creating GitHub accounts; GitHub Enterprise Server; SSH keys; changing the
person's own `git` or `gh` configuration; reassigning an already-followed
repository's GitHub account without unfollowing and re-following it.

## Containers

Spec: [boat.dev](../app/boat/index.md), [box](../app/boat/box.md).

### What the person can do

Sign in to boat.dev once, have a project's work run on a machine there
instead of on the Mac, sized to the job, and see what it costs.

### Journeys

**Sign in to boat.**

1. In the **boat.dev** section of **Accounts**, the person picks **Sign In**. If the `boat` command is missing, an **Install boat** button stands in its place and runs the installer.
2. Sloperator runs boat's own sign-in command; boat's page opens in the browser.
3. The person signs in there. Sloperator never holds a boat token.
4. The boat.dev section shows who is signed in, the plan's sizes, and active boxes. "Run in a container" is now offered in project settings.
5. Sloperator reads who is signed in from boat each time it starts and whenever a boat command is refused, so signing out in a terminal is seen here too.
6. The person can abandon a sign-in in progress, and sign out.

**Run in a box.**

1. The person turns on "Run in a container" for a project.
2. When the project has a job, Sloperator works out the memory it needs: what the repository's `vibestack.json` asks for its heaviest command, else 6 GB.
3. The job gets the smallest machine whose memory covers the need with a tenth to spare:

   | Size | Memory | Price per hour | Covers a need up to |
   |---|---|---|---|
   | Small | 4 GB | $0.018 | 3.6 GB |
   | Standard | 8 GB | $0.036 | 7.2 GB |
   | Large | 16 GB | $0.072 | 14.4 GB |
   | XLarge | 32 GB | $0.200 | 28.8 GB |

   A job that needs more than the largest runs on the largest and may run out of memory.
4. Sloperator makes a box, which shows as starting, then idle. A start cut short by quitting Sloperator is abandoned at the next launch. Each project has its own box, so one project's code never touches another's.
5. The idle box takes the job and shows busy; it takes one job at a time. When the job ends it is idle again and is reused for the project's next job.
6. The project's "Now" line says where the work is placed: the box and its size, or this Mac.

**A box that does not come up.** If the plan refuses the preferred size,
Sloperator can try a smaller size. The log warns about the memory shortfall.
If no box is available, local execution still requires the project's permission
for outside code.

**boat.dev signed out or unreachable.** A project set to run in a container
runs on the Mac while the link is down, and its screen says so. The exception
is outside code, which waits for the person rather than run on the Mac
unasked (see [Maintainer](#maintainer)).

**A box lost while it works.** boat can reclaim a machine and the network can
drop. The job is not lost: it is placed again as a new job.

**Box idle stop.**

1. A box that has sat idle for ten minutes (600 seconds) is stopped.
2. A box with a job is never stopped by the clock.
3. The person can stop an idle box at any time from the boat.dev section of Accounts.
4. Stopping keeps the box's disk, so the project's next job starts warm.
5. Every box also has a time to live on boat's side, so a box Sloperator loses track of stops by itself.

**Cost.**

1. A box accrues estimated compute cost at its current size's list price from the moment it is up until it is stopped, busy or idle, so restarting at a smaller size never reduces what was already accrued.
2. The boat.dev section of Accounts shows each box's up time and accrued compute cost, in dollars and cents.
3. The figure is Sloperator's own count of compute uptime at boat's list price only (excluding boat extra-start and saved-snapshot fees); boat's invoice is the authority.

### States

| What | States |
|---|---|
| boat link | signed out, signing in, signed in |
| Box | none, starting, idle, busy, stopping |
| Placement | on this Mac, in a box |

Empty and error states: boat not installed; signed out; no boxes yet; start failed (reason from boat);
box lost.

### Out of scope

Other container providers; choosing a region (boat's machines are in the
EU); GPUs; macOS, iOS and Xcode builds (boat is x86-64 Linux; those stay on
the Mac); custom sizes; paying boat or changing its plan from inside
Sloperator; holding a boat API key; a monthly spending cap (a later setting).
How a subscription agent signs in inside a box without Sloperator relaying a
credential is an [open problem](./research.md#13-open-problems): until it is
settled, the agent runs on the Mac and the repository's own commands run in
the box.

## Maintainer

Spec: [project](../app/maintainer/index.md),
[pull request](../app/maintainer/pr.md), [issue](../app/maintainer/issue.md),
[CI watch](../app/maintainer/ci.md).

### What the person can do

Pick a repository they maintain, say which starting subscription/account,
model, and cycling scope (`Account`, `Provider`, `All`) work on it and how
careful to be, and leave it running: open pull requests get reviewed against
`README.md`, `CONTRIBUTING.md` (including `.github/CONTRIBUTING.md`),
`AGENTS.md`, and custom prompts, fixed where they fall short, and merged or
closed; watched open issues get triaged strictly for AI-resolvable bugs and
implemented as pull requests; and failing CI on chosen branches is continuously
polled across all watched repos and fixed automatically. They are asked only
where the rules hand a pull request or issue over.

### Journeys

**Follow a repository.**

1. On Maintainer the person picks "Follow a repository". Sloperator lists only repositories where the active GitHub account may merge.
2. The person picks one. It appears as a project: stopped, waiting for CI before it merges, not fixing CI, working on this Mac.
3. If the repository is public and not on Slop Cash, the project shows one line about [Slopbot](https://slop.cash/go/sloperator/slopbot), which brings contributors. Dismissing it hides it for that repository for good.

**Configure.**

| Setting | Default | Meaning |
|---|---|---|
| Subscription & starting account | Claude (active) | Pick which provider and starting account to run first; with none named, starts on that provider's active account. |
| Model | the provider's default | One that provider's plan offers. The defaults are `opus` on Claude, `gpt-6.2-sol` on ChatGPT, `grok-4.7` on Grok Build and `gemini-4-neon-high` on Antigravity. |
| Account cycling | All | `Account` stays on the selected account; `Provider` cycles all ready accounts of the same provider; `All` cycles across Claude, ChatGPT/Codex, and Antigravity (and Grok when held), never passing one provider's model to another. |
| My instructions | empty | Added after the repository's own; they come last and win. |
| PR close criteria | empty | Custom prompt criteria for closing pull requests (or recommending closure under `LeaveReview`) alongside `CONTRIBUTING.md` and `AGENTS.md`. |
| Watch issues (bugs only) | off | Watches open non-PR issues, skips already-handled issues via comments/open PRs, triages strictly for AI-resolvable bugs, and opens a fix PR. |
| Issue criteria | empty | Custom prompt criteria for which bug issues to implement. |
| PR handling | Fix & merge | Leave review asks the author to make changes and rechecks the updated PR. |
| Guarded files | Insiders only | Choose who can receive automatic fixes and merges on changes to project instructions or automation. |
| Parallel jobs | 10 | Set a limit from one to ten across PRs, issues and CI jobs. |
| Wait for CI before merging | on | Off: a pull request merges while its checks still run. A check that has already failed stops the merge either way. |
| Watch CI and fix | off | Continuously polls CI status on all selected branches across all watched repositories (even while PRs run or agent work is held) and opens fix PRs on red branches. |
| Run in a container | off | Offered only while boat.dev is signed in. |
| Allow outside code on this Mac | off | Whether an outside contributor's code may run on the Mac for this project. |

Sloperator reads the repository's README, CONTRIBUTING.md (including
`.github/CONTRIBUTING.md`) and AGENTS.md from its default branch, then the
person's instructions and close/issue criteria.

**Start and stop.**

1. "Start" is available once the project is followed and has a model. The project shows watching.
2. "Stop" is available whenever it is not stopped. A turn that is running ends first; then nothing new starts.
3. "Unfollow" stops the project and resets its settings. Nothing on GitHub is touched: its pull requests stay as they are.

**Watch status.**

1. The project watches until there is something to do, works up to the configured parallel limit, then watches again.
2. Each pass marks the time. The header shows the last mark.
3. When it cannot work it is **held**, and says why: no account signed in with the provider, every account out of usage, no GitHub account, an unavailable model, or no network.
4. A held project resumes by itself when the cause clears. When an account comes back, the work it was doing is taken up again.
5. After two minutes without a mark it is shown as **stalled**, with the time of the last one.

**Read the log.** The project detail shows the live log: every pull request
found, each review's verdict and reasons, each fix pushed, each CI report,
each merge asked and its answer, each hold and release, each box started and
stopped, each account switch. See [Status and logs](#status-and-logs).

**A pull request, from found to merged.**

1. **Found.** Sloperator sees an open pull request. It marks whether the author is outside the repository's collaborators, and whether the change touches the files Sloperator and CI take their orders from (AGENTS.md, CONTRIBUTING.md, workflows, agent settings): such a pull request is **guarded**.
2. **Reviewing.** The agent reads the change against the repository's rules and the person's instructions. The review never runs the change's code. The reviewer can approve, request a fix, ask the author, recommend closure or refuse. A missing verdict spends one of ten attempts. An author-only request waits for the author. Sloperator can answer supported requests on its own PRs within the attempt limit. Requests requiring manual history changes go to the person.
3. **Approved.** The approval covers the reviewed head and target branch. A new head or target requires another review.
4. **Fixing.** When policy permits, the agent prepares a fix and Sloperator pushes it for another review. Even the tenth fix can pass review and merge. If fixing is unavailable, Sloperator leaves instructions for the author or asks the person for a decision. A fix that itself changes the guarded files makes the pull request guarded.
5. **CI.** CI reports no checks, pending, passing or failing for the newest commits. An independent failure takes precedence over unrelated work in progress. A workflow waiting for human approval on GitHub blocks merging even when waiting for routine checks is disabled. The log links to the pull request. An approved pull request whose CI fails is fixed like any other, within the same ten attempts.
6. **Merging.** Sloperator rechecks the approved head and target, active project policy, guarded files, requested changes and CI. When all permit the merge, it sends the reviewed head to GitHub. Turning off "wait for CI" allows ordinary pending checks.
7. **Merged**, once GitHub says so.

New commits from anyone else void the approval and start the review again.
GitHub closing the pull request ends it. One that is reopened is seen again
and reviewed from the start.

**A pull request needs a person.** It is handed over, always with a reason,
shown in the Maintainer sidebar badge, in the project, and as a notification:

| Reason | When |
|---|---|
| Refused | The review's verdict was to refuse. |
| Guarded | The project policy blocks automatic handling of a change to guarded files. |
| Out of attempts | The pull request spent its ten attempts. |
| Needs a container | A fix would run an outside contributor's code, the work is placed on this Mac, and the project does not allow that; or the box for it could not be had. |
| No verdict | There was no verdict on the last available attempt. |
| Fix not pushed | GitHub refused the push of a fix: the fork does not allow a maintainer's commits. |
| Merge refused | GitHub refused the merge: branch protection, a conflict or a queue. Sloperator does not try to get around it. |

The person deals with it on GitHub, or picks "Send back for another round",
which starts the review again with the attempts reset.

**Outside code.** A fix runs the code. An outsider's code is fixed only in a
container, or on the Mac with the person's leave for that project. Otherwise
the pull request is reviewed (which runs nothing) and, if it needs a fix,
waits for the person.

**CI watch and fix.**

1. The person turns on "Watch CI and fix" and selects branches.
2. A failing run on a watched branch is noticed, whoever caused it. The branch shows red.
3. Sloperator reads the failing job's log, makes the fix on a branch of its own, and opens a pull request against the watched branch: never a push to the branch itself. The branch shows "fix proposed".
4. That pull request is reviewed and merged by the same rules as any other.
5. A run that fails after a proposed fix merged is the same breakage and counts against the same ten attempts.
6. A fix that cannot be found is given up after ten attempts, and the person is told. The branch shows "gave up".
7. A passing run turns the branch green and clears the count.
8. Turning the watch off while a fix is in hand leaves the branch red.

### States

| What | States |
|---|---|
| Project | stopped, watching, working, held (no account, out of usage, no GitHub, offline, unavailable model), stalled (shown) |
| Pull request | in progress (found, reviewing, fixing, waiting for author, approved, merging, needs a person), merged (merged by Sloperator or merged externally on GitHub), closed (closed by review with reason or closed on GitHub) |
| Issue | found, triaging, fixing, proposed (with PR link), skipped (not a bug, already handled, out of scope), needs a person (needs human, out of attempts, no verdict, cannot push, tool-owned only), closed |
| CI on a pull request | no checks, pending, passing, failing |
| Watched branch | green, red, fixing, fix proposed, gave up (with live CI status polled continuously across all watched repos) |

Empty and error states: no repositories the active GitHub account may merge
("Sign in to a GitHub account that maintains a repository"); no open pull
requests ("Watching. Nothing to do."); model no longer offered by the plan (held, with the model named).

### Out of scope

Opening issues; releases and changelogs;
merging against branch protection or with an admin override; force pushes except a leased sign-off on Sloperator’s own branch at the reviewed head;
pushing to a watched or default branch; approving a pull request as a GitHub
review on the person's behalf where the repository requires a human
approval; repositories the person cannot merge to; GitLab and other hosts.

## Contributor

Spec: [queue](../app/contributor/index.md),
[work item](../app/contributor/item.md).

### What the person can do

Turn contributing on and leave it: Sloperator works the best-funded slop.cash
project first, does everything there is to do in it, never duplicates someone
else's work, proves what it submits, and moves on when nothing is left.

### How a project pays

A project's monthly pool is shared among its contributors by the Points their
accepted work earns. The pool is what a project pays, not a price for one
task. Pools are compared in US cents; a pool in a token with no dollar price
counts as zero, after every priced one.

### Journeys

**Turn the contributor on.**

1. It is off until the person turns it on, on the Contributor screen.
2. It needs an active GitHub account (the fork and the pull requests are that account's) and a subscription account with room. Without them it is held and says which is missing.
3. Reading the funded projects needs no slop.cash sign-in. Recording a run and storing a trace do ([Traces](#traces)).
4. Turning it off lets the turn that is running end, then starts nothing new. The project in hand stays in the queue.

**The work order.**

1. Sloperator lists the projects slop.cash has cleared and funded: shown active, with skills published and a vault holding this month's pool. It does not take a project whose maintainer closed intake.
2. It reads slop.cash's list again before every choice.
3. It takes the project with the largest pool among those with work left. The screen shows the queue in that order, the project in hand, and the pool it beat.
4. A project that loses its funding or its listing is dropped, in hand or not. Work already submitted there stays submitted; nothing new starts.

**Inventory.**

1. Before doing anything in a project, Sloperator takes a full inventory on a local checkout: the code, the issues and the pull requests.
2. What is wanted comes from the maintainer's own words on slop.cash first, then the repository's AGENTS.md, CONTRIBUTING.md and README.md. Custom contributor prompts hold the loop until cleared. Keep related fixes together and update an existing pull request wherever possible.
3. The Contributor screen lists every item found, with its kind and stage. Inventory runs have a local trace. A failed checkout pauses work on that repository while other projects can continue.

**Item kinds.**

| Kind | What it is | What submitting means |
|---|---|---|
| Gap | A bug or missing piece Sloperator reproduced itself. | One pull request, with its evidence in the description. |
| Issue | An open issue an agent can do. | One pull request, with its evidence in the description. |
| Review | Someone else's pull request, tested in a container at the reviewed head. | A review posted on it. No pull request. |
| Proof | The evidence slop.cash asks for, missing from one of the person's own pull requests. | The evidence added to that pull request. No new one. |

**Never duplicate.**

1. An item someone else already has in hand is **skipped**: an open pull request already fixes the gap or closes the issue; the issue is assigned or claimed; or the pull request is a draft, already under review, or the person's own. A skipped item that a later revisit finds free is found again and worked like a new one.
2. Sloperator checks again that the item is free right before it starts and right before it submits. If someone was faster, the item is skipped, even with the work done.
3. Sloperator never opens an issue and never claims one.
4. Check before code work and before submitting. At 50 open pull requests by the author in a repository, including drafts, skip new ones until the count falls. Only current maintainers and team members are exempt. Merge history grants no exception. Reviews, proof updates and recovery of an existing submission remain available.

**Evidence.**

1. Sloperator checks the transcript for the commands and results behind a submission. For a fix tested in a box, a successful copy of the changes to that box must separate the failing and passing runs.
2. For code, proof is the failure reproduced on the base branch and the repository's required tests passing on the fix. For a review, it is the pull request checked out and tested.
3. A piece of work that cannot be proved is tried once more, then **dropped** (two attempts). Sloperator never invents work. Proved work that GitHub refuses to take (the fork, the push, the pull request, the review) is submitted three times in all, then dropped with that reason, and the next item is taken.
4. A pull request's description carries the evidence in the form slop.cash asks for: change types, test results, proof of change, and the logs, screenshots or benchmarks its type calls for.
5. An item is **done** once it is submitted and recorded with slop.cash.

**Moving on.**

1. When a project's inventory holds no item still to do, it is **worked dry** and Sloperator takes the next best-paid project.
2. A dry project is looked at again each hour, and at once when slop.cash lists new wanted work for it.
3. With nothing left anywhere, the screen says "Nothing left to do in any funded project" with the time of the next look.

### States

| What | States |
|---|---|
| Contributor | off; on with a project in hand; on with nothing left anywhere; held (with the cause) |
| Project in the queue | has work left, in hand, worked dry, dropped |
| Work item | found, skipped, working, submitted, done, dropped |

Empty and error states: no funded projects listed; slop.cash unreachable
(last list kept, with its age; nothing new taken); a project's checkout
failed (the project is skipped this round, with the reason in its log).

### Out of scope

Paying a project's submission fee or deposit, and anything else that moves
money (a fee asked is shown to the person); wallets, payouts and earnings
(slop.cash's own pages); private security reports; opening or claiming
issues; merging or approving its own pull requests; choosing projects by
anything but the pool (expected share and merge speed are later
refinements); a dollar price for project tokens.

## Traces

Spec: [traces](../app/traces/index.md), [slop.cash sign-in](../app/slop/index.md).

### What the person can do

Read what any run did; have each contribution's trace stored in slop.cash
unless they say otherwise, cleaned of secrets first; see exactly what would
be sent; and withhold it.

### What a trace is

What one run recorded: the prompts, the agent's replies, its tool calls and
their results, from the start of the work to its last check. Every run keeps
its trace on this Mac, where the project's log view reads it, until the
person discards that copy. Discarding never touches what slop.cash holds.

### What storing one means

- Storing in slop.cash is controlled by the single option on **Contributor**, **on until the person turns it off**.
- slop.cash keeps a stored trace private and **for good**: it has no way to delete one.
- A stored trace that qualifies **doubles the Points** of the pull request it belongs to. Nothing is sold and no share of sales is paid; that part of the original brief is no longer true ([above](#where-the-brief-and-reality-differ)).
- slop.cash takes a trace only for a run that opened exactly one pull request. A maintainer's run, and a contribution that opened none (a review, added proof, dropped work), stay on this Mac, cleaned and ready.

### Journeys

**Recording.** Every run records from its first prompt. When the run ends the
trace is kept on the Mac. This happens whatever the option says.

**Cleaning.**

1. Every kept trace is cleaned on this Mac, whether or not it will be stored, and before any of it leaves.
2. Credentials, environment values, ignored files, anything outside the repository and absolute paths are replaced with markers by slop.cash's own cleaner. The result is then scanned again for key-shaped text.
3. The person can open the cleaned file from the recent traces list on the Contributor screen and see exactly what would be sent.

**Sharing.**

1. A cleaned trace is linked to the pull request its run opened.
2. With sharing on, Sloperator automatically uploads each eligible trace under a valid slop.cash grant. Without one, it opens slop.cash sign-in once when an upload is due. No action is needed in Sloperator.
3. The sign-in page is good for five minutes. If GitHub or slop.cash requests confirmation, the person decides. Cancellation, failure or timeout keeps the batch local until the person retries or the queue empties. Restarting does not reopen the page for that batch.
4. Each grant lasts ten minutes. After expiry Sloperator starts a new sign-in only when an upload is due. It never writes with an expired grant.
5. Verify the grant's GitHub login against the pull request author before sending any trace. A mismatch keeps the trace local. A completed upload shows as stored.
6. While a trace is on its way it cannot be withheld. What slop.cash accepted shows as stored even if the sign-in ended meanwhile; an upload that failed or was cut short waits again.

**Refused.** slop.cash can refuse a trace: too large, or not in the form it
accepts. The trace stays on this Mac and shows as refused with the reason.
The pull request is never touched by that.

**Withholding.**

1. The person turns off sharing for all of Contributor, or withholds an individual trace.
2. Everything not yet stored stays on this Mac; a trace already cleaned goes back to kept.
3. Nothing leaves with the option off. A trace already stored cannot be taken back.
4. Once sharing is enabled, a person can explicitly share a withheld contribution trace again. It must still be cleaned and linked to an eligible pull request.

**Discarding.** The person can remove the copy on this Mac of a trace that
is kept, stored or refused; one waiting to be stored is withheld first. A
stored trace stays in slop.cash, and the control says "from this computer". If local removal fails, the copy remains available for another attempt.

### States

| What | States |
|---|---|
| Trace | recording, kept on this Mac, cleaned, stored, refused |
| Also shown | withheld (option off), waiting for approval (cleaned and linked, no sign-in), on its way, not eligible (no single pull request), discarded from this Mac |
| slop.cash sign-in | signed out, waiting for approval, granted until a time |

Empty and error states: no runs yet; approval page expired (ask again);
slop.cash unreachable (traces wait).

### Out of scope

Selling or licensing traces, and any revenue share; storing maintainer
traces in slop.cash (slop.cash has no such path); deleting a stored trace;
storing traces anywhere other than this Mac and slop.cash; storing an
uncleaned trace; approving the slop.cash sign-in on the person's behalf.

## The web build

app.slop.cash opens on a page that says what Sloperator does, shows its
Accounts, Maintainer and Contributor screens in turn, and downloads it for
macOS, Arch and Debian. At /demo, which nothing links to, it serves the same
UI with the same engine on a simulated host:
made-up accounts, repositories, boxes and funded projects, with usage that
climbs, accounts that run out and switch, pull requests that move through
their stages and logs that scroll. It is a demonstration. It signs in to
nothing, runs nothing and stores nothing, and a banner says so with a link
to the platform downloads and release notes. Reloading starts a fresh simulation.

## Out of scope for the product

Windows; mobile; teams and shared accounts; a hosted Sloperator
service; providers beyond the four; code hosts beyond GitHub; container
providers beyond boat.dev; anything that moves money.

## How this maps to the specs

| Area | Spec | What the spec decides |
|---|---|---|
| Terminal | [terminal](../tui/index.md) | Navigation, confirmation, lock ownership, shutdown and keyring selection. |
| Accounts | [account](../app/accounts/index.md) | Sign-in states; the two windows; unknown; run out and come back; reset by the clock; renewal five minutes ahead; lapse; remove. |
| Accounts | [roster](../app/accounts/roster.md) | The active account per provider; switching by hand; the run-out question; automatic switching, on by default; removal and its heir. |
| GitHub | [GitHub accounts](../app/github/index.md) | One sign-in at a time; held accounts and token lapse; the active account; removal and its heir. |
| Containers | [boat.dev](../app/boat/index.md) | The link; work placed in a box only while signed in; the four sizes, their prices and the sizing rule; the 6 GB default need. |
| Containers | [box](../app/boat/box.md) | A box's phases; one job at a time; size-checked reuse; monotonic accrued compute cost; the 600-second idle limit; failed starts, abandoned starts and lost boxes. |
| Maintainer | [project](../app/maintainer/index.md) | Settings and their defaults (including `CycleScope`, `watchIssues`, `issuePrompt`, `closePrompt`); start and stop; held and why (including unavailable model); the heartbeat and the two-minute stall. |
| Maintainer | [pull request](../app/maintainer/pr.md) | Stages (`In Progress` stages, `Merged`, `MergedExternally`, `Closed`); verdicts; review close reasons (`Duplicate`, `Superseded`, `Useless`, `Adversarial`, `OffScope`, `CustomRule`); guarded, outside, and human changes-requested checks; up to ten attempts; the merge rules; reasons for handing over. |
| Maintainer | [issue](../app/maintainer/issue.md) | Issue watching for real AI-resolvable bugs only; skipping already-handled issues via comments/open PRs; triage verdicts; bounded attempts; proposing a fix pull request; closing and reopening. |
| Maintainer | [CI watch](../app/maintainer/ci.md) | Branch health; fix as a pull request; up to ten attempts; fresh reset on new commits; giving up and sending back. |
| Contributor | [queue](../app/contributor/index.md) | On and off; best-paid first; worked dry; revisit; delisting; hold causes, stall heartbeat and the single contribution trace-sharing option. |
| Contributor | [work item](../app/contributor/item.md) | The four kinds; skipping what is taken; proof before submitting; two attempts; three submission refusals; who opens a pull request. |
| Traces | [traces](../app/traces/index.md) | Record, keep, clean, link, begin/finish/fail/refuse upload, withhold, share again, discard; nothing leaves uncleaned or with the option off. |
| Traces | [slop.cash sign-in](../app/slop/index.md) | Ask, grant, expire; nothing written after the grant ends. |

Not yet in a spec, and described here only as intent: the screens themselves,
notifications, the first-run steps and the web build's
simulated host.
