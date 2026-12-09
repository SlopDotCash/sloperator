# Sloperator

A desktop app and a terminal app for macOS and Linux that keeps a maintainer's repositories reviewed and merged, and
contributes to funded slop.cash projects, on the coding subscriptions the
person already pays for. What it must do, area by area; why each area exists
is in the [PRD](./product/prd.md), and what was learned before building it in
the [research](./product/research.md).

Who it works as:

- [Accounts](./app/accounts/): each coding subscription, its usage, and the switch when one runs out
- [GitHub](./app/github/): the GitHub accounts it acts as

Where the work runs:

- [boat.dev](./app/boat/): containers sized to the job, so the Mac stays free

What it does:

- [Maintainer](./app/maintainer/): review, fix, finish, merge or close pull requests, triage and fix bug issues, and keep branch CI green on followed repositories
- [Contributor](./app/contributor/): contribute to funded slop.cash projects, best paid first
- [Traces](./app/traces/): what a run recorded, and whether slop.cash keeps it

Where it is shown:

- [Terminal](./tui/): every area of the app in one keyboard-driven terminal screen, on macOS and Linux
