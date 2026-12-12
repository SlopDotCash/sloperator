#!/bin/sh
set -eu
export LC_ALL=C
case "${HOME:-}" in /*) ;; *) echo "Set HOME before installing gh" >&2; exit 1 ;; esac
release=https://github.com/cli/cli/releases
if command -v curl >/dev/null 2>&1; then
  fetch() { curl -qfsSL --proto '=https' --retry 2 "$1"; }
  tag=$(curl -qfsSI --proto '=https' --retry 2 -o /dev/null -w '%{redirect_url}' "$release/latest")
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget --https-only -qO- "$1"; }
  tag=$(wget --max-redirect=0 -S --spider "$release/latest" 2>&1 | sed -n 's/^ *[Ll]ocation: *//p' | tr -d '\r' | head -n 1)
else
  echo "Install curl or wget to download gh" >&2
  exit 1
fi
version=${tag#"$release/tag/v"}
case "$version" in ''|*[!0-9.]*) echo "Could not read the latest gh version" >&2; exit 1 ;; esac
case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64|arm64) arch=arm64 ;;
  armv7l|armv6l) arch=armv6 ;;
  *) echo "No gh build for $(uname -m)" >&2; exit 1 ;;
esac
case "$(uname -s)" in
  Darwin) folder="gh_${version}_macOS_${arch}"; archive="$folder.zip" ;;
  Linux) folder="gh_${version}_linux_${arch}"; archive="$folder.tar.gz" ;;
  *) echo "Unsupported operating system for gh" >&2; exit 1 ;;
esac
bin="$HOME/.local/bin"
mkdir -p "$bin"
work=$(mktemp -d "$bin/.sloperator-gh.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
echo "Downloading GitHub CLI $version"
url="$release/download/v$version"
fetch "$url/gh_${version}_checksums.txt" > "$work/checksums"
fetch "$url/$archive" > "$work/$archive"
expected=$(awk -v name="$archive" '$2 == name { print $1 }' "$work/checksums")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum < "$work/$archive")
else
  actual=$(shasum -a 256 < "$work/$archive")
fi
if [ "${#expected}" -ne 64 ] || [ "${actual%% *}" != "$expected" ]; then
  echo "GitHub CLI download did not match the release checksum" >&2
  exit 1
fi
tar -xOf "$work/$archive" "$folder/bin/gh" > "$work/gh"
chmod 755 "$work/gh"
"$work/gh" --version
mv -f "$work/gh" "$bin/gh"
