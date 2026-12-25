#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUNDLE_DIR="$ROOT_DIR/desktop/target/universal-apple-darwin/release/bundle"
DIST_DIR="$ROOT_DIR/desktop/target/release-dist"

MODE="build"
UPLOAD_TAG=""

usage() {
  cat <<'EOF'
Usage: desktop/sign-and-notarize.sh [options]

Build, Developer ID sign, Apple notarize, staple, and Gatekeeper-verify
Sloperator.app and the universal DMG on macOS.

Options:
  --check           Run preflight checks (tools, signing identity, notary auth,
                    and existing bundle status) without building or submitting.
  --skip-build      Sign, notarize, staple, and verify existing bundles under
                    desktop/target/universal-apple-darwin/release/bundle/.
  --verify-only     Only run codesign, stapler validate, and spctl checks on
                    existing bundles.
  --upload <tag>    After verification passes, upload Sloperator.dmg and
                    Sloperator-<version>-universal.dmg to GitHub release <tag>.
  -h, --help        Show this help message.

Environment variables (auto-detected where possible):
  APPLE_SIGNING_IDENTITY   Optional if exactly one valid "Developer ID Application"
                           identity exists in your macOS login keychain.

  Notarization (use any ONE of these three options):
    1) Keychain profile (from `xcrun notarytool store-credentials`):
       NOTARY_PROFILE=<profile-name>
    2) App Store Connect API Key (recommended):
       APPLE_API_KEY_PATH  Optional if one ~/.appstoreconnect/private_keys/AuthKey_*.p8 exists.
       APPLE_API_KEY       Optional if inferred from AuthKey_<KEY_ID>.p8 filename.
       APPLE_API_ISSUER    Required Issuer UUID from App Store Connect.
    3) Apple ID + app-specific password:
       APPLE_ID            Apple ID email.
       APPLE_PASSWORD      App-specific password (from account.apple.com).
       APPLE_TEAM_ID       Optional if inferred from signing identity "(TEAMID)".
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check)
      MODE="check"
      shift
      ;;
    --skip-build)
      MODE="skip-build"
      shift
      ;;
    --verify-only)
      MODE="verify-only"
      shift
      ;;
    --upload)
      if [ "$#" -lt 2 ] || [ -z "$2" ]; then
        echo "error: --upload requires a release tag (e.g. v0.1.0)" >&2
        exit 2
      fi
      UPLOAD_TAG="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ "$(uname -s)" != "Darwin" ]; then
  echo "error: macOS signing and notarization must run on macOS (Darwin)." >&2
  exit 1
fi

for tool in security codesign xcrun spctl ditto hdiutil; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: required macOS tool not found: $tool (install Xcode Command Line Tools)." >&2
    exit 1
  fi
done

app_version() {
  if command -v cargo >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
    cargo metadata --manifest-path "$ROOT_DIR/desktop/Cargo.toml" --no-deps --format-version 1 \
      | python3 -c 'import json, sys; print(json.load(sys.stdin)["packages"][0]["version"])'
  else
    awk -F'"' '/^version = "/ { print $2; exit }' "$ROOT_DIR/desktop/Cargo.toml"
  fi
}

VERSION="$(app_version)"
APP_PATH="$BUNDLE_DIR/macos/Sloperator.app"
DMG_PATH="$BUNDLE_DIR/dmg/Sloperator_${VERSION}_universal.dmg"

detect_signing_identity() {
  if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
    SIGNING_IDENTITY="$APPLE_SIGNING_IDENTITY"
    return 0
  fi

  local matches=()
  while IFS= read -r line; do
    [ -n "$line" ] && matches+=("$line")
  done < <(
    security find-identity -v -p codesigning 2>/dev/null \
      | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p'
  )

  if [ "${#matches[@]}" -eq 1 ]; then
    SIGNING_IDENTITY="${matches[0]}"
    return 0
  elif [ "${#matches[@]}" -gt 1 ]; then
    echo "error: multiple Developer ID Application identities found; set APPLE_SIGNING_IDENTITY explicitly:" >&2
    printf '  %s\n' "${matches[@]}" >&2
    return 1
  else
    echo "error: no valid 'Developer ID Application' identity found in login keychain." >&2
    return 1
  fi
}

extract_team_id() {
  printf '%s' "$1" | sed -n 's/.*(\([A-Z0-9]\{10\}\))$/\1/p'
}

NOTARY_MODE="none"
DETECTED_P8=""
DETECTED_KEY_ID=""
NOTARY_HINT=""

