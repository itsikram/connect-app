#!/usr/bin/env bash
# Builds the Connect iPhone app on a Mac: a rented cloud Mac or your own.
# Run it from the app folder (the one with app.json):
#
#   bash scripts/ios/cloud-mac.sh setup       check the Mac, install missing tools
#   bash scripts/ios/cloud-mac.sh simulator   unsigned build for the iOS Simulator (no Apple account)
#   bash scripts/ios/cloud-mac.sh ipa         signed App Store .ipa, made with Xcode
#   bash scripts/ios/cloud-mac.sh upload      the same .ipa, then sent to App Store Connect (TestFlight)
#   bash scripts/ios/cloud-mac.sh eas         signed .ipa made on this Mac with the EAS credentials
#
# Options: --run (simulator: start it in the Simulator), --submit (eas: send to
# App Store Connect), --build-number N, --skip-npm (keep node_modules as it is),
# --quick (rebuild with the ios/ folder and Pods of the last build).
#
# Settings are read from scripts/ios/cloud-mac.env (copy cloud-mac.env.example;
# that file is never committed). Full guide: docs/ios-cloud-mac.md
#
# macOS ships bash 3.2, so this script avoids newer bash features.

set -euo pipefail

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP_ROOT"

OUT="$APP_ROOT/build/ios"
LOGS="$OUT/logs"
WORKSPACE="ios/Connect.xcworkspace"
SCHEME="Connect"
BUNDLE_ID="com.connect.app"

