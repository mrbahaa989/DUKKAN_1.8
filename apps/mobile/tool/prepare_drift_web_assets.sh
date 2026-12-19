#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")/.."
if [ ! -f pubspec.lock ]; then
  echo "pubspec.lock is missing; run flutter pub get first." >&2
  exit 1
fi
if ! command -v gh >/dev/null 2>&1; then
  echo "GitHub CLI (gh) is required to fetch the official Drift release assets." >&2
  exit 1
fi

DRIFT_VERSION="$(awk '
  /^  drift:$/ { in_drift=1; next }
  in_drift && /^    version: / { gsub(/"/, "", $2); print $2; exit }
  in_drift && /^  [^ ]/ { in_drift=0 }
' pubspec.lock)"
if [ -z "$DRIFT_VERSION" ]; then
  echo "Could not resolve the Drift version from pubspec.lock." >&2
  exit 1
fi

TAG="drift-$DRIFT_VERSION"
ASSETS="$(gh release view "$TAG" --repo simolus3/drift --json assets --jq '.assets[].name')"
WORKER_ASSET="$(printf '%s\n' "$ASSETS" | grep -E '^drift_worker(\.dart)?\.js$' | head -n 1 || true)"
if [ -z "$WORKER_ASSET" ] || ! printf '%s\n' "$ASSETS" | grep -qx 'sqlite3.wasm'; then
  echo "The matching Drift release $TAG does not expose the expected web assets." >&2
  exit 1
fi

mkdir -p web
gh release download "$TAG" --repo simolus3/drift \
  --pattern sqlite3.wasm --pattern "$WORKER_ASSET" --dir web
if [ "$WORKER_ASSET" != 'drift_worker.js' ]; then
  cp "web/$WORKER_ASSET" web/drift_worker.js
fi
[ -s web/sqlite3.wasm ] && [ -s web/drift_worker.js ] || {
  echo "The matching Drift web assets were not downloaded." >&2
  exit 1
}
echo "Prepared Drift web assets for drift $DRIFT_VERSION."
