# Sloperator window

The [app spec](../../spec/app/index.md) describes the accounts, projects,
jobs and traces managed by this package. The [terminal](../../spec/tui/index.md)
uses the same engine through its own Node host.

## Entry points

| Open | What runs | State |
|---|---|---|
| Browser at `/` | Download page and screen previews | No engine or account lookup |
| Browser at `/demo` | The real React screens with simulated providers, GitHub, boat.dev and slop.cash | In memory until reload |
| Studio at `prototype/index.html` | First-run window without the demo banner | Fresh simulation |
| Studio at `prototype/{accounts,maintainer,contributor}.html` | The same window, with `atWork` starting the example projects | Fresh simulation |
| Desktop on macOS or Linux | React, the shared engine and the Tauri host | Local state and files, with secrets in the system keyring |

The entry pages live under `apps/app/prototype/`. Build output goes to the
ignored root `prototype/` directory. Edit the shared screens and the
corresponding stories when applying Studio notes.

## From the repository root

Use Node 26 and the pinned pnpm version. Install with
`pnpm install --frozen-lockfile`. Run `pnpm exec spec tasks @repo/design-system#build`
and `pnpm gen` before working on a fresh checkout.

| Command | Coverage |
|---|---|
| `pnpm --filter @repo/app dev` | Marketing page and interactive demo |
| `pnpm desktop:dev` | Native host with real CLI and filesystem access |
| `pnpm --filter @repo/app test` | Generated tests and engine journeys in `test/app.test.vibe` |
| `pnpm check` | Models, simulation, replay, proofs, types, shell journeys, review and browser exploration |
| `pnpm lint` | JavaScript, VibeLang, TypeScript and styles |
| `pnpm exec spec tasks @repo/app#test:deploy` | Built assets, browser navigation and OAuth against local workerd |

See the [repository instructions](../../README.md) for package installation,
signing and deployment. The browser simulation cannot authorize a GitHub
account or confirm a live upload.