detect_notary_auth() {
  if [ -n "${NOTARY_PROFILE:-}" ]; then
    NOTARY_MODE="profile"
    return 0
  fi

  local key_path="${APPLE_API_KEY_PATH:-}"
  if [ -z "$key_path" ] && [ -d "$HOME/.appstoreconnect/private_keys" ]; then
    local p8s=()
    for candidate in "$HOME/.appstoreconnect/private_keys"/AuthKey_*.p8; do
      [ -f "$candidate" ] && p8s+=("$candidate")
    done
    if [ "${#p8s[@]}" -eq 1 ]; then
      key_path="${p8s[0]}"
    fi
  fi

  local key_id="${APPLE_API_KEY:-}"
  if [ -n "$key_path" ]; then
    DETECTED_P8="$key_path"
    if [ -z "$key_id" ]; then
      local base
      base="$(basename "$key_path")"
      key_id="$(printf '%s' "$base" | sed -n 's/^AuthKey_\([A-Za-z0-9]*\)\.p8$/\1/p')"
    fi
    DETECTED_KEY_ID="$key_id"
  fi

  if [ -n "$key_path" ] && [ -f "$key_path" ] && [ -n "$key_id" ] && [ -n "${APPLE_API_ISSUER:-}" ]; then
    NOTARY_MODE="api-key"
    API_KEY_PATH="$key_path"
    API_KEY_ID="$key_id"
    API_ISSUER="$APPLE_API_ISSUER"
    return 0
  fi

  local team_id="${APPLE_TEAM_ID:-}"
  if [ -z "$team_id" ] && [ -n "${SIGNING_IDENTITY:-}" ]; then
    team_id="$(extract_team_id "$SIGNING_IDENTITY")"
  fi

  if [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_PASSWORD:-}" ] && [ -n "$team_id" ]; then
    NOTARY_MODE="apple-id"
    NOTARY_APPLE_ID="$APPLE_ID"
    NOTARY_APPLE_PASSWORD="$APPLE_PASSWORD"
    NOTARY_TEAM_ID="$team_id"
    return 0
  fi

  if [ -n "$DETECTED_P8" ] && [ -n "$DETECTED_KEY_ID" ] && [ -z "${APPLE_API_ISSUER:-}" ]; then
    NOTARY_HINT="Found $DETECTED_P8 (Key ID: $DETECTED_KEY_ID), but APPLE_API_ISSUER is not set. Export APPLE_API_ISSUER=<uuid> from App Store Connect -> Users and Access -> Integrations -> App Store Connect API."
  else
    NOTARY_HINT="Set NOTARY_PROFILE, or (APPLE_API_KEY_PATH + APPLE_API_KEY + APPLE_API_ISSUER), or (APPLE_ID + APPLE_PASSWORD + APPLE_TEAM_ID)."
  fi
  return 1
}

notary_submit() {
  local target="$1"
  local auth_args=()
  case "$NOTARY_MODE" in
    profile)
      auth_args=(--keychain-profile "$NOTARY_PROFILE")
      ;;
    api-key)
      auth_args=(--key "$API_KEY_PATH" --key-id "$API_KEY_ID" --issuer "$API_ISSUER")
      ;;
    apple-id)
      auth_args=(--apple-id "$NOTARY_APPLE_ID" --password "$NOTARY_APPLE_PASSWORD" --team-id "$NOTARY_TEAM_ID")
      ;;
    *)
      echo "error: internal: notary auth mode not configured" >&2
      exit 1
      ;;
  esac
  local out status sub_id
  out="$(xcrun notarytool submit "$target" "${auth_args[@]}" --output-format json --wait)"
  printf '%s\n' "$out"
  if command -v python3 >/dev/null 2>&1; then
    status="$(printf '%s' "$out" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("status", ""))')"
    sub_id="$(printf '%s' "$out" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("id", ""))')"
  elif command -v jq >/dev/null 2>&1; then
    status="$(printf '%s' "$out" | jq -r '.status // empty')"
    sub_id="$(printf '%s' "$out" | jq -r '.id // empty')"
  else
    status="$(printf '%s' "$out" | sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    sub_id="$(printf '%s' "$out" | sed -n 's/.*"id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  fi
  if [ "$status" != "Accepted" ]; then
    echo "error: Apple notarization for $(basename "$target") did not succeed (status: ${status:-unknown}, id: ${sub_id:-none})" >&2
    if [ -n "$sub_id" ]; then
      xcrun notarytool log "$sub_id" "${auth_args[@]}" >&2 || true
    fi
    return 1
  fi
}

