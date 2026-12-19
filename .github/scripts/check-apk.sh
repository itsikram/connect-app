#!/usr/bin/env bash
# Fails when an APK asks for something Google Play Protect blocks in apps
# installed from a website. Libraries can add these without anyone noticing,
# so this looks at the finished APK, not at our AndroidManifest.xml.
# https://developers.google.com/android/play-protect/warning-dev-guidance
#
#   check-apk.sh app.apk
set -euo pipefail

apk=$1
aapt2=${AAPT2:-$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)aapt2}

manifest=$("$aapt2" dump xmltree --file AndroidManifest.xml "$apk")
[ -n "$manifest" ] || { echo "::error title=APK check::could not read the manifest of $apk"; exit 1; }

bad=
for name in READ_SMS RECEIVE_SMS BIND_NOTIFICATION_LISTENER_SERVICE BIND_ACCESSIBILITY_SERVICE QUERY_ALL_PACKAGES; do
  if grep -qF "\"android.permission.$name\"" <<< "$manifest"; then bad="$bad $name"; fi
done
if [ -n "$bad" ]; then
  echo "::error title=Play Protect would block this APK::It declares$bad. Remove it in AndroidManifest.xml with tools:node=\"remove\"."
  exit 1
fi
echo "No permission that Play Protect blocks."
