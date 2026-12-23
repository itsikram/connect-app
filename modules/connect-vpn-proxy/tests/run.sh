#!/usr/bin/env bash
# Builds and runs the VPN Browser check on a Mac (macOS 14 or newer with
# Xcode's command line tools and python3):
#
#   bash modules/connect-vpn-proxy/tests/run.sh
#
# It compiles the iPhone code in ../ios (all but the Expo module file, which
# only builds inside the app) together with main.swift, starts the stand-in
# public proxies (proxies.py) and runs the checks. VPN_REAL_SERVERS=1 also
# tries servers from the real free lists, for information only.
# macOS ships bash 3.2, so this script avoids newer bash features.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCES="$HERE/../ios"
OUT="${VPN_CHECK_OUT:-$HERE/build}"
mkdir -p "$OUT"

CORE=("$SOURCES/VpnTunnel.swift" "$SOURCES/VpnLocalProxy.swift" "$SOURCES/VpnProxyFinder.swift" "$SOURCES/VpnWebViews.swift")

echo "==> $(xcrun swiftc --version 2>&1 | head -1)"

echo "==> Checking the code against the iPhone SDK (iOS 16.4 and newer)"
# The app runs on iOS 16.4; everything newer must be behind an iOS 17 check.
xcrun --sdk iphonesimulator swiftc -typecheck -swift-version 5 \
  -target "$(uname -m)-apple-ios16.4-simulator" "${CORE[@]}"
echo "    fine"

echo "==> Building the check for this Mac"
xcrun --sdk macosx swiftc -swift-version 5 -O \
  -target "$(uname -m)-apple-macos14.0" \
  "${CORE[@]}" "$HERE/main.swift" -o "$OUT/vpn-check"

export VPN_PROXY_LOG="$OUT/proxy-log.txt"
export VPN_DOWN_FLAG="$OUT/down.flag"
rm -f "$VPN_PROXY_LOG" "$VPN_DOWN_FLAG"
if [ -z "${VPN_LAN_IP:-}" ]; then
  VPN_LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
fi
export VPN_LAN_IP

echo "==> Starting the stand-in proxies"
python3 "$HERE/proxies.py" "$VPN_PROXY_LOG" "$VPN_DOWN_FLAG" &
proxies=$!
trap 'kill "$proxies" 2>/dev/null || true' EXIT
tries=0
until [ -f "$VPN_PROXY_LOG" ] && grep -q ready "$VPN_PROXY_LOG"; do
  tries=$((tries + 1))
  if [ "$tries" -gt 50 ]; then echo "the stand-in proxies did not start" >&2; exit 1; fi
  sleep 0.2
done

echo "==> Running the checks"
status=0
"$OUT/vpn-check" || status=$?

echo
echo "==> What the stand-in proxies carried"
cat "$VPN_PROXY_LOG"
exit "$status"