verify_bundles() {
  local app="$1"
  local dmg="$2"
  local ok=0

  if [ ! -d "$app" ]; then
    echo "error: app bundle not found at $app" >&2
    return 1
  fi
  if [ ! -f "$dmg" ]; then
    echo "error: DMG not found at $dmg" >&2
    return 1
  fi

  echo "==> Verifying codesign on Sloperator.app"
  codesign --verify --deep --strict --verbose=2 "$app" || ok=1
  local app_info
  app_info="$(codesign -dvv "$app" 2>&1)"
  printf '%s\n' "$app_info" | grep -q 'Authority=Developer ID Application:' || { echo "error: Sloperator.app is not signed with Developer ID Application" >&2; ok=1; }
  printf '%s\n' "$app_info" | grep -q 'flags=0x10000(runtime)' || { echo "error: Sloperator.app is missing Hardened Runtime" >&2; ok=1; }
  printf '%s\n' "$app_info" | grep -q 'Timestamp=' || { echo "error: Sloperator.app is missing a secure timestamp" >&2; ok=1; }

  echo "==> Verifying codesign on $(basename "$dmg")"
  codesign --verify --strict --verbose=2 "$dmg" || ok=1
  local dmg_info
  dmg_info="$(codesign -dvv "$dmg" 2>&1)"
  printf '%s\n' "$dmg_info" | grep -q 'Authority=Developer ID Application:' || { echo "error: DMG is not signed with Developer ID Application" >&2; ok=1; }
  printf '%s\n' "$dmg_info" | grep -q 'Timestamp=' || { echo "error: DMG is missing a secure timestamp" >&2; ok=1; }

  echo "==> Verifying stapled tickets"
  xcrun stapler validate "$app" || ok=1
  xcrun stapler validate "$dmg" || ok=1

  echo "==> Verifying Gatekeeper (spctl)"
  spctl --assess --type execute --verbose=2 "$app" || ok=1
  spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg" || ok=1

  return "$ok"
}

if [ "$MODE" = "verify-only" ]; then
  verify_bundles "$APP_PATH" "$DMG_PATH"
  echo "OK: Sloperator.app and $(basename "$DMG_PATH") pass Developer ID, stapler, and Gatekeeper checks."
  exit 0
fi

SIGNING_IDENTITY=""
signing_ok=0
if detect_signing_identity; then
  signing_ok=1
fi

notary_ok=0
if detect_notary_auth; then
  notary_ok=1
fi

if [ "$MODE" = "check" ]; then
  echo "Sloperator version: $VERSION"
  echo "notarytool: $(xcrun notarytool --version 2>&1)"
  if [ "$signing_ok" -eq 1 ]; then
    echo "Signing identity: OK ($SIGNING_IDENTITY)"
  else
    echo "Signing identity: MISSING"
  fi

  if [ "$notary_ok" -eq 1 ]; then
    case "$NOTARY_MODE" in
      profile)  echo "Notarization auth: OK (keychain profile: $NOTARY_PROFILE)" ;;
      api-key)  echo "Notarization auth: OK (ASC API key: $API_KEY_ID, file: $API_KEY_PATH)" ;;
      apple-id) echo "Notarization auth: OK (Apple ID: $NOTARY_APPLE_ID, team: $NOTARY_TEAM_ID)" ;;
    esac
  else
    echo "Notarization auth: MISSING"
    echo "  -> $NOTARY_HINT"
  fi

  if [ -d "$APP_PATH" ] && [ -f "$DMG_PATH" ]; then
    echo "Existing bundle check:"
    if verify_bundles "$APP_PATH" "$DMG_PATH" >/dev/null 2>&1; then
      echo "  Sloperator.app + $(basename "$DMG_PATH"): SIGNED, NOTARIZED, STAPLED"
    else
      echo "  Sloperator.app + $(basename "$DMG_PATH"): NOT YET NOTARIZED/VERIFIED (run --verify-only for details)"
    fi
  else
    echo "Existing bundle check: not built yet"
  fi

  if [ "$signing_ok" -eq 1 ] && [ "$notary_ok" -eq 1 ]; then
    exit 0
  fi
  exit 1
fi

if [ "$signing_ok" -ne 1 ]; then
  exit 1
fi
if [ "$notary_ok" -ne 1 ]; then
  echo "error: notarization credentials not configured." >&2
  echo "  $NOTARY_HINT" >&2
  exit 1
fi

if [ "$MODE" = "build" ]; then
  echo "==> Building universal Sloperator.app and DMG with identity: $SIGNING_IDENTITY"
  (
    cd "$ROOT_DIR"
    export APPLE_SIGNING_IDENTITY="$SIGNING_IDENTITY"
    if [ "$NOTARY_MODE" = "api-key" ]; then
      export APPLE_API_KEY="$API_KEY_ID"
      export APPLE_API_ISSUER="$API_ISSUER"
      export APPLE_API_KEY_PATH="$API_KEY_PATH"
    elif [ "$NOTARY_MODE" = "apple-id" ]; then
      export APPLE_ID="$NOTARY_APPLE_ID"
      export APPLE_PASSWORD="$NOTARY_APPLE_PASSWORD"
      export APPLE_TEAM_ID="$NOTARY_TEAM_ID"
    fi
    pnpm desktop:build
  )