# Expo SDK 58 is made for Xcode 27. The GitHub Mac check passed with Xcode 26.6
# and 27.2; Xcode 26.3 fails compiling expo-modules-jsi ("sending 'slot' risks
# causing data races"). Xcode 26.6 needs macOS Tahoe 26.2+, Xcode 27 macOS 26.6+.
MIN_XCODE="26.6"
MIN_MACOS="26.2"
MIN_POD="1.13.0"
MIN_FREE_GB=25

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32mok\033[0m  %s\n' "$*"; }
warn() { printf '    \033[33m!!\033[0m  %s\n' "$*"; }
die()  { printf '\n\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

# version_ge A B: true when version A >= version B (numbers separated by dots)
version_ge() {
  local a b i
  IFS=. read -r -a a <<< "$1"
  IFS=. read -r -a b <<< "$2"
  for i in 0 1 2; do
    local x="${a[$i]:-0}" y="${b[$i]:-0}"
    x="${x%%[!0-9]*}"; y="${y%%[!0-9]*}"
    x="${x:-0}"; y="${y:-0}"
    if (( 10#$x > 10#$y )); then return 0; fi
    if (( 10#$x < 10#$y )); then return 1; fi
  done
  return 0
}

# ---------------------------------------------------------------- arguments

COMMAND="${1:-help}"
[[ $# -gt 0 ]] && shift
RUN_IN_SIMULATOR=0
EAS_SUBMIT=0
SKIP_NPM="${SKIP_NPM:-0}"
QUICK=0
BUILD_NUMBER_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --run) RUN_IN_SIMULATOR=1 ;;
    --submit) EAS_SUBMIT=1 ;;
    --skip-npm) SKIP_NPM=1 ;;
    --quick) QUICK=1; SKIP_NPM=1 ;;
    --build-number) shift; BUILD_NUMBER_ARG="${1:-}" ;;
    --build-number=*) BUILD_NUMBER_ARG="${1#*=}" ;;
    *) die "unknown option: $1" ;;
  esac
  shift
done

ENV_FILE="$APP_ROOT/scripts/ios/cloud-mac.env"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
fi

APPLE_TEAM_ID="${APPLE_TEAM_ID:-}"
ASC_KEY_ID="${ASC_KEY_ID:-}"
ASC_ISSUER_ID="${ASC_ISSUER_ID:-}"
ASC_KEY_PATH="${ASC_KEY_PATH:-}"
EXPORT_METHOD="${EXPORT_METHOD:-app-store-connect}"
EAS_PROFILE="${EAS_PROFILE:-production}"
BUILD_NUMBER="${BUILD_NUMBER_ARG:-${BUILD_NUMBER:-}}"

# Checked now, not after 20 minutes of npm ci and prebuild.
BUILD_NUMBER_RE='^[0-9]+(\.[0-9]+){0,2}$'
if [[ -n "$BUILD_NUMBER" && ! "$BUILD_NUMBER" =~ $BUILD_NUMBER_RE ]]; then
  die "build number must look like 42 or 2.4.22: got '$BUILD_NUMBER'"
fi

APP_VERSION="$(node -p "require('./app.json').expo.version" 2>/dev/null || echo "?")"

# ---------------------------------------------------------------- checks

check_mac() {
  [[ "$(uname -s)" == "Darwin" ]] || die "this needs macOS. On Windows, use it on the cloud Mac over SSH."
  local os
  os="$(sw_vers -productVersion)"
  version_ge "$os" "$MIN_MACOS" ||
    die "macOS $os cannot run Xcode $MIN_XCODE, the oldest Xcode that builds this app (Expo SDK 58). Use a Mac with macOS Tahoe $MIN_MACOS or newer (Xcode 27 needs 26.6): on a rented Mac, reinstall it with the newest macOS image offered. See docs/ios-cloud-mac.md, section 2."
  ok "macOS $os on $(uname -m)"
}

check_xcode() {
  local dev ver
  dev="$(xcode-select -p 2>/dev/null || true)"
  if [[ -z "$dev" || "$dev" == *CommandLineTools* ]]; then
    die "full Xcode is not selected (got '${dev:-nothing}'). Install Xcode, then: sudo xcode-select -s /Applications/Xcode.app"
  fi
  ver="$(xcodebuild -version 2>/dev/null | awk '/^Xcode/{print $2}')"
  [[ -n "$ver" ]] || die "xcodebuild does not run. Open Xcode once, or run: sudo xcodebuild -runFirstLaunch"
  version_ge "$ver" "$MIN_XCODE" ||
    die "Xcode $ver is too old: this app (Expo SDK 58) needs Xcode $MIN_XCODE or newer; Xcode 27 is best. Install it from https://developer.apple.com/download/all/ (or: brew install xcodes && xcodes install 27.2), then: sudo xcode-select -s /Applications/Xcode-27.2.app"
  if ! xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1; then
    die "Xcode still has first-launch steps to do. Run: sudo xcodebuild -runFirstLaunch (and accept the license)"
  fi
  ok "Xcode $ver ($dev)"
}

# ios_platform_ok: the Simulator runtime of this Xcode's iOS SDK is installed.
# Since Xcode 15 it is a separate download, and builds fail with
# "iOS 26.x is not installed" without it.
ios_platform_ok() {
  local sdk
  sdk="$(xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null || true)"
  [[ -n "$sdk" ]] && xcrun simctl list runtimes 2>/dev/null | grep -q "^iOS $sdk"
}

check_ios_platform() {
  if ios_platform_ok; then
    ok "iOS $(xcrun --sdk iphonesimulator --show-sdk-version) platform installed"
  else
    warn "the iOS platform for this Xcode is not installed; if the build says 'iOS ... is not installed', run: xcodebuild -downloadPlatform iOS"
  fi
}

check_node() {
  command -v node >/dev/null 2>&1 || die "Node.js is missing. Run: bash scripts/ios/cloud-mac.sh setup"
  local v major
  v="$(node -v | sed 's/^v//')"
  major="${v%%.*}"
  if { [[ "$major" == 22 ]] && version_ge "$v" 22.13.0; } ||
     { [[ "$major" == 24 ]] && version_ge "$v" 24.3.0; } ||
     (( major >= 26 )); then
    ok "Node $v"
  else
    die "Node $v does not fit package.json (needs 22.13+, 24.3+ or 26+). Run: brew install node@24"
  fi
}

check_pods() {
  command -v pod >/dev/null 2>&1 || die "CocoaPods is missing. Run: bash scripts/ios/cloud-mac.sh setup"
  local v
  v="$(pod --version 2>/dev/null | tail -1)"
  version_ge "$v" "$MIN_POD" || die "CocoaPods $v is too old (needs $MIN_POD+). Run: brew upgrade cocoapods"
  if [[ "$v" == 1.15.0 || "$v" == 1.15.1 ]]; then
    die "CocoaPods $v has a known build bug. Run: brew upgrade cocoapods"
  fi
  ok "CocoaPods $v"
}

check_disk() {
  local free
  free="$(df -g "$APP_ROOT" | awk 'NR==2{print $4}')"
  if [[ -n "$free" ]] && (( free < MIN_FREE_GB )); then
    warn "only ${free} GB free here; a first build needs about ${MIN_FREE_GB} GB (Pods, DerivedData, archive)."
  else
    ok "${free:-?} GB free"
  fi
}

check_signing_settings() {
  [[ -n "$APPLE_TEAM_ID" ]] || die "APPLE_TEAM_ID is not set. Put it in scripts/ios/cloud-mac.env (developer.apple.com -> Membership)."
  if [[ -n "$ASC_KEY_ID$ASC_ISSUER_ID$ASC_KEY_PATH" ]]; then
    [[ -n "$ASC_KEY_ID" && -n "$ASC_ISSUER_ID" && -n "$ASC_KEY_PATH" ]] ||
      die "set all three of ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH, or none of them."
    [[ -f "$ASC_KEY_PATH" ]] || die "ASC_KEY_PATH points to a missing file: $ASC_KEY_PATH"
    case "$ASC_KEY_PATH" in
      "$APP_ROOT"/*) die "keep the .p8 key outside the app folder (the repository is public): $ASC_KEY_PATH" ;;
    esac
    ok "App Store Connect API key $ASC_KEY_ID"
  else
    warn "no App Store Connect API key set: Xcode must be signed in to the Apple account (Xcode -> Settings -> Accounts)."
  fi
  ok "Apple team $APPLE_TEAM_ID"
}

# ---------------------------------------------------------------- steps

unlock_keychain() {
  # Over SSH the login keychain starts locked, and codesign then fails with
  # errSecInternalComponent. Unlock it once (asks for the Mac user's password).
  local kc="$HOME/Library/Keychains/login.keychain-db"
  [[ -n "${SSH_CONNECTION:-}" && -f "$kc" ]] || return 0
  if [[ ! -t 0 ]]; then
    warn "SSH session without a terminal: if signing fails with errSecInternalComponent, run: security unlock-keychain ~/Library/Keychains/login.keychain-db"
    return 0
  fi
  say "Unlocking the login keychain for signing (SSH sessions start locked)"
  security unlock-keychain "$kc" || die "could not unlock the login keychain"
  security set-keychain-settings -t 7200 "$kc" || true
  ok "keychain unlocked for 2 hours"
}

run_logged() {
  # run_logged NAME command...  -> full output in build/ios/logs/NAME.log.
  # Returns the command's exit status after printing its errors; callers decide.
  local name="$1"; shift
  local log="$LOGS/$name.log"
  mkdir -p "$LOGS"
  local status=0
  if command -v xcbeautify >/dev/null 2>&1 && [[ "$1" == xcodebuild ]]; then
    set +e
    "$@" 2>&1 | tee "$log" | xcbeautify --quieter
    status=${PIPESTATUS[0]}
    set -e
  else
    printf '    running %s (log: %s)\n' "$name" "${log#"$APP_ROOT"/}"
    set +e
    "$@" > "$log" 2>&1
    status=$?
    set -e
  fi
  if (( status != 0 )); then
    printf '\n--- errors from %s ---\n' "$log" >&2
    # "error: " as compilers, xcodebuild and npm print it; not build settings like ..._ERROR.
    local pattern='(^|[^A-Za-z_])(error|fatal error): |\[!\]|^npm (ERR!|error)|^ERROR:|^fatal:'
    if grep -qE "$pattern" "$log"; then
      grep -nE "$pattern" "$log" | grep -vE '^[0-9]+:[[:space:]]*export ' | tail -n 40 >&2
      grep -A10 "The following build commands failed:" "$log" >&2 || true
    else
      tail -n 60 "$log" >&2
    fi
    printf '    %s failed (exit %s). Full log: %s\n' "$name" "$status" "$log" >&2
  fi
  return "$status"
}

install_js() {
  if [[ "$SKIP_NPM" == 1 && -d node_modules ]]; then
    ok "keeping node_modules (--skip-npm)"
    return
  fi
  say "Installing JavaScript packages (npm ci)"
  run_logged npm-ci npm ci --legacy-peer-deps --no-audit --no-fund || die "npm ci failed"
}

prebuild_ios() {
  say "Generating the iOS project from app.json (expo prebuild)"
  # Prebuild rewrites the "ios"/"android" scripts in package.json; keep ours.
  local backup
  backup="$(mktemp -t connect-package.XXXXXX)"
  cp package.json "$backup"
  set +e
  EXPO_NO_GIT_STATUS=1 EXPO_NO_TELEMETRY=1 CI=1 \
    npx expo prebuild --platform ios --clean --no-install > "$LOGS/prebuild.log" 2>&1
  local status=$?
  set -e
  cp "$backup" package.json
  rm -f "$backup"
  if (( status != 0 )); then
    tail -n 40 "$LOGS/prebuild.log" >&2
    die "expo prebuild failed. Full log: $LOGS/prebuild.log"
  fi
  [[ -f ios/Connect.xcodeproj/project.pbxproj ]] || die "prebuild made no ios/Connect.xcodeproj"
  [[ -d ios/expo-sharing-extension ]] || die "prebuild made no share extension (expo-sharing plugin)"
  [[ -d ios/ConnectAssistantWidget ]] || die "prebuild made no Connect AI widgets (plugins/withAssistantWidget.js)"

  # Xcode's "Bundle React Native code" step runs in a bare shell; tell it where node is.
  printf 'export NODE_BINARY="%s"\n' "$(command -v node)" > ios/.xcode.env.local
  ok "ios/ generated (app $BUNDLE_ID + share extension $BUNDLE_ID.share + widgets $BUNDLE_ID.assistant)"
}

set_build_number() {
  if [[ -z "$BUILD_NUMBER" ]]; then
    # Always grows, so every upload to App Store Connect gets a new number.
    BUILD_NUMBER="$(date -u +%y%m%d%H%M)"
  fi
  "${PLISTBUDDY:-/usr/libexec/PlistBuddy}" -c "Set :CFBundleVersion $BUILD_NUMBER" ios/Connect/Info.plist
  local pbx=ios/Connect.xcodeproj/project.pbxproj
  sed -E "s/CURRENT_PROJECT_VERSION = [^;]*;/CURRENT_PROJECT_VERSION = $BUILD_NUMBER;/" "$pbx" > "$pbx.tmp"
  mv "$pbx.tmp" "$pbx"
  ok "version $APP_VERSION, build $BUILD_NUMBER (app, share extension and widgets)"
}

# CocoaPods runs from ios/, as `npx expo run:ios` and `npx pod-install` do.
pod_in_ios() { (cd ios && pod "$@"); }

pod_install() {
  say "Installing iOS libraries (pod install)"
  if ! run_logged pod-install pod_in_ios install; then
    warn "pod install failed; trying again with a fresh CocoaPods spec repo"
    run_logged pod-install-retry pod_in_ios install --repo-update || die "pod install failed"
  fi
  [[ -d "$WORKSPACE" ]] || die "pod install made no $WORKSPACE"
}

prepare() {
  mkdir -p "$OUT" "$LOGS"
  say "Checking this Mac"
  check_mac
  check_xcode
  check_ios_platform
  check_node
  check_pods
  check_disk
  if [[ "$QUICK" == 1 && -d "$WORKSPACE" && -d ios/Pods ]]; then
    ok "--quick: reusing ios/ and Pods from the last build (run without --quick after changing app.json or packages)"
  else
    install_js
    prebuild_ios
  fi
  set_build_number
  if [[ "$QUICK" != 1 || ! -d ios/Pods ]]; then
    pod_install
  fi
}

# ---------------------------------------------------------------- commands

cmd_setup() {
  say "Checking this Mac"
  check_mac
  check_xcode
  if ! command -v brew >/dev/null 2>&1; then
    warn "Homebrew is missing. Install it (needs your Mac password), then run setup again:"
    echo '    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    exit 1
  fi
  ok "Homebrew $(brew --version | head -1 | awk '{print $2}')"
  if ! command -v node >/dev/null 2>&1; then
    say "Installing Node.js 24"
    brew install node@24
    brew link --overwrite --force node@24 || warn "add Node to PATH: echo 'export PATH=\"$(brew --prefix)/opt/node@24/bin:\$PATH\"' >> ~/.zprofile"
  fi
  check_node
  if ! command -v pod >/dev/null 2>&1; then
    say "Installing CocoaPods"
    brew install cocoapods
  fi
  check_pods
  command -v xcbeautify >/dev/null 2>&1 || brew install xcbeautify || warn "xcbeautify not installed (only makes logs shorter)"
  if ! command -v fastlane >/dev/null 2>&1; then
    warn "fastlane is missing; only the 'eas' command needs it: brew install fastlane"
  else
    ok "fastlane $(fastlane --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)"
  fi
  if ! ios_platform_ok; then
    say "Downloading the iOS platform for this Xcode (about 8 GB, once)"
    xcodebuild -downloadPlatform iOS || warn "download failed; run it yourself: xcodebuild -downloadPlatform iOS"
  fi
  check_ios_platform
  check_disk
  if [[ -f "$ENV_FILE" ]]; then ok "settings file scripts/ios/cloud-mac.env"; else
    warn "no scripts/ios/cloud-mac.env yet: cp scripts/ios/cloud-mac.env.example scripts/ios/cloud-mac.env"
  fi
  say "This Mac is ready. Next: bash scripts/ios/cloud-mac.sh simulator"
}

cmd_simulator() {
  prepare
  say "Building for the iOS Simulator (Release, unsigned)"
  local arch derived app
  arch="$(uname -m)"
  derived="$OUT/DerivedData-simulator"
  run_logged xcodebuild-simulator xcodebuild \
    -workspace "$WORKSPACE" -scheme "$SCHEME" -configuration Release \
    -sdk iphonesimulator -destination "generic/platform=iOS Simulator" \
    -derivedDataPath "$derived" \
    ARCHS="$arch" ONLY_ACTIVE_ARCH=YES CODE_SIGNING_ALLOWED=NO \
    build
  app="$derived/Build/Products/Release-iphonesimulator/Connect.app"
  [[ -d "$app" ]] || die "build finished but $app is missing"
  [[ -f "$app/main.jsbundle" ]] || die "the app has no main.jsbundle: the JavaScript was not bundled"
  [[ -d "$app/PlugIns/expo-sharing-extension.appex" ]] || warn "the share extension is not inside the app"
  [[ -d "$app/PlugIns/ConnectAssistantWidget.appex" ]] || warn "the Connect AI widgets are not inside the app"
  ok "built $app ($(du -sh "$app" | awk '{print $1}'))"

  if [[ "$RUN_IN_SIMULATOR" == 1 ]]; then
    say "Starting it in the Simulator"
    local udid
    udid="$(xcrun simctl list devices booted -j | node -e '
      const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
      const all = Object.values(d).flat();
      process.stdout.write((all[0] && all[0].udid) || "");')"
    if [[ -z "$udid" ]]; then
      udid="$(xcrun simctl list devices available -j | node -e '
        const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
        const ios = Object.keys(d).filter(k => /iOS/.test(k)).sort().reverse();
        for (const k of ios) { const p = d[k].find(x => /^iPhone/.test(x.name)); if (p) { process.stdout.write(p.udid); break; } }')"
      [[ -n "$udid" ]] || die "no iPhone simulator found: xcodebuild -downloadPlatform iOS"
      xcrun simctl boot "$udid"
    fi
    open -a Simulator || true
    xcrun simctl install "$udid" "$app"
    xcrun simctl launch "$udid" "$BUNDLE_ID"
    ok "Connect is running in the Simulator (see it over Screen Sharing / VNC)"
  fi
}

write_export_options() {
  # write_export_options FILE DESTINATION(export|upload)
  cat > "$1" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>$EXPORT_METHOD</string>
  <key>teamID</key>
  <string>$APPLE_TEAM_ID</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>destination</key>
  <string>$2</string>
  <key>uploadSymbols</key>
  <true/>
  <key>manageAppVersionAndBuildNumber</key>
  <false/>
</dict>
</plist>
PLIST
}

cmd_ipa() {
  local upload="${1:-0}"
  if [[ "$upload" == 1 && "$EXPORT_METHOD" != app-store-connect ]]; then
    die "upload needs EXPORT_METHOD=app-store-connect (now: $EXPORT_METHOD)"
  fi
  check_signing_settings
  prepare
  unlock_keychain

  # Empty arrays break "${a[@]}" under set -u in bash 3.2, hence the ${a[@]+...} form.
  local auth=()
  if [[ -n "$ASC_KEY_ID" ]]; then
    auth=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
  fi
  local archive="$OUT/Connect.xcarchive"
  local export_dir="$OUT/export"
  rm -rf "$archive" "$export_dir"

  say "Archiving (Release, signed by team $APPLE_TEAM_ID)"
  run_logged xcodebuild-archive xcodebuild \
    -workspace "$WORKSPACE" -scheme "$SCHEME" -configuration Release \
    -destination "generic/platform=iOS" \
    -archivePath "$archive" -derivedDataPath "$OUT/DerivedData" \
    -allowProvisioningUpdates ${auth[@]+"${auth[@]}"} \
    DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic \
    archive || die "archive failed (signing problems show as 'error:' lines above)"

  say "Exporting the .ipa ($EXPORT_METHOD)"
  write_export_options "$OUT/ExportOptions.plist" export
  run_logged xcodebuild-export xcodebuild -exportArchive \
    -archivePath "$archive" -exportPath "$export_dir" \
    -exportOptionsPlist "$OUT/ExportOptions.plist" \
    -allowProvisioningUpdates ${auth[@]+"${auth[@]}"} || die "export failed"

  local ipa
  ipa="$(ls "$export_dir"/*.ipa 2>/dev/null | head -1)"
  [[ -n "$ipa" ]] || die "export finished but no .ipa in $export_dir"
  local final="$OUT/Connect-$APP_VERSION-$BUILD_NUMBER.ipa"
  cp "$ipa" "$final"
  ok "$final ($(du -h "$final" | awk '{print $1}'))"

  if [[ "$upload" == 1 ]]; then
    say "Uploading to App Store Connect"
    write_export_options "$OUT/ExportOptions-upload.plist" upload
    run_logged xcodebuild-upload xcodebuild -exportArchive \
      -archivePath "$archive" -exportPath "$OUT/upload" \
      -exportOptionsPlist "$OUT/ExportOptions-upload.plist" \
      -allowProvisioningUpdates ${auth[@]+"${auth[@]}"} || die "upload failed (the .ipa is still in $OUT)"
    ok "uploaded build $BUILD_NUMBER. Apple processes it for 5-30 minutes, then it shows in TestFlight."
  else
    say "Done. To send it to TestFlight: bash scripts/ios/cloud-mac.sh upload"
  fi
}

cmd_eas() {
  mkdir -p "$OUT" "$LOGS"
  say "Checking this Mac"
  check_mac
  check_xcode
  check_ios_platform
  check_node
  check_pods
  command -v fastlane >/dev/null 2>&1 || die "EAS local builds need fastlane: brew install fastlane"
  check_disk
  if [[ -z "${EXPO_TOKEN:-}" ]] && ! npx --yes eas-cli@latest whoami >/dev/null 2>&1; then
    die "not signed in to Expo. Set EXPO_TOKEN in scripts/ios/cloud-mac.env, or run: npx eas-cli login"
  fi
  install_js
  # EAS packs the project (honouring .easignore, which leaves out ios/),
  # runs prebuild itself, signs with the certificates stored on expo.dev and
  # takes the build number from EAS (eas.json: appVersionSource remote).
  local ipa="$OUT/Connect-$APP_VERSION-eas.ipa"
  say "Building with EAS on this Mac (profile $EAS_PROFILE; no EAS build minutes used)"
  run_logged eas-build npx --yes eas-cli@latest build \
    --platform ios --profile "$EAS_PROFILE" --local --non-interactive --output "$ipa" || die "EAS build failed"
  ok "$ipa ($(du -h "$ipa" | awk '{print $1}'))"
  if [[ "$EAS_SUBMIT" == 1 ]]; then
    say "Sending it to App Store Connect (eas submit)"
    run_logged eas-submit npx --yes eas-cli@latest submit \
      --platform ios --profile "$EAS_PROFILE" --path "$ipa" --non-interactive || die "eas submit failed (the .ipa is still at $ipa)"
    ok "submitted; it shows in TestFlight after Apple processes it."
  fi
}

case "$COMMAND" in
  setup) cmd_setup ;;
  simulator|sim) cmd_simulator ;;
  ipa) cmd_ipa 0 ;;
  upload) cmd_ipa 1 ;;
  eas) cmd_eas ;;
  help|-h|--help) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) die "unknown command '$COMMAND'. Try: bash scripts/ios/cloud-mac.sh help" ;;
esac
