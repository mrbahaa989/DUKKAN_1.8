#!/bin/sh
set -eu

: "${ANDROID_KEYSTORE_BASE64:?ANDROID_KEYSTORE_BASE64 is required}"
: "${ANDROID_KEYSTORE_PASSWORD:?ANDROID_KEYSTORE_PASSWORD is required}"
: "${ANDROID_KEY_ALIAS:?ANDROID_KEY_ALIAS is required}"
: "${ANDROID_KEY_PASSWORD:?ANDROID_KEY_PASSWORD is required}"

cd "$(dirname "$0")/.."
mkdir -p android/app
printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > android/dukkan-release.jks
chmod 600 android/dukkan-release.jks
cat > android/key.properties <<EOF
storePassword=$ANDROID_KEYSTORE_PASSWORD
keyPassword=$ANDROID_KEY_PASSWORD
keyAlias=$ANDROID_KEY_ALIAS
storeFile=../dukkan-release.jks
EOF
chmod 600 android/key.properties

python3 - <<'PY'
from pathlib import Path

path = Path("android/app/build.gradle.kts")
text = path.read_text()
if 'signingConfigs' not in text:
    if 'android {' not in text:
        raise SystemExit('Unsupported Android Gradle Kotlin DSL layout')
    text = text.replace(
        'android {',
        '''android {
    val keystoreProperties = java.util.Properties()
    val keystorePropertiesFile = rootProject.file("key.properties")
    if (keystorePropertiesFile.exists()) {
        keystoreProperties.load(keystorePropertiesFile.inputStream())
    }''',
        1,
    )
    text = text.replace(
        '    buildTypes {',
        '''    signingConfigs {
        create("release") {
            keyAlias = keystoreProperties["keyAlias"] as String
            keyPassword = keystoreProperties["keyPassword"] as String
            storeFile = file(keystoreProperties["storeFile"] as String)
            storePassword = keystoreProperties["storePassword"] as String
        }
    }
    buildTypes {''',
        1,
    )
    text = text.replace(
        '            signingConfig = signingConfigs.getByName("debug")',
        '            signingConfig = signingConfigs.getByName("release")',
        1,
    )
path.write_text(text)
PY
