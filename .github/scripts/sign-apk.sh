#!/usr/bin/env bash
# Signs an APK, or a Google Play bundle (.aab), with the app's release key and
# checks the result.
#
#   ANDROID_SIGNING=... sign-apk.sh input.apk output.apk
#   ANDROID_SIGNING=... sign-apk.sh input.aab output.aab
#
# ANDROID_SIGNING is base64 of this JSON (values from `eas credentials`):
#   {"keystore":"<base64 of the .jks>","keystorePassword":"","keyAlias":"","keyPassword":""}
set -euo pipefail
umask 077

in=$1
out=$2

# Certificate of the ikramulislam EAS key, the one that signed 2.3.6. Android
# installs an update only when it carries the same certificate as the installed
# app, so a build signed with any other key must never ship.
expected=${EXPECTED_CERT:-045e6b76baf8d3be6b8d9e57b3e6572a75a64e938c6cdb9bc3cf393ea2f439fb}

fail() { echo "::error title=$1::$2"; exit 1; }

[ -n "${ANDROID_SIGNING:-}" ] || fail "Signing key missing" \
  "Add the repository secret ANDROID_SIGNING, then choose Re-run failed jobs. The compiled app is kept, so only signing runs again."

tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

printf %s "$ANDROID_SIGNING" | base64 -d > "$work/signing.json" 2>/dev/null \
  || fail "Signing key unreadable" "ANDROID_SIGNING is not valid base64. Copy it again."
field() {
  node -e 'const s = JSON.parse(require("fs").readFileSync(0, "utf8"))[process.argv[1]];
    if (typeof s !== "string" || !s) process.exit(1); process.stdout.write(s)' "$1" \
    < "$work/signing.json" 2>/dev/null || fail "Signing key unreadable" "ANDROID_SIGNING has no $1. Copy it again."
}
KS_PASS=$(field keystorePassword) || { echo "$KS_PASS"; exit 1; }
KEY_PASS=$(field keyPassword) || { echo "$KEY_PASS"; exit 1; }
alias=$(field keyAlias) || { echo "$alias"; exit 1; }
keystore=$(field keystore) || { echo "$keystore"; exit 1; }
# The log only hides the secret as a whole, so hide the passwords in it too.
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$KS_PASS"
  echo "::add-mask::$KEY_PASS"
fi
export KS_PASS KEY_PASS
printf %s "$keystore" | base64 -d > "$work/release.jks"

if [[ $out == *.aab ]]; then
  # A bundle is signed like a Java archive. Take off the debug signature first.
  cp "$in" "$work/bundle.aab"
  zip -q -d "$work/bundle.aab" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/*.DSA' 'META-INF/*.EC' META-INF/MANIFEST.MF || [ $? = 12 ]
  jarsigner -keystore "$work/release.jks" -storepass:env KS_PASS -keypass:env KEY_PASS \
    -sigalg SHA256withRSA -digestalg SHA-256 "$work/bundle.aab" "$alias" > "$work/log" \
    || fail "Signing failed" "jarsigner could not use the key. Check the passwords and alias."
  jarsigner -verify "$work/bundle.aab" > "$work/log" && grep -q '^jar verified' "$work/log" \
    || fail "Signing failed" "The signed bundle does not verify."
  cert=$(keytool -printcert -jarfile "$work/bundle.aab" | sed -nE 's/^[[:space:]]*SHA256: ([0-9A-F:]+).*/\1/p' \
    | tr -d : | tr A-F a-f | sort -u)
  [ "$cert" = "$expected" ] \
    || fail "Wrong signing key" "The bundle was signed by $cert, but the app's key is $expected."
  mv "$work/bundle.aab" "$out"
  echo "Signed with the app's key ($expected)"
  exit 0
fi

"${tools}zipalign" -c 4 "$in" || fail "APK not aligned" "zipalign rejected $in"
rm -f "$out"
"${APKSIGNER:-${tools}apksigner}" sign --ks "$work/release.jks" --ks-key-alias "$alias" \
  --ks-pass env:KS_PASS --key-pass env:KEY_PASS --v4-signing-enabled false --out "$out" "$in" \
  || fail "Signing failed" "apksigner could not use the key. Check the passwords and alias."

certs=$("${APKSIGNER:-${tools}apksigner}" verify --print-certs "$out" | grep -i 'certificate SHA-256 digest' \
  | grep -oE '[0-9a-f]{64}' | sort -u)
if [ "$certs" != "$expected" ]; then
  rm -f "$out"
  fail "Wrong signing key" "The APK was signed by $certs, but the app's key is $expected."
fi
echo "Signed with the app's key ($expected)"
"${tools}aapt2" dump badging "$out" | head -1
