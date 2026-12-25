#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
version="$(cargo metadata --manifest-path desktop/Cargo.toml --locked --no-deps --format-version 1 | jq -r '.packages[0].version')"
if [ "${GITHUB_REF_TYPE:-}" = tag ] && [ "${GITHUB_REF_NAME:-}" != "v$version" ]; then
  echo "::error::tag $GITHUB_REF_NAME does not match desktop/Cargo.toml version $version"
  exit 1
fi
node -e '
  const fs = require("node:fs");
  const expected = process.argv[1];
  const checks = [
    ["apps/app/package.json", JSON.parse(fs.readFileSync("apps/app/package.json", "utf8")).version],
    ["packages/cli/package.json", JSON.parse(fs.readFileSync("packages/cli/package.json", "utf8")).version],
    ["packages/design-system/package.json", JSON.parse(fs.readFileSync("packages/design-system/package.json", "utf8")).version],
    ["packages/ui/package.json", JSON.parse(fs.readFileSync("packages/ui/package.json", "utf8")).version],
    ["apps/tui/package.json", JSON.parse(fs.readFileSync("apps/tui/package.json", "utf8")).version],
    ["desktop/arch/PKGBUILD", /^pkgver=([^\s#]+)/m.exec(fs.readFileSync("desktop/arch/PKGBUILD", "utf8"))?.[1]],
    ["apps/app/src/ui/downloads.ts", /export const appVersion = "([^"]+)"/.exec(fs.readFileSync("apps/app/src/ui/downloads.ts", "utf8"))?.[1]],
    ["apps/app/src/traces.vibe", /const clientVersion = "([^"]+)"/.exec(fs.readFileSync("apps/app/src/traces.vibe", "utf8"))?.[1]],
    ["apps/app/src/accounts.vibe", /clientInfo:\s*\{[^}]*version:\s*"([^"]+)"/.exec(fs.readFileSync("apps/app/src/accounts.vibe", "utf8"))?.[1]],
  ];
  const bad = checks.filter(([, actual]) => actual !== expected);
  if (bad.length > 0) {
    for (const [file, actual] of bad) {
      console.error(`::error::version mismatch in ${file}: expected ${expected}, found ${actual ?? "missing"}`);
    }
    process.exit(1);
  }
' "$version"
echo "version=$version" >> "${GITHUB_OUTPUT:-/dev/stdout}"
