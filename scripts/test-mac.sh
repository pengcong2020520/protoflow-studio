#!/usr/bin/env bash
set -euo pipefail

dmg='.local/installers/ProtoFlow-Studio.dmg'
mount=$(mktemp -d "${RUNNER_TEMP:?}/volume.XXXXXX")
app="$RUNNER_TEMP/ProtoFlow Studio.app"
test ! -e "$app"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$dmg"
trap 'hdiutil detach "$mount"' EXIT
ditto "$mount/ProtoFlow Studio.app" "$app"
hdiutil detach "$mount"
trap - EXIT

exe="$app/Contents/MacOS/ProtoFlow Studio"
lipo "$exe" -verify_arch arm64 x86_64
for arch in arm64 x64; do
  binary="$app/Contents/Resources/runtime/renderers/$arch/chrome-headless-shell"
  test -x "$binary"
  lipo "$binary" -verify_arch "${arch/x64/x86_64}"
done
if [[ -n "${PF_RELEASE_TAG:-}" ]]; then
  for file in "$app" "$dmg"; do
    codesign --verify --deep --strict --verbose=2 "$file"
    info=$(codesign --display --verbose=4 "$file" 2>&1)
    grep -Fqx "TeamIdentifier=${MAC_TEAM_ID:?}" <<< "$info"
    grep -Fq 'Authority=Developer ID Application:' <<< "$info"
    xcrun stapler validate "$file"
  done
  spctl --assess --type execute --verbose=2 "$app"
fi

node scripts/desktop-isolation.mjs "$exe"
node --import tsx scripts/desktop-contracts.mjs "$exe"
digest=$(shasum -a 256 "$dmg" | awk '{ print $1 }')
echo "digest=$digest" >> "${GITHUB_OUTPUT:?}"
