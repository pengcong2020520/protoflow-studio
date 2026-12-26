#!/usr/bin/env bash
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && -n "${PF_RELEASE_TAG:-}" ]]
[[ ${APPLE_API_KEY_ID:-} =~ ^[A-Z0-9]{10}$ ]]
umask 077
export APPLE_API_KEY="$RUNNER_TEMP/AuthKey_${APPLE_API_KEY_ID:?}.p8"
trap 'rm -f "$APPLE_API_KEY"' EXIT
printf '%s' "${NOTARY_KEY_BASE64:?}" | base64 -D > "$APPLE_API_KEY"
unset NOTARY_KEY_BASE64

# electron-builder signs and notarizes the app before it creates and signs
# the DMG. Notarize and staple the outer disk image separately.
node node_modules/electron-builder/cli.js --config scripts/packaging.mjs --publish never --mac dmg --universal
unset CSC_LINK CSC_KEY_PASSWORD
dmg='.local/installers/ProtoFlow-Studio.dmg'
xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" \
  --issuer "${APPLE_API_ISSUER:?}" --wait --output-format json > "$RUNNER_TEMP/notary.json"
jq -e '.status == "Accepted"' "$RUNNER_TEMP/notary.json" >/dev/null
xcrun stapler staple "$dmg"
