# Dukkan Flutter client

Arabic RTL Flutter client for Android and Web. It contains a login flow, local Drift database, offline POS, branch inventory, purchasing, sale/purchase returns, party payments, reports, party statements, device/employee/branch/product management, ETA setup and an outbox review screen.

## Generate and build

```sh
flutter pub get
# Generate lib/data/local_db.g.dart (generated file is intentionally git-ignored)
dart run build_runner build --delete-conflicting-outputs
# Download the official Drift worker and SQLite WASM assets matching the resolved package versions.
# Requires GitHub CLI (`gh`) and GH_TOKEN when rate limits apply.
sh tool/prepare_drift_web_assets.sh
flutter analyze
flutter test
flutter build apk --debug
flutter build web --release
```

Web uses Drift's WASM-backed SQLite. `lib/data/local_db.dart` supplies the Drift schema, local transaction methods, outbox sequencing, and `DriftWebOptions`. It is included in the QA-retested archive. Generated `lib/data/local_db.g.dart`, `pubspec.lock`, and Android Gradle project files are generated locally and are not committed in this source package. Run `../../scripts/prepare-mobile-android.sh` from this directory's parent project root to generate the Android platform, resolve dependencies, generate Drift code, run analyzer/tests, and build a debug APK and web release. `tool/prepare_drift_web_assets.sh` reads the resolved Drift version from `pubspec.lock` and fetches the matching `sqlite3.wasm` and worker files from the official Drift release. The deployed web server must serve `.wasm` with `Content-Type: application/wasm`. Test persistent storage in every supported browser/device; browser privacy modes and multi-tab behavior can affect storage guarantees.

## Runtime setup

- Enter the API base URL, tenant UUID, username and password at login.
- Enroll each device to a branch before synchronizing. The device token is saved through secure storage.
- Synchronization is branch scoped. Outbox operations keep their local sequence; after a rejected operation the next page is not pushed until that operation is reviewed.
- Offline sales, purchases, returns and party payments are kept locally and must sync while the employee's signed 72-hour offline grant is still valid. The server re-checks current user status and permissions at reconnect.

## Known limits

The Flutter source and CI build steps are supplied, but this archive does not contain a prebuilt Android/Web binary or generated Drift file. Those outputs are produced by the setup script or GitHub Actions. A real device acceptance test is still required for two-device reconnect, browser storage, printers, barcode scanners and weighing scales.