fi

if [ ! -d "$APP_PATH" ]; then
  echo "error: expected app bundle at $APP_PATH" >&2
  exit 1
fi

app_info="$(codesign -dvv "$APP_PATH" 2>&1 || true)"
if ! printf '%s\n' "$app_info" | grep -q 'Authority=Developer ID Application:' \
  || ! printf '%s\n' "$app_info" | grep -q 'flags=0x10000(runtime)' \
  || ! printf '%s\n' "$app_info" | grep -q 'Timestamp='; then
  echo "==> Signing Sloperator.app with Hardened Runtime and secure timestamp"
  codesign --force --deep --options runtime --timestamp --sign "$SIGNING_IDENTITY" "$APP_PATH"
fi

app_was_stapled=0
if xcrun stapler validate "$APP_PATH" >/dev/null 2>&1; then
  app_was_stapled=1
else
  echo "==> Submitting Sloperator.app for Apple notarization"
  app_zip="$(mktemp "${TMPDIR:-/tmp}/Sloperator-app.XXXXXX.zip")"
  trap 'rm -f "$app_zip"' EXIT
  ditto -c -k --keepParent "$APP_PATH" "$app_zip"
  notary_submit "$app_zip"
  rm -f "$app_zip"
  trap - EXIT
  echo "==> Stapling notarization ticket to Sloperator.app"
  xcrun stapler staple "$APP_PATH"
  xcrun stapler validate "$APP_PATH"
fi

if [ ! -f "$DMG_PATH" ] || [ "$app_was_stapled" -eq 0 ]; then
  echo "==> Creating DMG from notarized and stapled Sloperator.app"
  dmg_stage="$(mktemp -d "${TMPDIR:-/tmp}/Sloperator-dmg.XXXXXX")"
  trap 'rm -rf "$dmg_stage"' EXIT
  ditto "$APP_PATH" "$dmg_stage/Sloperator.app"
  ln -s /Applications "$dmg_stage/Applications"
  mkdir -p "$(dirname "$DMG_PATH")"
  rm -f "$DMG_PATH"
  hdiutil create -volname "Sloperator" -srcfolder "$dmg_stage" -ov -format UDZO "$DMG_PATH"
  rm -rf "$dmg_stage"
  trap - EXIT
fi

dmg_info="$(codesign -dvv "$DMG_PATH" 2>&1 || true)"
if ! printf '%s\n' "$dmg_info" | grep -q 'Authority=Developer ID Application:' \
  || ! printf '%s\n' "$dmg_info" | grep -q 'Timestamp='; then
  echo "==> Signing $(basename "$DMG_PATH")"
  codesign --force --timestamp --sign "$SIGNING_IDENTITY" "$DMG_PATH"
fi

if ! xcrun stapler validate "$DMG_PATH" >/dev/null 2>&1; then
  echo "==> Submitting $(basename "$DMG_PATH") for Apple notarization"
  notary_submit "$DMG_PATH"
  echo "==> Stapling notarization ticket to $(basename "$DMG_PATH")"
  xcrun stapler staple "$DMG_PATH"
fi

verify_bundles "$APP_PATH" "$DMG_PATH"

mkdir -p "$DIST_DIR"
cp "$DMG_PATH" "$DIST_DIR/Sloperator.dmg"
cp "$DMG_PATH" "$DIST_DIR/Sloperator-${VERSION}-universal.dmg"
cmp -s "$DIST_DIR/Sloperator.dmg" "$DIST_DIR/Sloperator-${VERSION}-universal.dmg"
(cd "$DIST_DIR" && shasum -a 256 Sloperator.dmg "Sloperator-${VERSION}-universal.dmg" > SHA256SUMS-macos.txt)

echo "==> Verified notarized DMGs written to:"
echo "  $DIST_DIR/Sloperator.dmg"
echo "  $DIST_DIR/Sloperator-${VERSION}-universal.dmg"
echo "  $DIST_DIR/SHA256SUMS-macos.txt"

if [ -n "$UPLOAD_TAG" ]; then
  echo "==> Uploading notarized DMGs and checksums to GitHub release $UPLOAD_TAG"
  gh release upload "$UPLOAD_TAG" \
    "$DIST_DIR/Sloperator.dmg" \
    "$DIST_DIR/Sloperator-${VERSION}-universal.dmg" \
    "$DIST_DIR/SHA256SUMS-macos.txt" \
    --clobber
fi
