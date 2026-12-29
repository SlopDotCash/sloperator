# Sloperator

Sloperator runs on macOS and Linux in a desktop window or an interactive terminal.

Before submitting a pull request, read the [contribution rules](AGENTS.md#contributing-to-sloperator).

- **Accounts**: manages three sections in one pane — **GitHub** accounts (imported from `gh` or signed in via the optional `app.slop.cash` OAuth callback; each followed repository keeps its account while new follows and contributor work use the active one), **LLM providers** (Claude, ChatGPT/Codex, Antigravity and Grok Build subscriptions with each provider's usage windows and reset times, one-click local account detection, and configurable per-project cycling across the current account, same provider, or all providers), and **boat.dev** (connection, machine sizes, and active boxes with idle stop and estimated compute cost) — each with one Sign In button, or an Install button while its CLI is missing.
- **Maintainer**: follows repositories and reviews, fixes, merges, or closes pull requests against `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, and custom instructions/close criteria (tracked distinctly as **In Progress**, **Merged**, and **Closed**), watches open issues to triage and implement AI-resolvable bugs as pull requests, and continuously polls and repairs failing CI across all watched branches and repositories, with a clean tag-free status-dot UI and live logs.
- **Contributor** works on funded [slop.cash](https://slop.cash/go/sloperator) projects, starting with the highest reward pool. It groups related work and checks the [50 open PR limit](AGENTS.md#contributing-to-sloperator) per author and repository, including drafts. Only current maintainers and team members are exempt.

Sloperator keeps a cleaned trace of every run on this computer. With **Contributor → Store contribution traces** on (the default), Sloperator automatically uploads the cleaned trace when a run opens a single new pull request. Storage on slop.cash is private and permanent. Turning the setting off stops future uploads. Maintainer traces stay on this computer.

If slop.cash needs you to sign in, Sloperator may open your browser. If you cancel or the sign-in expires, choose **Approve on slop.cash** to retry for all waiting traces.

The rules live in `spec/` (stories, rules and Quint models, proved), `apps/app` is the React and VibeLang app built on the code generated from them, and `desktop/` is the Tauri host that gives it processes, HTTP, the system keychain, files, notifications and the menu bar (or tray). Built with [Vibestack](https://github.com/lalalune/vibestack).

## Run it

Requires Node 26 and pnpm 10; `pnpm check` also needs Dafny, Quint's evaluator and Chromium (`pnpm exec vibestack doctor --install` installs them).

```sh
pnpm install
pnpm dev
```

`pnpm dev` serves the app on http://localhost:5173 and Studio (the spec) on http://localhost:4321. The browser opens the download page. Visit [the local demo](http://localhost:5173/demo) or [the hosted demo](https://app.slop.cash/demo) to try the screens with simulated accounts, repositories and boxes. Reloading resets the demo.

Studio's **Prototypes** tab shows the same app, without the banner: a first run, and each area already at work. Those pages (`prototype/`, not committed) are built from `apps/app` by the command that builds the app, and rebuilt on every save under `pnpm dev`, so they cannot differ from it. Notes left on them in Studio go to `prototype/.notes.json`: apply each to `apps/app/src` and the spec, then remove it.

`pnpm check` verifies spec, proofs, types, tests and the explored pages; `pnpm quick` runs types, tests and lint only.

## The terminal app

The terminal runs on Node.js 22 or later. Download `sloperator` and
`SHA256SUMS-terminal.txt` from the same [release](https://github.com/SlopDotCash/sloperator/releases).
Compare `shasum -a 256 sloperator` with its line in the checksum file. Use
`chmod +x sloperator` and `./sloperator --demo` to explore. Run
`./sloperator` for real work. From a source checkout with Node 26, run
`pnpm exec spec tasks @repo/tui#build` and `pnpm tui --demo`.

Press 1 through 5 for Accounts, Maintainer, Contributor, Traces and
Diagnostics. Press `?` for help and `q` to quit. In a project, Tab and
Shift-Tab change tabs and Escape goes back. The loops run while the terminal
is open. In a headless session, open the displayed sign-in URL yourself.

The terminal uses its own data folder. Set `SLOPERATOR_HOME` to change it.
Defaults are `~/Library/Application Support/Sloperator Terminal` on macOS and
`$XDG_DATA_HOME/sloperator` or `~/.local/share/sloperator` on Linux. Only one
process can work a folder. Diagnostics identifies the sign-in store. Without
a working keyring on first use the app falls back to a private file and
migrates sign-ins once the keyring answers.

Follow a repository and sign in to GitHub and a subscription in the
interactive terminal first. Quit it before starting `sloperator --headless`
with the same data folder. Try `sloperator --headless --demo` without any
accounts. The service prints plain event summaries. To handle a request for
a person, stop the service, use the interactive terminal and restart the
service.

For a systemd user service, put the executable in `%h/.local/bin` and save
this as `sloperator.service` in your user unit directory:

```ini
[Unit]
Description=Sloperator

[Service]
ExecStart=%h/.local/bin/sloperator --headless
Restart=on-failure
RestartPreventExitStatus=1

[Install]
WantedBy=default.target
```

Run `systemctl --user daemon-reload` and `systemctl --user enable --now sloperator`.
Use `systemctl --user stop sloperator` to stop it and release the folder.

## The desktop app

The macOS link follows the most recent release with a DMG, which can be older
than the Linux and terminal builds. Read its [release notes](https://github.com/SlopDotCash/sloperator/releases/latest)
for version and signing status.

The Mac build requires macOS 14.0 or later (Apple silicon or Intel). Building locally needs Rust (stable) and Xcode's command-line tools. The real host runs the allowlisted CLIs it finds on your login-shell PATH (`claude`, `codex`, `grok`, `agy`, `gh`, `git`, `boat`); Accounts checks each provider's CLI automatically and offers an Install button when one is missing.

```sh
pnpm desktop:dev     # the app against the dev server
pnpm desktop:build   # desktop/target/universal-apple-darwin/release/bundle/{macos,dmg}
pnpm desktop:release # build, Developer ID sign, notarize, staple and verify on macOS
```

Data lives in `~/Library/Application Support/Sloperator`, secrets in the Keychain under `cash.slop.sloperator`.

### Linux

Runs on x86-64 Linux with WebKitGTK 4.1 (Ubuntu 22.04+, Debian 12+, Fedora 39+, Arch). Each release ships `Sloperator-<version>-x86_64.pkg.tar.zst` with its `PKGBUILD`, `Sloperator-<version>-amd64.deb`, `Sloperator-<version>-x86_64.rpm` and `Sloperator-<version>-x86_64.AppImage`. Secrets go to the Secret Service (GNOME Keyring, KWallet or any `org.freedesktop.secrets` provider must be running) under `cash.slop.sloperator`; data lives in `$XDG_DATA_HOME/Sloperator` (`~/.local/share/Sloperator`). The tray icon needs a StatusNotifier/AppIndicator host (GNOME needs the AppIndicator extension). Closing the window hides it to the tray when a StatusNotifier host is registered and quits otherwise (an XEmbed-only tray, such as i3bar or XFCE without SNI, counts as none), and **Sloperator → Quit Sloperator** (Ctrl+Q) always quits. PTY sign-ins use util-linux `script`, and links open with `xdg-open`.

Download it from [app.slop.cash](https://app.slop.cash) or the [newest release](https://github.com/SlopDotCash/sloperator/releases). On Omarchy or Arch:

```sh
sudo pacman -U ./Sloperator-x86_64.pkg.tar.zst
```

On Debian or Ubuntu:

```sh
sudo apt install ./Sloperator-amd64.deb
```

Building locally needs Rust (stable) and the WebKitGTK toolchain:

```sh
sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev patchelf  # Debian/Ubuntu
pnpm desktop:build:linux  # desktop/target/release/bundle/{appimage,deb,rpm}
```

## Release

Set `version` in `desktop/Cargo.toml` (and the other files the workflow checks), commit on a branch, push the tag `v<version>`, and merge the branch once the release is out, because app.slop.cash links its Arch and Debian packages. `.github/workflows/release.yml` builds the Linux AppImage, .deb and .rpm on Ubuntu (no Apple secrets needed), repackages the .deb for Arch with `desktop/arch/PKGBUILD`, installs and opens both packages in Debian 12 and Arch containers, and builds the universal DMG on macOS; for the DMG it signs both `Sloperator.app` and the DMG with Developer ID + Hardened Runtime, notarizes and staples both with Apple, verifies them with `codesign`, `xcrun stapler validate`, and `spctl --assess`, and attaches everything to a draft release that a `prepare` job creates for the tag. A final `publish` job publishes it once either platform succeeded and marks it Latest only when the DMG is attached and the tag is the highest version, so `releases/latest/download/Sloperator.dmg` always resolves. The macOS job of a tagged release fails fast if signing or notarization secrets are missing (an unsigned test build is only allowed via `workflow_dispatch` with `allow_unsigned=true`).

Required GitHub repository secrets for CI releases:

- **Signing (required):** `APPLE_CERTIFICATE` (base64 `.p12` export of your `Developer ID Application` certificate), `APPLE_CERTIFICATE_PASSWORD`, and `APPLE_SIGNING_IDENTITY` (e.g. `Developer ID Application: Your Name (TEAMID)`).
- **Notarization (choose one):**
  - **App Store Connect API Key (recommended):** `APPLE_API_KEY` (Key ID), `APPLE_API_ISSUER` (Issuer UUID), and `APPLE_API_KEY_P8` (raw PEM or base64-encoded `.p8` private key).
  - **Apple ID:** `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), and `APPLE_TEAM_ID`.

For a signed and notarized build directly on your Mac (auto-detecting the local `Developer ID Application` identity and `~/.appstoreconnect/private_keys/AuthKey_*.p8` when present):

```sh
desktop/sign-and-notarize.sh --check          # verify local cert & notary credentials
APPLE_API_ISSUER=<uuid> pnpm desktop:release  # or NOTARY_PROFILE=<name> / APPLE_ID+APPLE_PASSWORD
```

## Deploy app.slop.cash

`.github/workflows/deploy.yml` builds the web app and deploys it to Cloudflare (`alchemy.run.ts`) at app.slop.cash on every push to `main`, when `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. By hand: `pnpm exec turbo run build --filter=@repo/app`, then `pnpm run deploy` (`pnpm deploy:plan` previews it).

On macOS and Linux, open **Accounts** and install Git and GitHub CLI if prompted. Run `gh auth login --hostname github.com --web` in a terminal if needed. In **GitHub → Sign In**, choose **Use <login> from gh**. Sloperator commits and contributes as that user without a repository bot. Each followed repository keeps its selected account. Slop Identity approval for private traces is separate.

The desktop app uses the existing Slop Identity service for its Slop session. To enable browser sign-in for GitHub repository access, register a SlopDotCash-owned OAuth app with home page `https://app.slop.cash` and callback `https://app.slop.cash/api/github/callback`. Save the client ID as the Actions variable `SLOP_GITHUB_OAUTH_CLIENT_ID` and the client secret as the Actions secret `SLOP_GITHUB_OAUTH_CLIENT_SECRET`, then run `deploy` on `main`. Alchemy installs the values as Worker secret bindings. **Accounts → GitHub → Sign In → Use … from gh** also imports an existing local GitHub sign-in.
