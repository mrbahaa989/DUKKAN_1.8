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

locked_version() {
  awk -v package="$1" '
    $0 == "  " package ":" { in_package=1; next }
    in_package && /^    version: / { gsub(/"/, "", $2); print $2; exit }
    in_package && /^  [^ ]/ { in_package=0 }
  ' pubspec.lock
}

DRIFT_VERSION="$(locked_version drift)"
SQLITE3_VERSION="$(locked_version sqlite3)"
if [ -z "$DRIFT_VERSION" ] || [ -z "$SQLITE3_VERSION" ]; then
  echo "Could not resolve Drift and sqlite3 versions from pubspec.lock." >&2
  exit 1
fi

DRIFT_TAG="drift-$DRIFT_VERSION"
SQLITE3_TAG="sqlite3-$SQLITE3_VERSION"
DRIFT_ASSETS="$(gh release view "$DRIFT_TAG" --repo simolus3/drift --json assets --jq '.assets[].name')"
SQLITE3_ASSETS="$(gh release view "$SQLITE3_TAG" --repo simolus3/sqlite3.dart --json assets --jq '.assets[].name')"
if ! printf '%s\n' "$DRIFT_ASSETS" | grep -qx 'drift_worker.js'; then
  echo "The Drift release $DRIFT_TAG does not expose drift_worker.js." >&2
  exit 1
fi
if ! printf '%s\n' "$SQLITE3_ASSETS" | grep -qx 'sqlite3.wasm'; then
  echo "The sqlite3.dart release $SQLITE3_TAG does not expose sqlite3.wasm." >&2
  exit 1
fi

mkdir -p web
gh release download "$DRIFT_TAG" --repo simolus3/drift --pattern drift_worker.js --dir web
gh release download "$SQLITE3_TAG" --repo simolus3/sqlite3.dart --pattern sqlite3.wasm --dir web
[ -s web/sqlite3.wasm ] && [ -s web/drift_worker.js ] || {
  echo "The matching Drift web assets were not downloaded." >&2
  exit 1
}
echo "Prepared Drift $DRIFT_VERSION and sqlite3 $SQLITE3_VERSION web assets."
