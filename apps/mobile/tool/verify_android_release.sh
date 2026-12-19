#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

: "${ANDROID_KEYSTORE_PASSWORD:?ANDROID_KEYSTORE_PASSWORD is required}"
: "${ANDROID_KEY_ALIAS:?ANDROID_KEY_ALIAS is required}"

KEYSTORE="android/dukkan-release.jks"
APK="build/app/outputs/flutter-apk/app-release.apk"
AAB="build/app/outputs/bundle/release/app-release.aab"

test -f "$KEYSTORE" || { echo "Release keystore is missing." >&2; exit 1; }
test -f "$APK" || { echo "Release APK is missing." >&2; exit 1; }
test -f "$AAB" || { echo "Release AAB is missing." >&2; exit 1; }

keytool -list -v -keystore "$KEYSTORE" -storepass "$ANDROID_KEYSTORE_PASSWORD" -alias "$ANDROID_KEY_ALIAS" \
  | grep -E 'SHA1:|SHA256:' || { echo "Keystore alias verification failed." >&2; exit 1; }

APK_SIGNER=""
if command -v apksigner >/dev/null 2>&1; then
  APK_SIGNER="$(command -v apksigner)"
elif [ -n "${ANDROID_SDK_ROOT:-}" ]; then
  APK_SIGNER="$(find "$ANDROID_SDK_ROOT/build-tools" -type f -name apksigner 2>/dev/null | sort -V | tail -1)"
elif [ -n "${ANDROID_HOME:-}" ]; then
  APK_SIGNER="$(find "$ANDROID_HOME/build-tools" -type f -name apksigner 2>/dev/null | sort -V | tail -1)"
fi
if [ -z "$APK_SIGNER" ] || [ ! -x "$APK_SIGNER" ]; then
  echo "apksigner is unavailable; APK signature could not be verified locally." >&2
  exit 1
fi
"$APK_SIGNER" verify --verbose --print-certs "$APK"

sha256sum "$APK" "$AAB"
