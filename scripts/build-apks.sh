#!/usr/bin/env bash
# Builds the three release APKs (Technician, Admin/Technician, Admin) with the
# real logins from profiles.local.json, signed with the release key.
#
#   npm run build:apks            -> dist/apk/*.apk
#
# The release key lives outside the project (back it up!):
#   ~/titan-eye-release-key/titan-eye-release.jks + signing.properties
set -euo pipefail
cd "$(dirname "$0")/.."

KEY_DIR="${TITAN_KEY_DIR:-$HOME/titan-eye-release-key}"
[ -f profiles.local.json ] || { echo "profiles.local.json missing: run npm run profile:set first" >&2; exit 1; }
[ -f "$KEY_DIR/signing.properties" ] || { echo "Release key not found in $KEY_DIR" >&2; exit 1; }
set -a; . "$KEY_DIR/signing.properties"; set +a
unset APP_DEMO
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# The release key's fingerprint, sent with Google Places/Routes requests.
EXPO_PUBLIC_GOOGLE_ANDROID_CERT_SHA1=$(keytool -list -v -keystore "$TITAN_STORE_FILE" -storepass "$TITAN_STORE_PASSWORD" 2>/dev/null | awk '/SHA1:/ {print $2; exit}')
export EXPO_PUBLIC_GOOGLE_ANDROID_CERT_SHA1

VERSION=$(node -p "require('./app.json').expo.version")
mkdir -p dist/apk
for profile in ${PROFILES:-technician admin_tech admin}; do
  case "$profile" in
    technician) name="Technician" ;;
    admin_tech) name="Admin-Technician" ;;
    admin) name="Admin" ;;
    *) echo "unknown profile $profile" >&2; exit 1 ;;
  esac
  echo "=== $name ==="
  APP_PROFILE=$profile npx expo prebuild --clean --platform android --no-install >/dev/null
  (cd android && APP_PROFILE=$profile ./gradlew assembleRelease --quiet --no-daemon --max-workers=2 -Dorg.gradle.parallel=false -PreactNativeArchitectures=armeabi-v7a,arm64-v8a)
  cp android/app/build/outputs/apk/release/app-release.apk "dist/apk/TitanEye-$name-v$VERSION.apk"
  echo "dist/apk/TitanEye-$name-v$VERSION.apk"
done
