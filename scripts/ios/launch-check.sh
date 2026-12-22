#!/usr/bin/env bash
# Starts the Simulator build of Connect and watches it for a minute:
#
#   bash scripts/ios/launch-check.sh [path/to/Connect.app]
#
# It fails when the app closes by itself (a crash at start), and it prints how
# much processor time and memory the app uses while nothing is happening: an
# app that stays busy when idle is an app that feels slow. Screenshots and the
# app's log lines are left in build/ios/launch-check for the run's artifact.
#
# Run it after `bash scripts/ios/cloud-mac.sh simulator`.
# macOS ships bash 3.2, so this script avoids newer bash features.

set -euo pipefail

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP_ROOT"

BUNDLE_ID="com.connect.app"
APP="${1:-$APP_ROOT/build/ios/DerivedData-simulator/Build/Products/Release-iphonesimulator/Connect.app}"
OUT="$APP_ROOT/build/ios/launch-check"
WATCH_SECONDS="${WATCH_SECONDS:-60}"
# Average processor use over the last 20 seconds above this is reported.
BUSY_PERCENT="${BUSY_PERCENT:-40}"

say()  { printf '\n==> %s\n' "$*"; }
die()  { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[[ -d "$APP" ]] || die "$APP is missing: build it first (bash scripts/ios/cloud-mac.sh simulator)"
mkdir -p "$OUT"
rm -f "$OUT"/*.png "$OUT"/*.txt

say "Picking an iPhone simulator"
udid="$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
  const num = k => (k.match(/iOS-(\d+)-(\d+)/) || [0, 0, 0]).slice(1).map(Number);
  const ios = Object.keys(d).filter(k => /iOS/.test(k)).sort((a, b) => {
    const x = num(a), y = num(b);
    return y[0] - x[0] || y[1] - x[1];
  });
  for (const k of ios) {
    const p = d[k].find(x => /^iPhone/.test(x.name));
    if (p) { process.stderr.write(p.name + " on " + k.split(".").pop() + "\n"); process.stdout.write(p.udid); break; }
  }')"
[[ -n "$udid" ]] || die "no iPhone simulator found: xcodebuild -downloadPlatform iOS"

xcrun simctl boot "$udid" 2>/dev/null || true
xcrun simctl bootstatus "$udid" -b >/dev/null
echo "    simulator is up"

say "Installing and starting Connect"
xcrun simctl install "$udid" "$APP"
launch="$(xcrun simctl launch "$udid" "$BUNDLE_ID")"
echo "    $launch"
# The clock starts once the app is running: on a busy Mac the launch command
# alone can take minutes, and the watch would then be over after one reading.
started_at="$(date +%s)"
pid="${launch##*: }"
case "$pid" in ''|*[!0-9]*) die "could not read the app's process number from: $launch" ;; esac

crash_report() {
  say "The app closed by itself"
  local report
  report="$(ls -t "$HOME"/Library/Logs/DiagnosticReports/Connect-*.ips 2>/dev/null | head -1 || true)"
  if [[ -n "$report" ]]; then
    cp "$report" "$OUT/crash.ips.txt"
    echo "--- start of $report"
    head -c 6000 "$report" || true
    echo
  else
    echo "    no crash report was written yet"
  fi
  save_log
}

save_log() {
  # The app's own lines (JavaScript errors land here too).
  xcrun simctl spawn "$udid" log show --last 3m --style compact \
    --predicate 'process == "Connect"' > "$OUT/app-log.txt" 2>/dev/null || true
  echo "--- errors in the app's log"
  grep -iE 'fatal|exception|unhandled|RCTFatal|error:' "$OUT/app-log.txt" | head -40 || echo "    none"
}

say "Watching it for $WATCH_SECONDS seconds"
samples="$OUT/usage.txt"
: > "$samples"
second=0
round=0
while (( second < WATCH_SECONDS )); do
  sleep 4
  second=$(( $(date +%s) - started_at ))
  usage="$(ps -o %cpu=,rss= -p "$pid" 2>/dev/null | awk '{printf "%s %d", $1, $2 / 1024}' || true)"
  if [[ -z "$usage" ]] || ! kill -0 "$pid" 2>/dev/null; then
    xcrun simctl io "$udid" screenshot "$OUT/closed-at-${second}s.png" >/dev/null 2>&1 || true
    crash_report
    die "Connect stopped running $second seconds after it started"
  fi
  echo "$second $usage" >> "$samples"
  printf '    %3ss  processor %5s%%  memory %s MB\n' "$second" ${usage}
  # A screenshot at the first look, then every third one.
  if (( round % 3 == 0 )); then
    xcrun simctl io "$udid" screenshot "$OUT/at-${second}s.png" >/dev/null 2>&1 || true
  fi
  round=$(( round + 1 ))
done
xcrun simctl io "$udid" screenshot "$OUT/final.png" >/dev/null 2>&1 || true

save_log

# Idle use: the average over the last 20 seconds of the watch.
idle="$(awk -v from=$(( WATCH_SECONDS - 20 )) '$1 >= from { sum += $2; n++ } END { if (n) printf "%.0f", sum / n; else print 0 }' "$samples")"
memory="$(tail -1 "$samples" | awk '{print $3}')"
say "Result"
echo "    Connect was still running after $WATCH_SECONDS seconds."
echo "    Idle processor use (last 20 s): ${idle}%   memory: ${memory} MB"
{
  echo "idle_cpu_percent=$idle"
  echo "memory_mb=$memory"
} > "$OUT/result.txt"
if (( idle > BUSY_PERCENT )); then
  echo "::warning::Connect uses ${idle}% of a processor core while idle on its first screen (limit ${BUSY_PERCENT}%)"
fi

xcrun simctl terminate "$udid" "$BUNDLE_ID" >/dev/null 2>&1 || true
