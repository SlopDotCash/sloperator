# Sloperator

A macOS menu-bar app that keeps AI coding work going on its own:

- **Accounts**: several Claude, ChatGPT, Grok and Gemini subscriptions, each with its 5-hour and weekly usage and reset times; switch by hand, or let it switch when one runs out and carry on the work.
- **GitHub**: several GitHub accounts, signed in with a device code or taken from `gh`.
- **Containers**: work runs in [boat.dev](https://boat.dev) boxes sized to the job, stopped when idle, with their cost.
- **Maintainer**: follows repositories and reviews, fixes, finishes and merges their pull requests and repairs failing CI, with a per-project agent, model, prompt, switches, live status and log.
- **Contributor**: works on funded [slop.cash](https://slop.cash) projects, highest pool first.
- **Traces**: every agent run is kept cleaned on this Mac and, unless turned off, stored in slop.cash.

The rules live in `spec/` (stories, rules and Quint models, proved), `apps/app` is the React and VibeLang app built on the code generated from them, and `desktop/` is the Tauri host that gives it processes, HTTP, the Keychain, files, notifications and the menu bar. Built with [Vibestack](https://github.com/lalalune/vibestack).

## Run it

Requires Node 26 and pnpm 10; `pnpm check` also needs Dafny, Quint's evaluator and Chromium (`pnpm exec vibestack doctor --install` installs them).

```sh
pnpm install
pnpm dev
```

`pnpm dev` serves the app on http://localhost:5173 and Studio (the spec) on http://localhost:4321. In a browser the app runs against a simulated world: made-up accounts, repositories and boxes, a banner says so, and nothing signs in or leaves the browser. That build is also the demonstration at app.slop.cash.

`pnpm check` verifies spec, proofs, types, tests and the explored pages; `pnpm quick` runs types, tests and lint only.

## The Mac app

Needs Rust (stable) and Xcode's command-line tools. The real host runs the vendor CLIs it finds on your login-shell PATH (`claude`, `codex`, `grok`, `gemini`, `gh`, `git`, `boat`); Settings lists which are installed and how to install the rest.

```sh
pnpm desktop:dev     # the app against the dev server
pnpm desktop:build   # desktop/target/universal-apple-darwin/release/bundle/{macos,dmg}
```

Data lives in `~/Library/Application Support/Sloperator`, secrets in the Keychain under `cash.slop.sloperator`.

## Release

Set `version` in `desktop/Cargo.toml`, commit, and push the tag `v<version>`. `.github/workflows/release.yml` builds the universal DMG, signs and notarizes it, and attaches it to the GitHub release. A tag build fails unless the repository has the `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID` secrets; a manual run without them gives an unsigned DMG as a workflow artifact only.

## Deploy the demonstration

`.github/workflows/deploy.yml` builds the web app and deploys it to Cloudflare (`alchemy.run.ts`) at app.slop.cash on every push to `main`, when `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. By hand: `pnpm exec turbo run build --filter=@repo/app`, then `pnpm run deploy` (`pnpm deploy:plan` previews it).
