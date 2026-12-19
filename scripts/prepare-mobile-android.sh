#!/usr/bin/env sh
set -eu
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT/apps/mobile"
command -v flutter >/dev/null 2>&1 || { echo 'Flutter SDK is required. Install Flutter stable and Android SDK first.' >&2; exit 1; }
if [ ! -d android ]; then
  flutter create --platforms=android --org com.dukkan --project-name dukkan_mobile .
fi
flutter pub get
dart run build_runner build --delete-conflicting-outputs
flutter analyze
flutter test
flutter build apk --debug
flutter build web --release
printf '\nBuild complete:\n  APK: %s\n  Web: %s\n' "$ROOT/apps/mobile/build/app/outputs/flutter-apk/app-debug.apk" "$ROOT/apps/mobile/build/web"
