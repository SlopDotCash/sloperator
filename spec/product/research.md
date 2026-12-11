# Sloperator research

What exists, what similar projects do, and what is needed to build Sloperator:
a macOS app that manages several Claude, ChatGPT, Grok Build and Antigravity
subscription accounts, several GitHub accounts and boat.dev containers, and
runs two loops on them: a maintainer that reviews, fixes, finishes and merges
pull requests on followed repositories, and a contributor that works funded
slop.cash projects best paid first. What the product must do is in the
[PRD](./prd.md); the rules are in the [spec](../index.md).

Researched 2026-12-06, with earlier vendor research from 2026-12-02 folded in.
Marks used throughout:

- **[V]** read in source code, in the vendor's own docs, or from a command run on this Mac.
- **[U]** inferred, second-hand, or not confirmed. Treat as a question.

Nothing here is legal advice. Clause wording is paraphrased; open the linked
page before relying on a clause.

## Contents

1. [Summary of findings and decisions](#1-summary-of-findings-and-decisions)
2. [Similar projects](#2-similar-projects)
3. [Subscription accounts and usage](#3-subscription-accounts-and-usage)
4. [GitHub accounts](#4-github-accounts)
5. [boat.dev containers](#5-boatdev-containers)
6. [Auto-maintainer](#6-auto-maintainer)
7. [slop.cash and the auto-contributor](#7-slopcash-and-the-auto-contributor)
8. [Traces](#8-traces)
9. [Desktop shell, packaging, signing and release](#9-desktop-shell-packaging-signing-and-release)
10. [Web deploy](#10-web-deploy)
11. [Risks and terms of service](#11-risks-and-terms-of-service)
12. [What needs the owner](#12-what-needs-the-owner)
13. [Open problems](#13-open-problems)
14. [Sources that disagree](#14-sources-that-disagree)
15. [Sources](#15-sources)

## 1. Summary of findings and decisions

### Two findings that change the brief

**slop.cash no longer sells traces.** The brief says "Trace contributors earn
a share of any data sales." slop.cash retired paid trace licensing on
30 Nov 2026. Its trace contract v4 says no trace is exported or sold, and no
route returns a trace body to anyone. What a trace earns now: a qualifying
trace doubles the author's own accepted-work Points for that merged pull
request, once, from reward month 2026-12. The retired licensing routes still
exist and answer `licensing_retired`. A revenue share on data sales exists in
neither code nor policy; building one needs a new owner decision reversing
the 30 Nov one, a new contract version and a new ledger
([section 8](#8-traces)).

**slop.cash takes traces only for contributor runs tied to exactly one pull
request.** There is no trace path for maintainer work. "Traces stored in
slop.cash by default" can be true for the contributor only; a maintainer
run's trace stays on the Mac.

### The terms-of-service risks

- **Anthropic** forbids third-party developers from offering Claude.ai login, routing requests through plan credentials, or collecting, storing or intermediating Claude.ai credentials or session tokens. Sign-in must complete through Anthropic's own flow. It explicitly allows an end user signing in to the unmodified Claude Code binary with their own subscription.
- **Google** treats use of Gemini CLI's (and Antigravity's) OAuth through third-party software as a violation that may bring suspension, and has suspended paying subscribers for it.
- **Rotating accounts to outrun limits** is permitted by no vendor in writing. OpenAI's terms forbid circumventing rate limits; Anthropic's limits "assume ordinary, individual usage" and its usage policy forbids multiple accounts used to get around guardrails. The owner asked for automatic switching and the spec has it on by default; that is a risk to the person's accounts which the owner must accept knowingly ([section 11](#11-risks-and-terms-of-service)).

### Decisions

| Decision | Why the research supports it |
|---|---|
| **Tauri 2 thin shell, no Electron and no Node sidecar.** The engine (VibeLang on Effect) runs inside the Tauri webview with the React UI (macOS 14.0+ universal). The Rust side is a thin host exposing 16 scoped IPC commands across its boundaries: running allowlisted CLIs (`claude`, `codex`, `grok`, `agy`, `gh`, `git`, `boat`) with a given environment, PTY support and streamed output; making allowlisted HTTPS requests without CORS; symlink-safe file I/O under the app's support directory; macOS Keychain storage; opening URLs; notifications; and updating the menu-bar tray. The window hides to the menu bar instead of closing, and background throttling is off, so loops keep running. | Vibestack names Tauri as a native shell and has no Electron support at all [V]. Electron 45 embeds Node 24.23 while the stack requires Node 26 [V], so Electron would have meant either breaking the rule or bundling a second runtime. A Node sidecar adds a 40 to 60 MB binary per architecture to bundle and sign, a second process to supervise, and an IPC protocol [V, Tauri's sidecar guide]. With the engine in the webview there is one engine and one state store, no Node runtime to ship, and the web demo exercises the real engine code. Vibestack's template already runs `.vibe` code in a browser (`apps/app/src/greeter.vibe`) [V]. |
| **Each subscription account is isolated in its own CLI home directory and signed in by the vendor's own unmodified CLI, which also owns token refresh.** Sloperator never reads, stores or relays the credential. | The only shape Anthropic's and Google's published terms leave room for. Also the least fragile: refresh tokens rotate for Claude and Codex, and a second redeemer of a rotating token logs the first one out [V]. Anthropic's docs themselves recommend one `CLAUDE_CONFIG_DIR` per account [V]. |
| **boat.dev through the `boat` CLI; Sloperator never holds a boat token.** | It is what vibestack-remote does today, proven over 9,423 lines of client code [V]. boat's OAuth refresh tokens rotate on every refresh and two parallel refreshes end the connection [V]; delegating to the CLI removes that failure and removes a credential from the app. |
| **GitHub by device flow, with a fallback of importing from `gh auth token --user <login>`.** | Device flow needs no client secret and no redirect handler, which suits a webview app. `gh` 2.93 on this Mac supports `gh auth token --user` [V]. Both produce the same per-account record. |
| **One React UI with two backends:** the local engine on the Tauri host, and the same engine in a browser on a simulated host (fake vendor CLIs, GitHub, boat and slop.cash at the process and HTTP boundary). The simulated build is the prototype, the test double, and the app.slop.cash build. | The engine touches the outside world only through the three host commands, so swapping the host swaps the world. No second model of state. |
| **Merging is a deterministic gate in Sloperator, never the agent's call.** | No comparable product ships "the LLM holds merge rights and decides alone"; prompt injection near merge rights is exploited in the wild ([section 6](#6-auto-maintainer)). |
| **Polling first** for GitHub, usage and slop.cash; no server of our own. | A desktop app has no inbound address. Conditional REST polls cost nothing against the primary limit on a 304 [V/known]. |

## 2. Similar projects

### Account switchers and usage meters

| Project | What it does | What we take |
|---|---|---|
| **accsw** (`/Users/shawwalters/accsw/accsw`, one 1,804-line Python file, rev 29da304) | Slot swap for Claude Code and Codex: each account's credential blob is parked in a vault and copied into the CLI's live slot on switch. Refreshes parked accounts only (30-minute margin, every 30 minutes via LaunchAgent). Polls usage sequentially with 150 ms gaps, a 5-minute cache, and honours `Retry-After`. Uses an isolated throwaway home only for `add`. | The usage endpoints and response shapes; sequential polling with a cache; "a window whose reset has passed is 0%"; ranking only within one provider; the distinction between a refused refresh (400/401, dead grant) and an unreachable one (403/5xx/timeout). We do **not** take the vault or the slot swap. |
| **codexbar** (lizhelang/codexbar, Swift menu bar, rev 29bbeaf) | Keeps one `~/.codex` on purpose so session history is shared; runs its own PKCE sign-ins for Claude and OpenAI; has an "aggregate gateway" mode: a localhost proxy that holds all tokens and rewrites `Authorization` per request, failing over on 401/403/429. | The menu-bar usage presentation, the limit-signal classifier (codes containing `usage_limit`, `rate_limit`, `insufficient_quota`; `resets_at` or `Retry-After`), and the lesson that isolated homes split session history. We do **not** take self-run PKCE or the gateway: the gateway is the pattern the Anthropic and Google terms target. |
| **steipete/CodexBar** (24k stars) | Usage menu bar for about 100 providers. Deliberately not a credential vault: reads tokens, leaves refresh to the owning CLI, delegates Claude multi-account to claude-swap. Reads Grok usage by spawning `grok agent stdio` and calling ACP extension `x.ai/billing`. | "CLI-owned refresh" as a principle; the Grok usage path that never touches the token. |
| **realiti4/claude-swap** (5k stars) | Slot swap for Claude Code. `cswap auto` switches at 90% of the 5-hour or 7-day window, polling every 60 s; `--list --json` gives per-account windows. Warns that `/logout` may revoke the refresh token of the account being left. | Pre-emptive threshold as a possible later setting; never run `/logout` on an account we mean to keep. |
| **farion1231/cc-switch** (159k stars) | Cross-platform provider and config switcher for Claude Code, Codex, OpenCode. Internals not read [U]. | Evidence of demand only. |
| **router-for-me/CLIProxyAPI** (60k stars) | Gateway that exposes Codex, Claude Code, Grok Build and others as API endpoints. | Nothing. This is the prohibited shape. |
| **tddworks/ClaudeBar** (1.6k stars) | Quota monitor; PR #395 adds named Gemini accounts each with its own `GEMINI_CLI_HOME`. | Confirms per-home isolation for Gemini. |
| **ccusage** (20k stars) | Reads local session logs for tokens and cost; no auth, no server quota. | A fallback cost view from local logs. |
| **elizaOS/pool** (commit 5c5321f) | Pools donated Claude Max and ChatGPT subscriptions behind a metered proxy that rewrites requests to look like Claude Code; its own join page says pooling breaks Anthropic's terms. | Only the status view (capacity left, burn rate, reset clocks). None of the broker or proxy code. |
| **T3 Code** | Open-source bring-your-own-subscription GUI that starts Codex, Claude Code, Grok and OpenCode from a server on the user's machine; listed by OpenAI as an open-source "Sign in with ChatGPT" integration [U against the project's own docs]. | The closest existing product shape: a local GUI driving official harnesses with the user's own logins. |

Three architectures exist in the wild: **slot swap** (one config dir, one
active account per tool, running sessions keep the old account); **per-process
home isolation** (accounts run concurrently, the CLI logs in and refreshes in
its own home); **local gateway** (the tool, not the vendor CLI, talks to the
backend). Sloperator uses the second.

### Maintainer bots

| Project | What it does | What we take |
|---|---|---|
| **yazinsai/auto-maintainer** (v0.5.2, 54 stars, last push 2026-04-23) | Not a daemon: `npx auto-maintainer init` writes four GitHub Actions workflows, two policy files and 26 labels, and sets two repo secrets. Triage and implement run `anthropics/claude-code-action`; the merge gate and release runner are deterministic bash. State is labels and hidden HTML comments. | The deterministic gate's conditions (below); incremental review keyed on the last reviewed SHA; treating issue and PR text as untrusted; repo policy appended after the system prompt. |
| **anthropics/claude-code-action** (10.2k stars) | `@claude` mentions and automation prompts in Actions; commits to a branch. Triggering user must have write access; fork PRs skipped by default; for non-write authors, config comes from the base branch; does not open or merge PRs by default. | The defaults: write-access gate, instructions from the base branch, no merge by the agent. |
| **OpenAI Codex cloud / `openai/codex-action`** (1.3k stars) | `@codex review`, automatic review on PR open, cloud tasks that produce PRs, a documented "autofix CI" recipe. No auto-merge found. Docs warn not to expose `CODEX_API_KEY` to jobs that run repo code. | Review and fix are separate steps; secrets never reach jobs that run untrusted code. |
| **GitHub Copilot coding agent** | Assign an issue; it opens a draft PR on a `copilot/` branch and iterates. Default-on egress firewall; only write-access users' comments are processed; Actions on its PRs need "Approve and run"; the requester cannot approve their own agent PR. | The agent never self-approves; untrusted pushes are gated; network allowlist for outside code. |
| **Cursor Bugbot + Autofix** | PR review; Autofix proposes fixes a human accepts. | A "propose only" mode below full autonomy is a sensible later setting. |
| **OpenHands resolver** (95k stars) | `fix-me` label or mention; draft PR on success, branch on failure; sandboxed runtime container. | Container runtime by default for code that runs. |
| **Sweep** (7.7k stars, no pushes since 2025-09), **Devin** [U] | Issue-to-PR bots. | The GitHub-bot form factor is commoditised; humans merge. |
| **Mergify, Kodiak, bors, GitHub merge queue, Renovate automerge** | Deterministic merge automation inside branch protection; Renovate delegates the merge to GitHub's native auto-merge. | The merge step is a rules engine. Never use an admin override; let GitHub refuse. |
| **PR-Agent (16.9k stars), CodeRabbit, Greptile** | Review comments, summaries, labels; no merge. | Reviews are cheap and safe. |

What auto-maintainer lacks, and Sloperator needs: its triage agent holds a
`repo,workflow` PAT with `Bash(gh:*)` on `pull_request_target` with any user
allowed to trigger, so only the prompt stands between an injected comment and
a merge; the LLM applies the ready-to-merge label and the gate does not check
who applied it; the changes-requested test counts any historical review; it
labels a PR merged when auto-merge was only queued; no bound on revisions
across runs; no CI-fix loop, no branch watching, no per-project model or
account, Claude only, no local or container option, no log UI; and a
one-year subscription token lives as a repo secret.

## 3. Subscription accounts and usage

### Design

1. **Account = isolated home or in-place local profile.** Isolated accounts use `~/Library/Application Support/Sloperator/accounts/<provider>/<uuid>/`, mode 0700, passed to every child process of that account as `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GROK_HOME` or `HOME` (for `agy`). Accounts run concurrently with no swapping. A person may also opt in to use an already-signed-in local CLI profile (`agy`, `claude`, `codex`) in place without copying tokens or deleting their home directory on removal.
2. **Sign-in is the vendor's command**, run through the host's process command with the account's environment: `claude auth login`, `codex login` (or `codex login --device-auth`), `grok login` (or `--device-auth`), and interactive `agy` (Google account). Identity/status afterwards: `claude auth status`, `codex login status` + `app-server` `account/read`, `email` in Grok's `auth.json`, and `agy usage --json`.
3. **Refresh is the vendor CLI's.** No direct token-endpoint calls. For idle accounts, run a cheap official command on a jittered timer so the CLI refreshes itself, serialised per account so a keepalive never overlaps a live session. Mark an account lapsed on `authentication_failed`, a `refresh_token_*` error, Grok's re-auth prompt, or Antigravity's `authentication required` / `Please sign in` error. The spec's "renewed five minutes ahead of expiry" maps to this.
4. **Where credentials rest.** Claude writes a per-directory Keychain item itself (on Linux, `.credentials.json` mode 0600 in its config dir). Pass `-c cli_auth_credentials_store="keyring"` for isolated Codex homes on macOS, so a locked or refused Keychain fails rather than leaving `auth.json` behind, and `"auto"` on Linux, so Codex uses the Secret Service where one runs and `auth.json` in that home otherwise (`"keyring"` fails outright where no Secret Service runs) (local Codex accounts keep their existing credential store). Antigravity (`agy`) keeps its token in one OS keyring item (Secret Service `gemini`/`antigravity`) whatever `HOME` is, so an isolated `agy` account must also force agy's file store, `$HOME/.gemini/antigravity-cli/antigravity-oauth-token` (no other variable moves it; `GEMINI_HOME` and `ANTIGRAVITY_GEMINI_DIR` do not). Grok keeps 0600 files inside its 0700 home. Sloperator's own record holds the identifier, label, plan, whether it is local, last-known windows and the sign-in's end date, never a token.
5. **Usage** is one list of windows per account: label, used percent, reset time, scope. Label by the server's own window length; do not assume. Passive sources first (events from running sessions), active polls for idle accounts, sequential, at most every 5 minutes, honouring `Retry-After`. A window whose reset has passed reads 0%.
6. **Exhaustion** is classified per provider into `Exhausted {window, resetsAt?}`, `AuthDead` or `Transient`. Exit codes alone are useless: all four CLIs exit 1.
7. **Switching** ranks within one provider only. Exclude lapsed and spent accounts; prefer the most room on the tightest window. On exhaustion, the cut-short turn is run again under the next account's home.

### Claude (Claude Code; Pro, Max, Ultra, Team)

| Topic | Fact |
|---|---|
| Storage | [V] macOS login Keychain generic password, service `Claude Code-credentials`, account = Unix user name. Fallback `~/.claude/.credentials.json`, mode 0600. Blob `{"claudeAiOauth": {"accessToken", "refreshToken", "expiresAt" (ms), "scopes": [...]}}`. |
| Isolation | [V] `CLAUDE_CONFIG_DIR` moves `.credentials.json` and keys the Keychain entry to that directory; the docs' "Log in with multiple accounts" recommends one config dir per account. [V in accsw only] namespaced service = `Claude Code-credentials-<first 8 hex of sha256(NFC(dir path))>`; `CLAUDE_SECURESTORAGE_CONFIG_DIR` selects it alone. |
| Identity | [V] `~/.claude.json` key `oauthAccount` (`emailAddress, accountUuid, organizationUuid, organizationName, organizationType`). |
| Login | [V] `claude auth login` with a scoped config dir; `claude auth status --text` reports when the sign-in ends. The sign-in has a hard end date that use does not extend. |
| Env-only credential | [V] `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` (one year), above `/login` credentials in precedence, not read in `--bare` mode. Not used by Sloperator on the Mac: it would be a credential the app holds. |
| Refresh (for reference; we do not call it) | [V] `POST https://platform.claude.com/v1/oauth/token`, JSON `{grant_type:"refresh_token", refresh_token, client_id, scope}`, client id `9d1c250a-e61b-44d9-88ed-5944d1962f5e`. A `User-Agent` is required or Cloudflare answers 403 "error code: 1010". One valid refresh token per grant; last refresher wins. |
| Usage, official | [V] Headless `claude -p /usage --output-format stream-json --verbose --no-session-persistence --setting-sources user --strict-mcp-config --tools ""` runs `/usage` as a local `<synthetic>` command (0 tokens, 0 API duration, no inference turn) and emits `usage_report.rate_limits.limits[]` (`session`, `weekly_all`, `weekly_scoped` with ISO `resets_at`) on `claude 2.1.331` (and `<synthetic>` text on `2.1.177`). Status-line stdin JSON carries `rate_limits.five_hour` and `rate_limits.seven_day`, each `{used_percentage, resets_at (epoch s)}`; Pro, Max and Ultra only, after the first response. [V, sdk.d.ts 0.3.284] Stream-json and the Agent SDK emit `{type:"rate_limit_event", rate_limit_info:{status:"allowed"|"allowed_warning"|"rejected", resetsAt, rateLimitType:"five_hour"|"seven_day"|"seven_day_opus"|"seven_day_sonnet"|"seven_day_overage_included"|"overage", utilization, overageStatus, isUsingOverage}}`. |
| Usage, undocumented | [V] `GET https://api.anthropic.com/api/oauth/usage` with `Authorization: Bearer <accessToken>`, `anthropic-beta: oauth-2025-04-20`, a `claude-cli/…` User-Agent. Two shapes: flat `five_hour`, `seven_day`, `seven_day_sonnet`, `seven_day_opus`, each `{utilization, resets_at}`, plus `extra_usage`; or `limits[]` of `{kind: "session"|"weekly_all"|"weekly_scoped", percent, resets_at, scope.model.display_name}`. Identity at `GET /api/oauth/profile`. Calling these needs the token read out of the store, which the decision above rules out; do not ship it. |
| Exhaustion | [V] `rate_limit_info.status == "rejected"` with no usable overage; assistant-message error enum includes `rate_limit`, `billing_error`, `authentication_failed`. Strings: "You've hit your session limit", "You've hit your weekly limit", "You've hit your Opus limit", "Login expired · Please run /login", "OAuth token revoked". [U] exit code and `resetsAt` units (seconds or ms). |
| Live gotcha | [V] An expired login produced an assistant message with `"error":"authentication_failed"` and a result with `"is_error":true`, `"terminal_reason":"api_error"` but `"subtype":"success"`. Key on `is_error` and `terminal_reason`, never on `subtype` alone. |
| Plans (claude.com/pricing, 2026-12-02) | Pro $20/month; Max $100 (5x Pro; $100/month API credits); Ultra $200 (10x weekly; no 5-hour limit for verified accounts; $200 API credits); Team Standard $25/seat, Premium $125/seat. Pro and Max have a rolling five-hour limit and a weekly limit that resets at a time fixed per account; Max and Ultra have a separate weekly Fable limit; Opus and Sonnet limits are reported separately. Chat, Claude Code, Cowork and cloud sessions draw from one pool. |
| Past a limit | Usage credits at API rates with an optional monthly cap; monthly API credits cover `claude -p` only with an API key from the linked Console organization; or wait: Claude Code can wait in an open session and continue after the reset. |
| Models | [V] aliases `default`, `best`, `opus` (`claude-opus-5-5`), `sonnet`, `haiku` (`claude-haiku-5-5`), `fable` (`claude-fable-5-2`), `opusplan`, `opus[1m]`, `sonnet[1m]`. |

### ChatGPT (Codex CLI)

| Topic | Fact |
|---|---|
| Storage | [V] `$CODEX_HOME/auth.json` (default `~/.codex`): `{auth_mode?, OPENAI_API_KEY, tokens:{id_token, access_token, refresh_token, account_id}, last_refresh}`. `cli_auth_credentials_store = file | keyring | auto | ephemeral`; Keychain service `Codex Auth`, key `cli|<first 16 hex of sha256(canonical CODEX_HOME)>`, so each `CODEX_HOME` gets its own item. |
| Login | [V] `codex login` under a scoped `CODEX_HOME`; `codex login --device-auth` (beta; must be enabled in ChatGPT security settings or by a workspace admin); `--with-api-key`; `--with-access-token`. PKCE redirect is `http://localhost:1455/auth/callback`, so two sign-ins cannot run at once. |
| Refresh | [V] The CLI refreshes when the access-token `exp` is within 5 minutes or `last_refresh` is older than 8 days. Tokens rotate; `refresh_token_expired`, `refresh_token_reused`, `refresh_token_invalidated` are permanent. Codex reloads storage before refreshing and skips if the on-disk token changed. OpenAI's CI guidance: one `auth.json` per runner, never across concurrent jobs or machines, let Codex refresh it. |
| Usage, documented | [V docs] app-server method `account/rateLimits/read` and notification `account/rateLimits/updated`: `usedPercent`, `windowDurationMins`, `resetsAt`, `limitId`, `planType`, `credits`, multi-bucket `rateLimitsByLimitId`. This is the path to use: it is official and the CLI holds the token. |
| Usage, undocumented | [V] `GET https://chatgpt.com/backend-api/wham/usage` with `Authorization: Bearer` and `chatgpt-account-id`: `plan_type`, `rate_limit.primary_window` and `.secondary_window`, each `{used_percent, limit_window_seconds, reset_at (epoch s)}`, plus `additional_rate_limits[]`. Primary is the 5-hour window, secondary the weekly. The CLI also reads response headers `x-codex-primary-used-percent`, `-primary-window-minutes`, `-primary-reset-at`, the `x-codex-secondary-*` family, `x-codex-credits-*`, `x-codex-rate-limit-reached-type`. |
| Exhaustion | [V] error body `type: "usage_limit_reached"` with `resets_at`; also `usage_not_included`. Message starts "You've hit your usage limit…"; workspace variants "Your workspace is out of credits…", "You hit your spend cap…". [U] exact `codex exec --json` shape (expect `turn.failed`). |
| Plans (learn.chatgpt.com/docs/pricing, 2026-12-02) | Free, Go $8, Plus $20, Pro $100/$200/$500, Business $20 to $25 per user. Plus and standard Business have a five-hour window; Pro has none at present; weekly limits may also apply. |

### Grok Build (xAI / SpaceXSI)

| Topic | Fact |
|---|---|
| What | [V] `xai-org/grok-build`, Apache-2.0, binary `grok`, installer `https://x.ai/cli/install.sh`. |
| Storage | [V] `~/.grok/auth.json`, 0600, atomic writes; `GROK_HOME` relocates the tree, `GROK_AUTH_PATH` only the auth file. A map keyed `"<issuer>::<client_id>"` to `{key, auth_mode, create_time, user_id, email, team_id, refresh_token, expires_at, …}`. File only, no Keychain backend. An externally rewritten `auth.json` is picked up on the next API call. |
| Login | [V] `grok login` (browser at `auth.x.ai`, loopback redirect), `grok login --device-auth`, `grok logout`. |
| Host hook | [V] `GROK_AUTH_PROVIDER_COMMAND` (or `[auth] auth_provider_command`) names a binary whose stdout is the token; re-run about 5 minutes before expiry with `GROK_AUTH_EXPIRED=1`. Official, but it makes the host own the credential, so Sloperator does not use it. |
| Refresh | [V] automatic before expiry (`GROK_AUTH_EARLY_INVALIDATION_SECS`, default 300) and on 401; `flock` on `auth.json.lock` coordinates processes. |
| Usage | [V] without touching the token: spawn `grok agent stdio` and call ACP extension `x.ai/billing`. Underneath: `GET https://cli-chat-proxy.grok.com/v1/billing?format=credits` → `{config:{creditUsagePercent (0-100), currentPeriod:{type:"USAGE_PERIOD_TYPE_WEEKLY"|monthly, start, end (RFC 3339)}, prepaidBalance, onDemandCap, onDemandUsed, …}, subscriptionTier}`. |
| Windows | [V] **No 5-hour window.** One pool per weekly or monthly period. |
| Exhaustion | [V] HTTP 402 always means a credit block; 403 counts only when the body contains "run out of credits"; heading "You hit your weekly limit." Headless: exit 1 with `{"type":"error","message":…}`; exit codes are only 0, 1, 130, 143. |

### Antigravity (Antigravity CLI `agy`; Google account — Free, AI Plus, AI Pro, AI Ultra)

| Topic | Fact |
|---|---|
| Install | [V] `curl -fsSL https://antigravity.google/cli/install.sh \| bash` (installs to `~/.local/bin/agy`). |
| Storage | [V] Config in `~/.gemini/antigravity-cli/settings.json`; tokens in one OS keyring item (Apple Keychain; on Linux Secret Service service `gemini`, user `antigravity`). Isolating `HOME` alone does **not** give a separate profile: `HOME=$(mktemp -d) agy usage --json` still reads the keyring login. agy falls back to its file store under `HOME` when the keyring is unreachable (`DBUS_SESSION_BUS_ADDRESS` invalid: "falling back to file"), over SSH (`SSH_CONNECTION`/`SSH_TTY` set) or under WSL. Tools the agent runs inherit the override: an unreachable D-Bus address makes `gh` lose its keyring login, while the SSH marker leaves their keyring working. A keyring call that times out (e.g. under a debugger) writes `~/.gemini/antigravity-cli/cache/antigravity-keyring-unavailable`, and for an hour agy then reads only the file store, so a keyring sign-in looks signed out. agy runs every tool command with `bash -c`, so `BASH_ENV` reaches each one. |
| Login | [V] Launch interactive `agy` with no arguments and sign in with a Google account (browser OAuth, or code loop over SSH). |
| Usage | [V] `agy usage --json` returns structured JSON (`status: "SUCCESS"`, `command.data.groups[].buckets[]`) with `window: "5h"` and `window: "weekly"`, `remaining_fraction` (`0..1`), `reset_time` (ISO 8601), and optional `disabled`. |
| Headless | [V] `agy --input-format stream-json --output-format stream-json` reading `{"event":"user","message":{"content":"..."}}` on stdin, with `--mode plan` (read-only) or `--dangerously-skip-permissions` (write) and `--model <slug>`. Emits `init`, `step_update` (`agent_response`, `tool`), and `result` NDJSON events. |
| Status | [V] Google replaced Gemini CLI consumer access with Antigravity CLI (`agy`) in June 2026. |

### Headless invocation

| CLI | Command and flags | Stream |
|---|---|---|
| `claude` 2.1.331 [V local] | `-p`; `--output-format text|json|stream-json` (`--verbose` needed with stream-json); `--model`; `--fallback-model`; `--effort low|medium|high|xhigh|max`; `--permission-mode acceptEdits|auto|bypassPermissions|manual|dontAsk|plan`; `--allowedTools`, `--disallowedTools`, `--tools`; `--append-system-prompt`; `--session-id`, `-r/--resume`, `-c`, `--fork-session`; `--max-budget-usd`; `--json-schema`; `--mcp-config`, `--strict-mcp-config`; `--settings`, `--setting-sources`; `--add-dir`; `--bare`; `--restricted`. `--max-turns` is not in this version's help [U]. | First line `{"type":"system","subtype":"init",…}` with `session_id`, `model`, `permissionMode`, `apiKeySource`, `claude_code_version`. Last, `{"type":"result",…}` with `is_error`, `terminal_reason`, `api_error_status`, `num_turns`, `total_cost_usd`, `usage{…}`, `permission_denials`. Retries emit `system`/`api_retry` with `error` in `authentication_failed | billing_error | rate_limit | overloaded | model_not_found | server_error`. |
| `codex` 0.156.1 [V local] | `codex exec [PROMPT|-]`; `--json`; `-o`; `--output-schema`; `-m`; `-s read-only|workspace-write|danger-full-access`; `-C`; `--ephemeral`; `--ignore-user-config`; `--ignore-rules`; `--skip-git-repo-check`; `-c key=value`. `codex exec resume <SESSION_ID>|--last`. `codex review --base <branch>`. | `thread.started{thread_id}`, `turn.started`, `item.started|updated|completed`, `turn.completed{usage{input_tokens,cached_input_tokens,output_tokens,reasoning_output_tokens}}`, `turn.failed{error{message}}`, `error{message}`. A rejected model arrived as `turn.failed` whose `message` is a JSON string with `status:400`, `code:"model_not_found"`: parse the nested JSON. |
| `agy` 1.5.25 [V local] | `--input-format stream-json --output-format stream-json`; `--mode plan\|accept-edits\|auto`; `--dangerously-skip-permissions`; `--model`; `--effort`; `--conversation`; `-c/--continue`; `agy usage --json`; `agy models`. | `init`, `step_update`, `result`. |
| `grok` (not installed; docs) | `-p/--single`; `-m`; `-s/--session-id`; `-r/--resume`; `-c`; `--cwd`; `--output-format plain|json|streaming-json`; `--always-approve`; `--no-auto-update`. `grok agent stdio` speaks ACP. | Event schema and usage fields not documented [U]. |

One adapter per CLI sits behind a common run event model: started (session,
model), message, tool call, usage, retry (reason), finished (ok, reason), with
the reason normalised to auth, quota, model unavailable, budget, turn limit or
crash. The Gemini and Grok adapters are provisional until tested against
installed binaries.

`claude -p` without `--bare` runs the checked-out repository's
`.claude/settings.json` hooks and `.mcp.json` servers with no trust prompt
[V]. Subscription auth cannot use `--bare`, so review runs pass
`--setting-sources user` and `--strict-mcp-config`, and consider
`--restricted`. Codex review runs use `-s read-only` and `--ignore-rules`.

## 4. GitHub accounts

| Option | For | Against |
|---|---|---|
| **OAuth app, device flow** (what `gh` does) | Works wherever the user has access; no install step; no client secret; no redirect | Coarse scopes (`repo` is everything); organisations with OAuth-app restrictions need approval; non-expiring tokens |
| **GitHub App, user tokens by device flow** | Fine-grained permissions; token only reaches repositories where the app is installed; 8-hour tokens with refresh | Must be installed per organisation or repository; device flow must be enabled on the app |
| **Import from `gh`** (`gh auth token --user <login>`; [V] gh 2.93) | Zero setup; this Mac's gh token already has `repo`, `workflow`, `read:org`, `gist` | Depends on gh; broad token; `gh auth switch` is global mutable state and must never be called by the app |

Decision: device flow as the primary path, import from `gh` as the fast
fallback, both producing the same per-account record. The device code is good
for fifteen minutes. An OAuth app needs scopes `repo`, `workflow`,
`read:org`. If the stricter GitHub App is registered instead, it needs
Metadata R, Contents RW, Pull requests RW, Checks R, Commit statuses R,
Actions RW (re-run), Workflows W (off unless a project fixes workflow files),
Administration R.

**Storage.** One Keychain generic-password item per account, account = numeric
GitHub user id (logins can be renamed), accessible after first unlock on this
device only so the unattended loop works while the screen is locked. This is
a credential Sloperator itself holds; GitHub's terms do not forbid that.

**Concurrent accounts.** Never rely on ambient state. Each child process gets
`GH_TOKEN` and a private `GH_CONFIG_DIR`, `GIT_CONFIG_GLOBAL` pointing at an
app-owned file, `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0`, and
`GIT_ASKPASS` (or an inline `credential.helper`) returning that run's token.
Do not use `osxkeychain`: it keys by host and bleeds one account into
another. Author identity through `GIT_AUTHOR_*` and `GIT_COMMITTER_*`.

**Calls.**

- Repositories the person can maintain: `GET /user/repos?per_page=100&affiliation=owner,collaborator,organization_member`, keep `permissions.admin || permissions.maintain`; or GraphQL `viewer.repositories{ viewerPermission }` in `ADMIN|MAINTAIN`.
- Pull request snapshot, one GraphQL query per repository: `pullRequests(states:OPEN)` with `number, isDraft, author, authorAssociation, isCrossRepository, maintainerCanModify, headRefOid, baseRefName, labels, mergeable, mergeStateStatus, reviewDecision, autoMergeRequest, mergeQueueEntry`, and the last commit's `statusCheckRollup` with `isRequired(pullRequestNumber:)` on each check run and status context. `isRequired` tells which checks are required without admin rights.
- Protection: `GET /repos/{o}/{r}/branches/{b}/protection` (admin) or `GET /repos/{o}/{r}/rules/branches/{b}` (readable more widely).
- Merge: `PUT /pulls/{n}/merge` with `merge_method` and **`sha`**; a moved head answers 409, which is the race guard. Native auto-merge: GraphQL `enablePullRequestAutoMerge`. Merge queue: `enqueuePullRequest`. Update branch: `PUT /pulls/{n}/update-branch` with `expected_head_sha`.
- CI: `GET /actions/runs?branch=&head_sha=&status=`, `GET /actions/runs/{id}/jobs?filter=latest`, `POST /actions/runs/{id}/rerun-failed-jobs`, `GET /actions/jobs/{id}/logs` (302 to a short-lived URL); `gh run view --log-failed`, `gh run rerun --failed`.

**Limits.** [V docs] 5,000 requests an hour per user, shared by all that
user's tokens; secondary limits of 100 concurrent requests, 900 REST points a
minute (GET 1, mutation 5), 2,000 GraphQL points a minute, about 80
content-creating requests a minute and 500 an hour; honour `retry-after` and
`x-ratelimit-*`. A REST `ETag`/`If-None-Match` 304 does not consume the
primary limit; GraphQL has no ETags. Plan: per repository, a conditional poll
of `/pulls?state=open&sort=updated` every 30 to 60 s as the "anything
changed" probe, the GraphQL snapshot only on change, back-off for idle
repositories, one scheduler per account.

A webhook relay (a Cloudflare Durable Object on slop.cash pushing to the app)
would only shorten latency. It is never a correctness dependency and is not
in the first release.

## 5. boat.dev containers

### What boat is

[V] Each sandbox is a full Linux VM with its own kernel: Ubuntu 24.04, x86_64
only, user `user` with passwordless sudo, systemd, Docker, `/dev/kvm`, no GPU.
Machines are in Germany, Finland and France; the region cannot be chosen.
Billed per second while running; egress is not billed.

| Size | $/hour | vCPU | RAM | Disk | Note |
|---|---|---|---|---|---|
| small | 0.018 | 2 | 4 GB | 51 GB | |
| default | 0.036 | 4 | 8 GB | 51 GB | |
| large | 0.072 | 8 | 16 GB | 111 GB | not on the free trial |
| xlarge | 0.200 | 16 | 32 GB | 251 GB | needs the $100 plan |

Plans are $20, $100, $500 and $2,000 a month, each returned as VM time at
these rates ($20 = 555 h of default, 100 sandboxes at once, 12/60/200 starts
per minute/hour/day). Extra starts cost $0.03 to $0.07 each, as much as 50 to
117 minutes of a default box, so reusing a box beats restarting it. Saved
snapshots: 10 per $20 of plan, then $0.056 a day each. Free trial: 7 days,
card required, 25 compute hours, 2 sandboxes at once, small and default only,
2-hour maximum auto-stop.

Lifecycle: create, stop (snapshots the disk; no compute charge; disk kept at
least 14 days), resume (can change size), fork, recover, delete. The auto-stop
TTL defaults to 1 hour and counts from creation or the last resume or extend,
**not from activity**. A stop saves disk only: memory and hand-started
processes are gone, so a run must be restartable from disk.

Pre-installed agent CLIs [V]: `claude`, `codex`, `pi`, `opencode`, `hermes`,
`openclaw`, `cursor-agent`, `prime-agent`, `kimi`, `vibe`. **`gemini` and
`grok` are not installed.**

boat's terms (effective 2026-10-12): TOS-8 lets a product give end users
their own sandboxes; TOS-6 forbids selling boat as plain compute. Sloperator
has the person sign in with their own boat account, so neither applies to us.
No SLA; a three-person company; may suspend accounts without notice.

### How Sloperator talks to boat

Through the `boat` CLI, as vibestack-remote does. Sloperator never sees or
stores a boat token. Invocations, all with `BOAT_NO_UPDATE=1` and a 3-minute
timeout (30 minutes for `new`, `resume`, `snapshot`) [V, `remote/boat.ts`]:

| Purpose | Command |
|---|---|
| Install | `curl -fsSL https://boat.dev/install | sh` (the person runs this) |
| Signed in? plan and sizes | `boat limits --json` (cache 1 h) |
| Sign in | `boat login` (browser; GitHub, Google, email code or AgentID) |
| Create | `boat new --type <t> --name "slop <repo> <key>" --ttl <sec> [--from <snapshot>] --json` |
| State, address | `boat info <id> --json` (`state`, `type`, `sshEndpoint` or `ip`) |
| Resume, optionally bigger | `boat resume <id> [--type <t>] --json` |
| Keep alive | `boat extend <id> --ttl <sec>` |
| Authorise SSH key | `boat ssh <id> true` (key `~/.ssh/ascii_box_ed25519`, user `user`; host key changes on every resume, so use a private known-hosts file with `HostKeyAlias=boat-<id>`) |
| Find orphans | `boat list --all --json` |
| Stop, delete | `boat stop <id> --yes`, `boat delete <id> --yes` |
| Images | `boat snapshot <id> <name>`, `boat snapshots --limit 1 --json`, `boat snapshot rm <name>` |

The alternatives were read and set aside: "Sign in with boat" OAuth 2 with
PKCE (`boat app create "<name>" --no-secret --redirect-uri http://localhost`;
authorize `https://boat.dev/api/boat/oauth2/authorize`; access token 1 hour;
every refresh returns a new refresh token, reuse after 1 minute disconnects
the app, and an app name cannot contain "boat"), and a pasted API key
(`boat api-key create <name> --preset ci --ttl 90d`). Both make Sloperator a
credential holder. The HTTP API (`https://boat.dev/api/v1`, `@boatdev/sdk`)
stays available if the CLI dependency ever becomes the problem.

### Sizing

Take vibestack's rule: the smallest type where `RAM x 0.9 >= need`, the need
being the memory of the heaviest command the repository runs: `memoryGb` in
`vibestack.json#remote` when the repository has one, else 6 GB, which lands
on default. Step down when `boat limits --json` shows the plan refuses a size
and say so. On exit 137 or an OOM kill, retry once one size up and remember
it. One job per box at a time, so sizing stays honest and one project's
secrets never meet another's.

### Lifecycle rules worth copying from vibestack-remote

- Always create with a finite `--ttl`: it is the dead-man's switch if the app dies. Because the TTL does not track activity, a running job must call `boat extend` every `min(ttl/3, 4 min)`.
- Record the box locally before waiting for it, name it with a prefix, and adopt by name after a timed-out `boat new`, so crashes never orphan a box.
- Stop after ten idle minutes; a stopped box keeps its disk, so the project's next job starts warm.
- A stopped sandbox still answers SSH for minutes; check `boat info` before trusting it.
- Sweep on launch and every few hours: list boxes with the Sloperator prefix, delete those with no live local record that have been stopped past a limit (vibestack: 168 h), re-checking state before each delete.
- Retry "could not reach the Boat API" and connection timeouts for 60 s before giving up.
- The repository reaches the box by `git clone` or fetch from GitHub inside the box; the result leaves as a pushed branch. No two-way worktree sync is needed, unlike vibestack.

### Cost

Show before a job: the size and its price per hour. Show during and after:
accrued compute uptime cost at each size's list price, per project (extra-start
and saved-snapshot fees are excluded from this estimate; boat's invoice is the
authority). `boat limits --json` gives the plan and what is left.

### Alternatives (list price for 4 vCPU / 8 GB, 2026-12-02)

boat $0.036/h; Northflank $0.133; Morph $0.20; Freestyle $0.265 (nested
virtualisation); E2B, Daytona, Blaxel $0.331; Fly Sprites $0.21 to $0.33;
GitHub Codespaces $0.36; Cloudflare Containers $0.15 to $0.40 (4 vCPU / 12
GiB cap, ephemeral disk); Modal $0.48 to $0.76; Runloop $0.63; Vercel Sandbox
$0.22 to $0.68. boat is about nine times cheaper than the usual sandbox price
and is what vibestack already drives. None of the others offers macOS except
Daytona; Xcode, iOS and macOS builds stay on the Mac.

## 6. Auto-maintainer

### The pull request machine

```
found -> reviewing -> (fixing <-> reviewing) -> approved -> merging -> merged
any   -> needs a person | closed
```

- **Found.** Classify the author (outside the repository's collaborators or not) and whether the change touches guarded paths: `AGENTS.md`, `CONTRIBUTING.md`, `.github/**`, `.claude/**`, `.mcp.json`, agent settings. A guarded pull request can be reviewed but never merged without the person.
- **Reviewing.** An agent run in a fresh worktree at the head commit, read-only, with a typed verdict (`--json-schema` or `--output-schema`): approve, ask for a fix, or refuse. The review never runs the change's code.
- **Fixing.** Only when attempts remain and the code may run where the work is placed. The host, not the agent, pushes the agent's commits to the pull request branch, never by force, and the pull request is reviewed again. A review must exist for the exact commit that merges.
- **Merging.** Sloperator calls `PUT /pulls/{n}/merge` with the approved `sha`. GitHub's refusal (branch protection, a conflict, a queue) goes to the person. Mark merged only after GitHub reports `merged: true`.
- Any new commit from someone else voids the approval and restarts the review.

### The merge gate

From auto-maintainer's gate, tightened: the latest verdict is approve for the
exact head commit; no reviewer's *latest* review is changes-requested;
GitHub says mergeable; no required check has failed. With "wait for CI" on,
every required check has finished and passed. With it off, pending checks are
tolerated and a failed one never is. The setting never bypasses branch
protection: where protection requires checks, GitHub refuses a merge on
pending checks and native auto-merge is the only compliant path.

### The CI watch machine

```
green -> red -> fixing -> fix proposed -> green
any   -> gave up (three attempts)
```

Read the failing job's log (`gh run view --log-failed` or the jobs logs
endpoint), make the fix on a branch of our own, open a pull request against
the watched branch. That pull request then goes through the pull request
machine. Never push to the watched branch.

### Instructions and trust

- The repository's README, CONTRIBUTING.md and AGENTS.md are read from the **base branch**, never from the pull request head; the person's own prompt for the project comes last and wins.
- Pull request title, body, comments and diff are quoted to the agent as untrusted data. Comments from non-collaborators are left out.
- The agent never holds a credential that can merge, approve, push to a protected branch or re-run workflows. Those are the engine's actions.
- Running a fork's tests runs its `postinstall`, build scripts and test code. On the Mac that exposes the home directory, Keychain-backed CLIs, the SSH agent and the LAN. So outside code runs in a container, or not at all, unless the person allows it on the Mac for that project.
- Children start with a minimal allowlisted environment; tokens go by env, never argv; tokens are redacted from logs before display and before any trace leaves.
- Work is bounded: three fix attempts per pull request, three per CI breakage. Exhaustion always ends with the person, never in a retry loop.
- Bot loops: ignore events caused by the app's own pushes and comments, identified by recorded commit and comment ids, not by hidden markers an attacker can forge.

Prompt injection near merge rights is documented in the wild: Aikido's
"PromptPwnd" (December 2025) leaked tokens from the Gemini CLI, Claude Code
and Codex actions through issue and pull request text; Microsoft (June 2026),
a CSA note (May 2026) and the GitInject paper cover the same class.

## 7. slop.cash and the auto-contributor

### What slop.cash is

slop.cash connects contributors and maintainers through GitHub and pays for
accepted outcomes. The live repository is `SlopDotCash/slopdotcash`, default
branch **`develop`** (read at `8d6a0f3`, 2026-12-06), rebuilt on Vibestack.
The local checkout at `/Users/shawwalters/slopdotcash` (`1304dbd85`,
18 Nov) is the obsolete pre-rebuild layout and about 1,300 pull requests
behind: do not read it.

- **Funding.** Each project picks one network and asset (Base, Ethereum, Robinhood Chain, Solana) and one on-chain vault. An amount is "Vaulted" only when the vault holds it; a pledge is not funds.
- **Pay.** No per-issue bounties and no claims. Slopbot sizes each merged pull request and assigns Points (Micro 10 up to Exceptional 750). Each UTC month a funded project's pool is shared by Points, minus a 2% fee and a published maintainer share of 0 to 30%. Useful reviews earn credit shared among the first five distinct reviewers. So the amount to rank by is a **monthly pool to be shared**, not a price per task: expected value per pull request = pool x (your Points / all Points that month).
- **Costs.** An optional per-project submission fee (1 to 10 in stablecoin, refunded on merge, kept if closed unmerged); a standing-deposit alternative covering at most 10 open pull requests; an owner intake cap and a platform backlog rule that remove a project from discovery; penalties (spam -30, malicious -240, rule violation -10, missing evidence -10).
- **Evidence** is text in the pull request body, not an upload: `## Evidence`, `Change types:` (`non-ui|ui|performance|hardware|docs`), `Test results:`, `Proof of change:`, and per type `Runtime logs:`, `UI video:`, `UI screenshots:`, `Benchmarks:`, `On-device testing:`, one line per field with inspectable HTTPS artifacts; plus a `Made via @slopdotcash` footer naming provider, model and client, and a `Slop-Wanted: <link>` line for a wanted item.
- **Maintainer context** per project is the registry revision's `contribution` object: `approvedScope`, `contributionGuide`, `supportedTasks`, `requiredTests`, `reviewExpectations`, `securityContact`, `closurePolicy`, `maintainerNotes`. Where a field is empty, the repository's own `AGENTS.md` and `CONTRIBUTING.md` govern.
- **Hard limits for agents.** Never open, draft or claim an issue; never self-approve or merge; never move money or sign; never open or approve the sign-in link (only the operator does); if no suitable work, stop: "do not invent work for Points".

### Existing contributor tooling (in `skills/` of slopdotcash)

`skills/slop/SKILL.md` (entry at `https://slop.cash/SKILL.md`),
`skills/slop-contributor/SKILL.md`, `skills/slop-maintainer/SKILL.md`, and
`skills/project-contributor-template/` with scripts: `run-receipt.mjs`
(3,722 lines: `start`, `disclose`, `session`, `opened`, `finish`,
`evaluation`, `authorize`, `preview`, `trace-on/off`), `session-export.mjs`
(2,118 lines, the trace cleaner), `live-report.mjs` (4,054 lines, read-only
GitHub inventory that holds back assigned, claimed, draft and under-review
items), `skill-authority.mjs`, `terms-preflight.mjs`, `wallet-claim.mjs`.
An MCP server at `POST https://slop.cash/mcp` offers `find_funded_work`,
`get_project_skill {projectId, role?, client?}` and `check_earnings`.
Sloperator reuses the published installer, `live-report.mjs` and the cleaner
unchanged rather than reimplementing their exclusions and checks.

### The API

Base URLs: site and API `https://slop.cash`; trace API
`https://api.slop.cash` (staging `https://staging.slop.cash`); identity
`https://identity.slop.cash`.

**Sign-in for an agent** (GitHub only, device-style):

1. `POST https://identity.slop.cash/v1/oauth/start {audience:"private-trace-api"}` → `{flowId, authorizationUrl, pollCapability, expiresAt, pollAfterSeconds}`. Flows expire in five minutes.
2. The person opens `authorizationUrl`.
3. `POST /v1/oauth/poll {flowId, pollCapability, audience}` → `{status:"pending", retryAfterSeconds}` or `{status:"complete", assertion, assertionType:"SlopIdentity", expiresAt}`.
4. `POST https://api.slop.cash/api/v1/auth/session` with header `x-slop-identity-assertion` → `{token, tokenType:"Bearer", expiresAt}`, role `contributor`. **Lifetime 600 seconds. No refresh token.**

**Endpoints that exist.**

| Need | Endpoint | Shape |
|---|---|---|
| Cleared projects | `GET /.well-known/slop/projects.json` | `{schemaVersion:"1", projects:[{project_id, project_url, repository, skill, skill_source, review_skill, review_skill_manifest, wanted}]}` |
| Skills index with pool state | `GET /.well-known/agent-skills/index.json` | entries with `pool{state:"funded"|"funding-unverified"|"external-prize"|"security-bounty-only", monthlyPool, vaultFunded, lockedByPledges, currency, monthlyCapMinor, monthlyCapDisplay}`. On `develop`; not yet populated in production. |
| All projects | `GET /api/v1/projects` (public, CORS `*`) | objects with `id, status, listingTier, repositories[{id, integrationBranch}], contribution{…}, reward{kind:"monthly-pool", currency, chain, monthlyCapMinor, monthlyCapDisplay, fundingState, paymentMode, feeBasisPoints, payoutExclusions}, rewardAsset{symbol, decimals,…}, modelPolicy, skill, reviewSkill, terms, escrow, funding` |
| One project | `GET /api/v1/projects/:id` | `{project, revision, manifestSha256, updatedAt, skillsPublished, vetting}`; 410 when paused or restricted |
| Actual funding | `GET /api/v1/pool-funding` | `{schema:"slop-pool-funding-v1", projects:[{projectId, vaults:[{network, vault, freeBalance, monthStarts[{period, freeBalance}], openPledgedGross, pledges[…]}]}]}`; balances are base-unit strings and decimals differ per asset |
| Wanted work | `GET /api/v1/projects/:id/wanted` | `{projectId, items:[{number, repository, title, description, link, state:"open"|"done"|"withdrawn", createdAt}]}`, max 50 |
| Queue health | `GET /api/v1/merge-activity` | per repository: `lastMergedAt, waitingOutside, mergedOutsideLast30Days, medianHoursToMerge, openOutside, wantedIssues[…]` |
| Submission fee | `GET /api/v1/submission-fee/items/:repositoryId/:pullNumber`, `/api/v1/submission-fee/rate` | public |
| Create run | `POST api.slop.cash/api/v1/runs` (Bearer, `Idempotency-Key`) | `{clientRunId, projectId, repository, projectPolicyRevision, provider, model, client, clientVersion}` → `{serverRunId, clientRunId, state}` |
| Record the pull request | `POST /api/v1/runs/:runId/events` | `{kind:"pull_request_opened", occurredAt, source, githubObjectId?, githubUrl?, headSha?}` |
| Trace upload | `POST /api/v1/runs/:runId/trace-intents` `{sha256, sizeBytes, contentType, termsVersion}` → `{uploadUrl, expiresAt}`; `PUT /api/v1/trace-uploads/:capability` with the exact bytes, `Digest`, `text/plain` or `application/x-ndjson`, max 8 MiB; `POST /api/v1/runs/:runId/finalize` | |
| My traces, earnings | `GET /api/v1/traces/me`, `/api/v1/payments/me`, `/api/v1/points/me` | cookie session only |
| Public qualifications | `GET /api/v1/trace-qualifications` | per qualifying trace: run, GitHub user id, project, pull request node id, digest |

Live on 6 Dec: 11 projects with vaults, 7 with a non-zero free balance (asi,
charter, eliza, fly-ai, hyperliquid-source, slopdotcash, thenetwork).
Production deploys from `main` and can lag `develop`.

**Endpoints that do not exist** are listed under
[What needs the owner](#12-what-needs-the-owner).

### The contributor loop

1. **Discover.** Fetch `/.well-known/slop/projects.json`, `/api/v1/projects`, `/api/v1/pool-funding`, `/api/v1/merge-activity`.
2. **Rank.** Keep projects with `status=active`, `skillsPublished`, `reward.kind=monthly-pool`, a vault balance covering this month's pool (a pledge without a vault is unfunded), and intake open. Compare pools in US cents: stablecoins directly; a token with no dollar price counts as zero and sorts after every priced pool. Take the highest.
3. **Prepare.** Clone or update the checkout; verify and install the project skill with the published installer (manifest at `<project_url>skill-manifest.json`, SHA-256 compared); read `project.contribution`, then `AGENTS.md`, `CONTRIBUTING.md`, `README.md`.
4. **Inventory.** Wanted items, `slop-wanted` issues, other open issues, open pull requests lacking review or evidence, and defects reproduced locally. Drop anything with an open pull request naming it, anything assigned, claimed, draft or under review, and anything this user already attempted.
5. **Work, prove, submit.** Start the run; branch from the integration branch; reproduce on base; fix; run `requiredTests`; re-check that the item is still free; push to the fork; open one pull request with the evidence block and footer.
6. **Record.** `pull_request_opened` event; trace upload when the option is on; finalise. A failure here never changes the pull request.
7. **Move on** when the inventory holds nothing still to do; revisit a dry project each hour and when slop.cash lists new wanted work.

Human gates: the slop.cash sign-in approval, fee payment, wallet actions,
security reports. A `slopbot:fee-needed` label is surfaced to the person and
never paid by the app.

## 8. Traces

- **Contract.** `private-trace-v4`. NDJSON of `user | assistant | tool_call | tool_result` events with timestamps, covering the run from start through verification, naming provider, model, client, repository, start and end times and end commit; at most 8 MiB.
- **Who may store.** Only a contributor run that recorded exactly one `pull_request_opened`. No run kind exists for maintainer review or merge sessions.
- **What it earns.** A qualifying trace doubles the author's own accepted-work Points for that merged pull request, once, from reward month 2026-12. Nothing is sold; paid licensing was retired 30 Nov 2026 and its routes answer `licensing_retired`.
- **Retention.** Permanent and private. There is no delete route; the UI must say so before the option is left on.
- **Cleaning.** Run the published cleaner (`session-export.mjs`) unchanged so the server's structural check passes: credentials, environment values, ignored files, content outside the repository and absolute paths become `[REDACTED:*]` markers; source is kept only for OSI-licensed repositories. Pattern cleaning can miss secrets, so add a second scan (entropy and known key formats) and let the person open the cleaned file.
- **Consent.** On by default, shown with path, byte count, media type and digest per the contract. Off sends nothing and costs only the doubling. slop.cash's own switch is machine-local (`trace-on`, `trace-off`); the account has no readable consent setting.
- **Attribution.** The server already binds trace → run → GitHub user id → pull request node id → digest and publishes it at `/api/v1/trace-qualifications`.
- **Sign-in cost.** Each stored trace needs a live 10-minute grant, and each grant needs the person's approval in a browser. Until slop.cash offers a longer device grant, a cleaned trace waits on the Mac for the next approval.

## 9. Desktop shell, packaging, signing and release

### What vibestack offers

- Sloperator is scaffolded from create-vibestack v0.3.8 (2026-12-06), `standard` target: `apps/app` (Vite + React SPA with `.vibe` shell code), `packages/ui`, `packages/design-system`, `packages/cli`, `alchemy.run.ts`, one workflow `check.yml`. Catalog pins: effect 4.1.1, vibelang 0.0.13, vite 8.3.5, vitest 5.1.0, alchemy 2.0.0-beta.85.
- `--target tauri` exists but assumes a **Rust** domain core, writes a plain-React `apps/web` with no VibeLang, and its `src-tauri/src/lib.rs` `run()` never builds a `tauri::Builder`. Its release workflow has no signing, notarisation, updater or upload. We keep only the idea of `tauri.conf.json`; the shell is ours to write.
- `vibestack package` runs `cargo tauri build`; `vibestack device --tauri` runs `tauri dev`.
- Electron: nothing. `AGENTS.md` says native shells use Capacitor, Tauri or UniFFI.

### Why Tauri with the engine in the webview

The desktop research compared Electron 45, Tauri 2.13 and Swift + WKWebView
and leaned to Electron on one ground: the backend was assumed to be Node
code. That assumption is what the decision removes.

- Electron 45.6.1 embeds Node 24.23.0; the stack rule is Node 26. Electron is outside vibestack's named shells and costs about 100 MB per architecture.
- A Tauri Node sidecar would ship a 40 to 60 MB runtime per architecture, built per target triple and signed, plus a hand-written IPC protocol and a second process to supervise.
- The engine needs only three things from the machine: run a process with an environment and stream its output; make an HTTP request the browser's CORS rules would block; read and write files under the app's support directory. A thin Rust host gives exactly those. Everything else is the same JavaScript the browser build runs.
- Result: one engine, one state store, a shell of about 10 MB, one thing to sign, and a web demo that runs the real engine on a simulated host.

What this costs, and must be verified:

- The webview is the system WKWebView, not the Chromium that vibestack's browser tests and Bombadil exploration drive. Engine behaviour is covered by the simulated host in Chromium; WKWebView differences need a manual pass per release.
- A hidden WKWebView throttles timers and may suspend. The window must hide to the menu bar rather than close, with background throttling turned off in the window configuration; that this keeps a loop beating for hours with the lid open and the window hidden needs a soak test.
- Engine code that imports `@effect/platform-node` cannot run in a webview. Process, HTTP and file access must be Effect services backed by the host commands.
- The process command is a general "run this binary" capability exposed to web content. The webview must load only the bundled app, with a strict CSP, no remote content and Tauri capabilities scoped to the main window, and the command should allowlist the binaries it will run (`claude`, `codex`, `grok`, `gemini`, `gh`, `git`, `boat`, `ssh`).
- A Finder-launched app does not inherit the shell `PATH`, so CLIs under Homebrew, nvm or `~/.local/bin` are not found. Resolve the login-shell `PATH` once at start, or store absolute paths.
- Do not enable the App Sandbox: a sandboxed app cannot run user-installed CLIs or use their config.
- Sign-in commands that expect a terminal (`claude auth login`, first-run `gemini`) may need a pseudo-terminal from the host rather than plain pipes [U].

### Shell features

Tray icon (core) plus `tauri-plugin-single-instance` and
`tauri-plugin-notification` are wired in `desktop/Cargo.toml` [V]. Autostart
(login item), deep-link, `LSUIElement` (hiding the Dock icon), and
`tauri-plugin-updater` are not yet added and remain planned desktop additions.

### Signing and notarisation

This Mac is ready for local signing [V]: `security find-identity -v -p
codesigning` shows a valid **Developer ID Application** identity (team
`25877RY2EH`); Xcode 26.4.1; `notarytool` 1.1.1; macOS 26.2 arm64; cargo
1.94.0; Node v26.13.0 installed under nvm (the shell default is v24.15.0);
`~/.appstoreconnect/private_keys` holds one key file, validity unchecked.
`desktop/tauri.conf.json` sets `minimumSystemVersion` to `14.0` [V].

For CI, `.github/workflows/release.yml` [V] triggers on a `v*` tag on
`macos-latest` (`pnpm desktop:build`, universal Apple silicon + Intel), signs
with hardened runtime when `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`
and `APPLE_SIGNING_IDENTITY` are set, notarises and staples with `APPLE_ID`,
`APPLE_PASSWORD` and `APPLE_TEAM_ID` (API-key notarisation via `APPLE_API_KEY`
and `tauri-plugin-updater` feed uploads are not wired yet), verifies with
`codesign`, `xcrun stapler validate` and `spctl`, and uploads `Sloperator.dmg`
and `Sloperator-<version>-universal.dmg` to the GitHub Release on
`SlopDotCash/sloperator`.

Until secrets exist: Apple silicon will not run unsigned code, so an ad-hoc
signature is the minimum. A downloaded ad-hoc build is blocked by Gatekeeper;
since macOS 15 the person must go to System Settings > Privacy & Security >
Open Anyway (or `xattr -dr com.apple.quarantine /Applications/Sloperator.app`).
Ad-hoc builds cannot auto-update and re-prompt for Keychain access on every
build.

The vibestack-remote wrapper on this Mac sends `pnpm` builds to a Linux box,
which cannot build a dmg. Local packaging has to run on the Mac itself.

The release repository is `SlopDotCash/sloperator` (`origin/main` is
configured) [V]. It must stay public for unauthenticated DMG downloads and any
future updater feed.

## 10. Web deploy

The web build is the same React UI and the same engine on the simulated
host. `alchemy.run.ts` (identical to the template) deploys `apps/app` as a
Cloudflare Worker with Static Assets and single-page-application fallback,
binds a custom domain only on the `production` stage from `APP_DOMAIN`, and
verifies `/` for `id="root"` after deploy.

```
APP_DOMAIN=app.slop.cash pnpm cli deploy --stage production --verify
```

- Credentials: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (or `~/.alchemy/profiles.json`); Alchemy does not read Wrangler's OAuth token. Token scope as the alchemy skill describes: Workers Scripts Edit, Workers Routes Edit, R2 Storage Edit, Zone Read.
- State: `Cloudflare.state()` needs Secrets Store Write and a one-time `pnpm exec alchemy state bootstrap --backend cloudflare`; otherwise R2 state with `R2_STATE_ACCESS_KEY_ID` and `R2_STATE_SECRET_ACCESS_KEY`.
- The `slop.cash` zone is on slop.cash's Cloudflare account (its Pages project is named `eliza-computer`; its CI uses `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`). The deploying token must belong to that account.
- `.github/workflows/deploy.yml` [V] builds once with Turbo, hands prebuilt output to Alchemy (`VIBESTACK_PREBUILT=1`), and deploys to `app.slop.cash` from `main` with `concurrency: { cancel-in-progress: false }`. `.github/workflows/check.yml` runs offline checks on pull requests.
- For consistency in slopdotcash: add the host to `PRODUCTION_DOMAINS` (`deploy/catalog.ts:45`), and to the browser-origin allow-lists only if the web build ever calls cookie or CORS-restricted routes. The simulated demo calls nothing.
- A "Download Sloperator for macOS" page on slop.cash is a change in slopdotcash (target `develop`): the frontend-addresses rule in `spec/app/index.md`, `packages/frontend/src/app/extraRouteHead.ts`, a page under `packages/frontend/src/screens/public/terms/`, `apps/app/public/_redirects` and `_routes.json`, a link in `apps/app/src/App.tsx`, and the sitemap and route tests. The link is `https://github.com/SlopDotCash/sloperator/releases/latest/download/<name>.dmg`.

## 11. Risks and terms of service

| Risk | Finding | What Sloperator does |
|---|---|---|
| **Anthropic: credential handling** | [V] code.claude.com/docs/en/legal-and-compliance, "Authentication and credential use": third-party developers may not offer Claude.ai login, route requests through plan credentials, or collect, store or intermediate Claude.ai credentials or session tokens; sign-in must complete through Anthropic's own flow; enforcement may come without notice. Allowed: an end user signing in to the unmodified binary with their own subscription. | `claude auth login` in an isolated `CLAUDE_CONFIG_DIR`; no token read, no self-run PKCE with Claude Code's client id, no `/api/oauth/usage` call, no token paste box, no `setup-token` collected. Usage comes from the binary's own events. |
| **Anthropic: programmatic use** | The Agent SDK note forbids offering plan login in products without approval; a separate credit for `claude -p` on subscriptions was announced for 2026-06-15 and paused, not cancelled; `--bare` (no OAuth) is planned as the default for `-p`. | Drive the published CLI, not the SDK. Expect the billing of unattended `claude -p` to change. |
| **Anthropic: naming** | A product may say it runs Claude Code; it may not use the Claude Code or Anthropic name or logo in its own product or feature name. | Provider labels are plain text. |
| **Google** | [V] Gemini CLI `docs/resources/tos-privacy.md` and `faq.md`: reaching the services behind Gemini CLI through third-party software using its OAuth is a violation that may bring suspension. Antigravity's terms permit wrapping the unmodified harness and headless mode, and prohibit credentials in third-party software, raw model proxying and pooling. In February 2026 Google suspended accounts, paying Ultra subscribers included, that used Antigravity OAuth through OpenClaw. | Gemini is the provider most likely to cost someone an account. Run only the unmodified CLI in its own home; make no direct quota calls; say the risk on the add-account screen; consider shipping Gemini behind an explicit acknowledgement or API-key only. |
| **OpenAI** | Terms of Use (2026-01-01): no sharing credentials or making the account available to others; no circumventing rate limits. `auth.json` is to be treated as a password. "Sign in with ChatGPT" is the sanctioned third-party path and expects several saved accounts with manual choice; it is not self-serve for paid or hosted apps. No report of bans for third-party harness use was found. | Official `codex login` per home; usage through app-server `account/rateLimits/read` rather than `backend-api`. |
| **xAI / SpaceXSI** | X-Subscription terms (2026-10-27): no sharing credentials, no making the account available to others. Multiple accounts are not addressed. `GROK_HOME` and device auth are documented. | Official `grok login` per home; usage through `grok agent stdio`. |
| **Rotating accounts to outrun limits** | No vendor permits it. OpenAI's terms forbid circumventing rate limits; Anthropic's limits assume ordinary individual use and its usage policy forbids multiple accounts to get around guardrails; an Anthropic engineer's reported statement that several Max accounts are fine is second-hand. Holding several accounts is allowed; automatic rotation whose purpose is to exceed limits is grey leaning risky. The VibeCloud research (`vibecloud/spec/product/prd.md` and `claude-and-pool.md` / `agents-other-vendors.md`) forbids silent rotation for a hosted multi-tenant cloud platform ("asks first"). Sloperator is a local single-user Mac app running only the user's own subscriptions, which narrows exposure compared to a hosted service, but the per-account ToS risk remains. | The owner asked for automatic switching and the spec has it on by default. **The owner must accept this risk.** Mitigations: the switch is always shown, logged and notified, never hidden; the accounts must be the same person's; no "never hit a limit" wording; no throwaway prompts to start or stagger windows; the setting can be turned off per provider. |
| **Subscription login inside a boat box** | Grey for every vendor when a third party hosts it; Anthropic allows hosting the unmodified binary where the end user signs in themselves. Copying a rotating OAuth file from the Mac to a box makes two holders of one refresh token. | See [open problems](#13-open-problems). |
| **Prompt injection and untrusted code** | Exploited in the wild ([section 6](#6-auto-maintainer)). | Agent never holds merge rights; instructions from the base branch; guarded paths go to the person; outside code runs only in a container or with the person's leave. |
| **Trace leaks** | Retention at slop.cash is permanent with no delete route; pattern cleaning can miss secrets. | Clean on the Mac with slop.cash's cleaner plus a second scan; the person can open the cleaned file. |
| **Undocumented endpoints** | `/api/oauth/usage`, `wham/usage`, `cli-chat-proxy…/billing`, `v1internal:retrieveUserQuota` can change without notice; integrations on `chatgpt.com/backend-api/codex` reportedly broke on 2026-05-27 [U]. | Prefer what the binaries report. An unknown window shows a dash. |
| **boat.dev** | Three-person company, no SLA, EU-only regions, may suspend without notice; TTL does not track activity; stopped disks may be deleted after 14 days. | Work falls back to the Mac; results always leave as a pushed branch; every box has a TTL. |
| **GitHub** | A broad `repo` token on the Mac; secondary rate limits; content-creation limits. | Keychain; one scheduler per account; conditional polling. |
| **Vendor churn** | Cursor became Grok Build (2026-08-14); Gemini CLI is being replaced by Antigravity; Codex docs moved to learn.chatgpt.com; plan names and prices move monthly. | Keep plan labels and model lists as data read from what is signed in. Re-verify terms before each release. |

## 12. What needs the owner

1. **Accept, or change, the account-rotation risk**: automatic switching on by default across the person's own accounts ([section 11](#11-risks-and-terms-of-service)).
2. **Decide the trace-revenue question**: the brief's share of data sales does not exist at slop.cash. Either drop it from Sloperator's promise (what the PRD does) or reverse slop.cash's 30 Nov decision with a new contract version and ledger.
3. **Register a GitHub OAuth app** under SlopDotCash with device flow enabled and give its **client id** (no secret is needed). Or register a GitHub App with device flow for narrower permissions.
4. **Signing secrets for CI**: export the Developer ID Application certificate (team `25877RY2EH`) to a `.p12` with a password; supply the App Store Connect API key, its key id and issuer id; generate the Tauri updater key pair. Add them as repository secrets.
5. **Release repository**: create `SlopDotCash/sloperator` as a public repository and add the remote.
6. **Cloudflare access for app.slop.cash**: a token on the account that owns the `slop.cash` zone (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and a choice of Alchemy state store.
7. **slop.cash endpoints that do not exist yet**:
   1. A long-lived desktop or device session: a new identity audience (for example `sloperator-desktop`), a refreshable or long-lived token approved once by the person at pairing, listed and revocable. Today's token lasts 10 minutes with no refresh.
   2. Bearer access to account reads: `/api/v1/traces/me`, `/api/v1/payments/me`, `/api/v1/points/me` are cookie-session only.
   3. A ranked "funded work" read that joins project, monthly cap, verified vault balance, a USD value for the asset, intake and backlog state and the submission-fee setting. Today Sloperator joins three endpoints and has no dollar price for project tokens.
   4. Evidence artifact hosting: no upload route exists for the videos, logs and screenshots a pull request's evidence block must link.
   5. Maintainer traces: a run kind for review and merge sessions, if "traces by default" is to cover the maintainer.
   6. A trace consent setting on the account that a client can read.
   7. Per-pull-request status for the author (verdict, fee asked, Points, doubling) as one authenticated read.
   8. Release metadata for the download page, if it should not hard-code a GitHub link.
   9. A claim or soft lease on work is absent by design ("Slop creates no claim"); adding one would be new product policy.
8. **The slop.cash download page** change in slopdotcash, once a signed dmg exists.
9. **Local packaging under vibestack-remote**: how dmg builds run on this Mac when `pnpm` is routed to a Linux box.
10. **A boat.dev account** with a plan that allows the sizes wanted (xlarge needs the $100 plan), and, for subscription agents in boxes, the subscriptions connected in boat's dashboard.

## 13. Open problems

1. **Continuing the same conversation after a switch.** Isolated homes isolate session history. The spec says the cut-short turn is run again on the next account; that needs the transcript or a hand-off. Options, none verified: symlink each account's session store to a shared directory; copy the transcript into the target home before `--resume`; restart with a generated summary of the work so far. Needs a spike per CLI.
2. **Subscription agents inside a boat box without relaying a credential.** The accounts are signed in on the Mac. A box by default receives the boat account's own connected model credentials (Claude via `CLAUDE_CODE_OAUTH_TOKEN` in boat, a ChatGPT or Grok subscription connected on boat's dashboard, `GEMINI_API_KEY`). That keeps Sloperator out of the credential path, but boat then holds one credential per vendor, so Sloperator's roster and switching do not reach into a box. The alternative, the person signing in inside each box by device code, does not scale. Until this is settled, the honest first release may run the agent on the Mac and only the repository's own commands (install, build, tests) in the box.
3. **Gemini.** Whether "Gemini" means the Gemini CLI at all after Google's move to Antigravity; whether consumer plans still work in it; whether Antigravity (which stores its login in the OS keyring) can be isolated per account; whether to ship Gemini at all given Google's enforcement.
4. **Does a cheap CLI command refresh an idle account's token**, for each of the four CLIs. If not, an idle account lapses silently and is only found when work switches to it.
5. **Exact failure output on a hard limit** for `claude -p` and `codex exec --json`, and all of Grok's and Gemini's stream schemas, none of which could be tested here.
6. **Usage for idle accounts without reading tokens.** Claude reports limits only from a running session; an idle account's windows are unknown until it is used. Codex app-server and Grok ACP can be asked. Gemini has no path.
7. **WKWebView as an engine host**: background behaviour over hours, memory growth of a long-lived page, and any Effect or VibeLang runtime dependency on Node APIs.
8. **Interactive sign-in from a GUI**: which vendor commands need a pseudo-terminal, and how the person completes a pasted-code flow.
9. **Dollar value of project tokens** for ranking pools; today unpriced pools sort last.
10. **Evidence hosting** for the contributor's pull requests until slop.cash offers an upload route.
11. **"Merge without waiting for CI" under branch protection**: GitHub refuses; the setting can only matter where checks are not required.
12. **GitHub install friction**: OAuth `repo` scope is broad; a GitHub App needs installing per organisation.
13. **boat capacity**: how often `boat new` finds no machine, cold-start time from a snapshot, and whether a long-running process keeps a box alive without `boat extend` (vibestack assumes not).
14. **Latency and data location**: boxes are in the EU only.

## 14. Sources that disagree

| Topic | Source A | Source B | Taken here |
|---|---|---|---|
| Gemini CLI on consumer plans | Vendor research, 2 Dec: Google ended consumer access to Gemini CLI on 2026-06-18 in favour of Antigravity CLI | Accounts research, 6 Dec: the gemini-cli repository (pushed 2026-12-04) documents AI Pro and Ultra daily limits and `GEMINI_CLI_HOME` | Unresolved; open problem 3. The spec's "Gemini counts requests by the day" follows B. |
| Shell | Desktop research recommends Electron with electron-builder | Decision: Tauri 2 thin host, engine in the webview, no Node at run time | The decision; the Electron case rested on a Node backend. |
| boat sign-in | boat research recommends OAuth with PKCE and `@boatdev/sdk`, refresh token in the Keychain | Decision: the `boat` CLI, no token held | The decision. |
| GitHub sign-in | Maintainer research recommends a GitHub App with device flow | Brief: a GitHub OAuth app client id | OAuth app first; GitHub App noted as the stricter option. |
| Automatic switching | Vendor research: "Do not ship automatic account rotation on a rate limit" | Brief and spec: automatic switching, on by default | The spec, with the risk stated for the owner. |
| Claude `rate_limit_event` | Accounts research: verified in `sdk.d.ts` 0.3.284 | Maintainer research: unverified, type definition not retrieved | Verified; the type exists in the SDK. Its presence in plain `claude -p` stream output is still to be observed. |
| Grok plans | Accounts research: SuperGrok / SuperGrok Heavy at $30 / $300, or Plus / Premium / Super | Vendor research: Plus $8, Premium $30, Super $100, Ultra $200, older names still in the FAQ | Neither is used in the product; plan labels are data. |
| boat sizing headroom | Container research (2 Dec): RAM at least 1.25x the need | boat research (6 Dec, installed build): `RAM x 0.9 >= need` | The newer build, which the spec matches. |
| boat idle default | Container research: `idleMinutes` default 10 | boat research: TTL 30 minutes on this Mac; boat's own default 1 hour | Sloperator sets its own: stop after 600 idle seconds. |
| boat pre-installed harnesses | Container research: eight, including Antigravity CLI | boat research: ten named, no Antigravity, no `gemini`, no `grok` | Both agree `grok` and `gemini` are absent, which is what matters. |
| Where subscription tokens rest | Earlier spec: "its tokens stay in the macOS Keychain" | Research: true for Claude, and for Codex with `keyring` set; Grok and Gemini keep 0600 files in the account's home | Reconciled: `spec/app/accounts/index.md` now says "in the provider's own store". |
| Claude credential for boxes | boat and maintainer research suggest `claude setup-token` held in the Keychain and injected | Decision: Sloperator never stores or relays the credential | The decision; open problem 2. |

## 15. Sources

Research notes this report is built from: accounts, boat, desktop,
maintainer and slop.cash reports of 2026-12-06, and the VibeCloud reports of
2026-12-02 on Claude and elizaOS/pool, the other vendors, and containers and
cache.

Code read: `accsw` (29da304); lizhelang/codexbar (29bbeaf); openai/codex
`codex-rs` (57a86aa); xai-org/grok-build (2bdd1d6);
google-gemini/gemini-cli (8ba1fdb); `@anthropic-ai/claude-agent-sdk` 0.3.284
`sdk.d.ts`; yazinsai/auto-maintainer v0.5.2; elizaOS/pool (5c5321f);
vibestack at `436283bc` (v0.3.8) and the installed vibestack-remote build
`e49f6631e6945f4c`; SlopDotCash/slopdotcash `develop@8d6a0f3`.

Vendor pages:

- Anthropic: https://code.claude.com/docs/en/authentication , https://code.claude.com/docs/en/legal-and-compliance , https://code.claude.com/docs/en/statusline , https://code.claude.com/docs/en/errors , https://code.claude.com/docs/en/headless , https://code.claude.com/docs/en/agent-sdk/overview , https://claude.com/pricing , https://www.anthropic.com/legal/consumer-terms , https://www.anthropic.com/legal/commercial-terms , https://www.anthropic.com/legal/aup , https://support.claude.com/en/articles/15036540 , https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans
- OpenAI: https://learn.chatgpt.com/docs/auth , https://learn.chatgpt.com/docs/auth/ci-cd-auth.md , https://learn.chatgpt.com/docs/pricing.md , https://learn.chatgpt.com/docs/app-server.md , https://learn.chatgpt.com/docs/non-interactive-mode.md , https://learn.chatgpt.com/docs/sign-in-with-chatgpt.md , https://openai.com/policies/row-terms-of-use/
- Google: https://antigravity.google/terms , https://antigravity.google/docs/plans , https://antigravity.google/docs/cli/headless/ , https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
- xAI / SpaceXSI: https://docs.grok.com/build/overview.md , https://docs.grok.com/build/cli/headless-scripting.md , https://docs.grok.com/build/enterprise.md , https://grok.com/pricing , https://spacexsi.com/legal/x-subscription-terms-of-service
- boat: https://docs.boat.dev/llms-full.txt , https://docs.boat.dev/pricing , https://docs.boat.dev/machines , https://docs.boat.dev/machines/tools , https://docs.boat.dev/long-running-tasks/auto-stop , https://docs.boat.dev/oauth-apps , https://docs.boat.dev/api-keys , https://docs.boat.dev/free-trial , https://boat.dev/terms
- Tauri: https://v2.tauri.app/learn/sidecar-nodejs/
- Electron (for the comparison): https://releases.electronjs.org/releases.json , https://www.electronjs.org/docs/latest/api/safe-storage
- Enforcement reporting: https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access , https://venturebeat.com/orchestration/google-clamps-down-on-antigravity-malicious-usage-cutting-off-openclaw-users , https://www.theregister.com/2026/02/23/google_antigravity_compute_burden/

## 16. Implementation review, 11 December 2026

### First pass at 056c985

**Scope and evidence.** I compared the stories and embedded Quint definitions in
`spec/app` and `spec/tui` with the effect handlers, two user interfaces, host
adapters, simulation, prototype entry points and tests. Paths below refer to
`apps/app/src` unless qualified. A code path describes a reproducible risk,
not an assertion that somebody lost data in production. The version and asset
observations came from the GitHub release API and Actions. I did not run a
bot against a live project, spend a subscription or upload a personal trace.

The most important gap is between a valid **local transition** and its
**external premise**. A proof that an approved head can merge is useful only
if that head, the review status and the policy supplied to the transition
still match GitHub. The same distinction applies to an upload grant, an
agent's test evidence and the provider that owns a model name.

#### Highest priority

| ID | Reproduction and evidence | Consequence and acceptance check |
|---|---|---|
| M1 | Interrupt `Merging`, then add a blocking review or rerun CI on the same SHA. `maintainer.vibe` around 1505–1560 and 1639–1664 can reuse evidence from a prior pass. A persisted approval also survives loss of the directory's SHA. | Check the actual head and project policy, CI and reviews immediately before a merge. Reconcile a merge that already landed. Require review if the approved head cannot be established. Exercise both recovery and a change during a running pass against the merge predicates in `maintainer/pr.md`. |
| M2 | During issue or branch repair, close the issue or make a fresh head read fail. The pre-publication paths near 1800 and 2159 permit work based on an old or unknown target. Branch-only matches in adopted PRs and unsigned-by-author issue markers compound the risk. `repo.vibe` near 1114 treats an unreadable diff as no guarded files and can miss the old name of a moved file. | Defer stale or unreadable targets, attribute markers and recovered PRs to the correct actor and repository, and retain both sides of guarded renames. Cover explicit retry after a prior handoff. |
| T1 | Keep 51 finished local traces, then start the app or let the periodic history pass run. `loop.vibe` around 238–260 removes files for withheld, refused, stored and maintainer runs. | This contradicts the first paragraph of `traces/index.md`. Retain files and their index until explicit discard. Check the oldest file after recovery, including a withheld one. |
| T2 | Turn off sharing, then choose Share on a withheld trace or let an outstanding upload fail. `ui/words.ts` near 638 and `traces.vibe` near 374–427 permit requeueing without reconciling the global option. A grant can also expire between requests at 244–284. | Enforce consent in both shells and the engine. Check permission before each new write, settle an accepted response truthfully, withhold failed flights after opt-out and suppress redundant approval alerts. |
| C1 | Inventory one's own proof item, switch GitHub identity or advance the PR, then submit. `contributor.vibe` near 290, 610 and 634 checks ownership only at discovery, drops the tested SHA and truncates the patched body. | Check identity and tested revision at submission, decline stale proof and never declare success with omitted evidence. Require a real test result for reviews. `sim/funded.ts` currently accepts an explicit non-run as proof. |

#### Reliability, cost and parity

| ID | Observation | Repair and verification target |
|---|---|---|
| M3 | `repo.vibe` caps repository pages at 50 and several work lists at 10. Later reviews can be absent from a merge decision. A failed issue list also becomes an empty list in `maintainer.vibe` near 2324. | Read complete collections with bounded concurrency and protection against a repeated page. A failed read must not launch one lookup per tracked issue. Test beyond the previous cutoffs. |
| M4 | `loop.vibe` discards open skipped issues over 50. The next poll rediscovers them and can pay for the same triage again. CI also fetches branch status in the poller and twice in a round. | Evict closed history only, retain open dispositions, share overlapping reads and keep the independent check before publication. Count work across passes. |
| C2 | A listing without an integration branch overwrites a resolved default on refresh. Malformed listings can look like a real empty set. `contributor.vibe` around 391–415 also forgets individual children before the prefix delete and persists unchanged projects. | Keep the resolved branch across the next poll, preserve prior inventory on invalid responses, distinguish a valid empty listing and avoid redundant writes. |
| C3 | An explicit Contributor model can follow the selected account to a different provider in both shells, even though the project model defines provider defaults. | Reset the override when the effective provider changes, retain it within a provider and check the model actually sent to the command. |
| A1 | `agent.vibe` near 511 looks for important events in only the last 128 lines. An early usage event in longer stdout is appended again after a later one. `accounts.vibe` merges absent windows into complete snapshots as well as partial updates. | Keep stream order when recovering truncated stdout. An old full window must not block work when a complete reading no longer advertises it. Partial readings must preserve other windows. |
| A2 | `accounts.vibe` around 658, 796, 900 and 1012 allows removal during renewed sign-in and can leave stale identity, plan and expiry in the directory. | Bind any completion to the current account, guard removal during sign-in and check the visible metadata against a confirmed refresh. |
| B1 | `boat.vibe` around 218 and 420 ignores unsuccessful logout or checkout cleanup. A new job can inherit an old tree. The XLarge rejection journey also explicitly expects a smaller machine than the PRD describes. | Stop before copying into an uncleared tree, report failed logout, distinguish preferred sizing from a plan refusal and preserve the tested fallback with an explicit warning. |
| U1 | `main.tsx` starts the engine and opens localStorage even on the marketing page. The demo persists a directory across reloads while simulation credentials start over. Studio's four prototype entries use memory. `test/bombadil.ts` reads browser storage and can inspect an empty marketing page. | Keep desktop persistence, isolate the demo in memory, keep the landing page idle and observe the actual demo store during exploration. Check reload, back navigation, each prototype and storage access. |
| U2 | Both shells dismiss a diagnostic by log length. At 400 entries another error never increases that count. An ordinary line can also bring back a dismissed error. The TUI's asynchronous follow chooser updates any later chooser of the same title. | Dismiss by event identity. Bind a lookup to its original question. Test new errors at capacity and a cancelled lookup. |
| U3 | On a headless Linux machine `apps/tui/src/host.node.ts` pins the sign-in URL then fails the opener, so GitHub and Slop polling end before the user can visit the link. `keeper.ts` also counts ignored migration deletions as successes. | Show the manual URL and keep polling. Reject invalid links. Report actual remaining entries, retain recoverable secrets and test file-to-keyring transitions. |
| D1 | The PRD still says three attempts, one task and unconditional restrictions where the models define ten attempts, configurable parallelism, guarded policies and own-branch exceptions. The package README describes a greeter. The root README omits terminal installation. | Document the model's limits and exceptions, actual prototype entry points, keyring behavior and both independently installed shells. |
| D2 | [Release 0.1.8](https://github.com/SlopDotCash/sloperator/releases/tag/v0.1.8) has Linux and terminal assets. Its [macOS signing step failed](https://github.com/SlopDotCash/sloperator/actions/runs/48833226539). The stable DMG URL resolves to [0.1.0](https://github.com/SlopDotCash/sloperator/releases/tag/v0.1.0), whose release notes say ad hoc and unnotarized. | Keep the stable link, label its independent version channel and make the release notes reachable. No release or Apple signing is part of this review. |

The four prototype HTML entry points all mount the real window through
`prototype.tsx`. Three call `atWork` and the first-run page does not. They
share presentation code, but they cannot verify OS keyrings, tray lifecycle,
provider billing, GitHub permission changes or Apple distribution. The
terminal shares the engine and has its own navigation machine, vault,
process host and lock. Its interactive journeys need independent coverage.

### What the first implementation uncovered

The model proofs still passed at the baseline. Most failures were at a
boundary where an external read, a saved directory and an action can
describe different instants. In addition to the cases above, recovery now
repairs GitHub membership against a readable directory, interrupted pairing
returns to idle, and a failed move to the vault preserves the source.
Refreshing a local sign-in with a different identity invalidates its cached
usage. Provider changes through account addition or removal use the same
model selection behavior as an explicit switch.

A production build exposed a separate compatibility defect. Vite succeeded
but emitted a broken dynamic import when the workspace forced Rolldown
1.4.0 into Vite 8.3.5. Loading the built Worker in Chromium reproduced a
syntax error. Pinning only Vite's copy to a compatible 1.2.19 lets the
landing page skip the engine and the demo start on demand. The Worker
journey now checks the import boundary, sign-in, reload and return link.
Bombadil runs against a built demo with a test-only reader because a cold
development server could still be compiling when exploration began.

The first focused runs covered 22 Maintainer cases, eight account cases,
16 Contributor, trace and container cases and four Worker cases. These
sets overlap. The simulated services allow interrupting a merge, replacing
a head or revoking consent at deterministic points. They give no evidence
that a particular live account has the permissions to perform these
operations. A remote request already accepted cannot be recalled.

### Second review of 92421f4

For the second pass a different reviewer followed each engine area from
its model predicate to the last external write. The key question was what
could change between reads even when the first check succeeded. The file
locations below refer to the first implementation commit. The four built
prototype pages also loaded in Chromium without script exceptions. The
first-run page stayed empty while the other entries populated accounts,
three followed repositories and a funded queue asynchronously.

| Area | Failure at the first implementation checkpoint | Required behavior and regression |
|---|---|---|
| Merge identity | A PR can be retargeted without a push. The directory lacks the reviewed base and `maintainer.vibe` around 1528 and 1680 only compares the base to the latest listing. | Bind approval to the target and source head, including crash recovery. Retarget a pending approval to a branch with a guarded diff and require fresh review. |
| Review and fix | A running agent can outlive a change to mode, guarded policy, draft status or project hold. See `maintainer.vibe` around 1067–1227 and 1365–1383. A manual close also treats an unavailable read as open and a merged PR as closed. | Recheck authority at the write boundary. Drop a stale verdict or patch. Confirm a desktop close as in the terminal and reconcile the live outcome. |
| CI | In `repo.vibe` around 378 an active workflow can mask an independent failure. With waiting disabled that can allow a merge. A run requiring approval also looks like ordinary pending work. In `maintainer.vibe` around 551–603 an unreadable proposal or absent checks can erase a failing branch's repair budget. | Exercise concurrent independent checks and genuine reruns separately. Identify required manual approval without expanding automation authority. Preserve attempts through missing evidence on a proposed fix until the outcome is known. |
| Issues | Triage in `maintainer.vibe` around 2047 can post a conclusion about an edited or closed issue, or one the project stopped watching. | Change the issue or setting during the agent call and require a fresh snapshot before accepting the verdict or publishing. |
| Contribution | `contributor.vibe` around 377–418 can reuse a project's inventory for a replacement repository. A paginated proof read and an agent's assertion that a test ran leave room for obsolete or unsupported evidence around 641–719. | Exercise repository replacement, missing or negative evidence and a changed PR. Require current identity, target and body before editing a PR. Bind evidence to the work actually observed. |
| Disk and consent | `traces.vibe` around 412–441 marks discard before unlink and treats any read error as empty during recovery. The loop can also expire one grant twice. | Inject disk failures, retain recoverable content and allow retry. Keep a single expiration path. A granted or disabled queue should not ask again while an upload waits. |
| Usage and identity | `accounts.vibe` around 371 and 868 loses the distinction between a past reset and no known reset. In `github.vibe` around 398–451 a late 401 or CLI refresh can affect a replacement sign-in. `world.ts` around 410–504 protects child records more consistently than roots. | Try staggered reset times, a late rejection after replacement, removal during refresh and damaged membership records. Preserve recoverable storage and rebuild from readable records. |
| Interface | `ask.tsx` can move to index −1 while the list is loading. A late `TracesArea.tsx` read can replace another prompt. Expanding all retained traces mounts an unbounded set of rows. | Move during loading and then select the first result. Tie a read to the same prompt through cancellation. Keep older rows accessible on demand. |

GitHub can still change after a final GET. A merge can pin a commit and
a review can name a commit. A description update cannot make intervening
human edits impossible. Keep the final read as close to the write as
possible and refuse to act on an incomplete response. The controlled
journeys exercise known orderings, not every network interleaving.

### Implementation follow-up and verification

The first-pass implementation is in `92421f4`. The independent review is in
`8189b06`. The follow-up also covers three cases uncovered while exercising
the changes.

* A read-only boxed reviewer was given local editing and checkout-upload
  permissions. Its tool list now permits reading and remote commands.
  Box acquisition and logout exclude each other. A failed checkout delays
  the affected project and leaves other funded work available.
* A failing test followed by a pass in the same container could describe an
  unchanged checkout. The transcript must show a successful copy into that
  box and directory between the tests. A local proof requires an unchanged
  checkout. The transcript establishes what commands ran. Deciding whether
  those tests sufficiently cover the change remains a review task.
* Turning sharing off and immediately on could resume an interrupted upload.
  Pending withdrawal now survives that sequence. A completed upload remains
  stored. A second link cannot redirect a trace. An unreadable file stays
  available for recovery. Accounts with damaged directory entries likewise
  keep their homes on disk, which can leave abandoned folders after a crash.

The action-required workflow case is a deliberate boundary. The user
reviews and approves a run on GitHub. Disabling routine CI waiting cannot
grant that authority. The project log supplies the PR link. Manual close
has a confirmation and checks the live outcome before changing local state.

The release commit `edddb71` explicitly kept the web demo off the download
page. The Worker checks that decision as well as direct access to `/demo`.
A cold reload can briefly leave the browser without a button. The explorer
now waits while the page mounts and requires navigation within five seconds.
The production demo does not expose the exploration reader.

The final integration run exposed one development-only mismatch. The CLI
hot-update journey waited for the simulation module to be accepted by
`main.tsx`. That boundary moved into `runtime.tsx` when the landing page
became independent. The test now fetches both modules and checks the exact
new accept path, retained field identity, focus, typed text and changed
tool availability. The focused browser run passed after the correction.
