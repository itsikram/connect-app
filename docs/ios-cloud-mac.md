# Building the iPhone app on a cloud Mac

Apple only lets a Mac build iPhone apps. This guide builds Connect for iPhone
on a rented cloud Mac (or any Mac) and sends it to TestFlight, with one script:
[`scripts/ios/cloud-mac.sh`](../scripts/ios/cloud-mac.sh).

The iOS project is **not** kept in git. The script makes it fresh each time
from `app.json` and `plugins/` with `expo prebuild`, as EAS does. So iOS
settings (permissions, entitlements, version) belong in `app.json` or a config
plugin, never in a hand-edited `ios/` folder. Android is the opposite: its
hand-written `android/` folder stays as it is and the script never touches it.

## 1. Check the build for free first

GitHub builds the app for the iOS Simulator on its own Mac, without charge for
this public repository: **Actions -> iOS build check -> Run workflow**. It also
runs by itself on pushes to `feature/ios-*` branches and on pull requests that
change `app.json`, packages or `plugins/`. If it fails, the logs are attached to
the run (`ios-build-logs-...`). Fix it there before paying for cloud Mac hours.

It passed on 2026-12-22 with **Xcode 27.2** (macOS 27) and **Xcode 26.6**
(macOS 26.7), after two library fixes in
[`plugins/withIosLibraryFixes.js`](../plugins/withIosLibraryFixes.js). With
Xcode 26.3 it fails: Expo SDK 58 is made for Xcode 27.

## 2. What you need

| What | Why |
|---|---|
| **Apple Developer Program** membership (99 USD a year, as a person is fine) | Needed for TestFlight, the App Store and any install on a real iPhone. Not needed for the Simulator build. |
| **A cloud Mac**: Apple silicon (M1 or newer), **macOS Tahoe 26.2 or newer** (26.6+ for Xcode 27), 16 GB RAM (8 GB works, slowly), 40 GB free disk, admin rights, SSH, and Screen Sharing/VNC | Xcode 26.6 needs macOS 26.2+. On macOS Sequoia 15 the newest Xcode is 26.3, which cannot build this app. A first build fills about 25 GB. |
| **Xcode 26.6 or newer** on that Mac; **Xcode 27** is best | Expo SDK 58 is made for Xcode 27. Xcode 26.3 stops in `expo-modules-jsi` ("sending 'slot' risks causing data races"). The script refuses anything older than 26.6. |
| An **App Store Connect API key** (.p8 file) | Lets Xcode make the certificates and profiles by itself and upload, so nobody has to sign in to Xcode on the cloud Mac. |
| The Expo account **ikramulislam** | iPhones get pushes through Expo's push service for project 6bebfb17, which needs the Apple push key (step 3.4). |

### Which cloud Mac to rent (prices checked 2026-12-22)

**Scaleway Mac mini M4-S** (Paris): Apple M4, 16 GB, 256 GB, dedicated,
full admin, SSH and VNC, Xcode preinstalled. EUR 0.22 an hour, and Apple's
licence makes 24 hours the shortest rental: about EUR 5.28 a day before VAT.
Cheaper but slower: M2-M (16 GB) at EUR 0.17 an hour, M1-M (8 GB) at EUR 0.11.

- **Check the macOS list before you pay.** Scaleway's default is macOS
  Sequoia 15, which cannot run the Xcode this app needs. In the create form,
  pick **macOS Tahoe 26.2 or newer** (a version other than the default can take
  about an hour longer to be ready). Scaleway's documentation (checked
  2026-12-22) lists only macOS 13, 14 and 15; if the console offers no Tahoe
  either, Scaleway cannot build this app: don't create it.
- When you create it, turn on **automatic deletion after 24 hours**. Otherwise
  it keeps billing every hour until you delete it in the console.
- It comes with MacPorts, not Homebrew: install Homebrew first (the `setup`
  command prints the command), then run `setup`.
- Check the preinstalled Xcode with `xcodebuild -version`; `setup` says if it
  is older than 26.6.
- Everything on it is erased when it is deleted: upload to TestFlight (or copy
  the .ipa off it) before the 24 hours end.

Over 10 USD a day elsewhere: AWS EC2 Mac (24-hour minimum, about 21 USD for an
M2; it has macOS Tahoe images since November 2025, so it is the sure choice if
Scaleway offers no Tahoe), Macly (14.99 USD a day), MacRental (EUR 10 a day),
MacinCloud pay-as-you-go (packs from about 31 USD, and no admin rights). With
any of them, ask for macOS Tahoe 26.2 or newer.

## 3. One-time setup on Apple's websites

You can do all of this from Windows in a browser.

1. **Bundle ID.** The app uses `com.connect.app`, its share extension uses
   `com.connect.app.share`, the Connect AI widgets use
   `com.connect.app.assistant` and all three share the app group
   `group.com.connect.app`. On the first signed build, Xcode registers them
   itself with Push Notifications and App Groups turned on. Apple's bundle IDs
   are unique across *all* developers, and `com.connect.app` is a common name:
   if Apple says it is not available, choose another, for example
   `com.connectbd.app`, and change it in `app.json` in three places:
   `ios.bundleIdentifier`, `expo-sharing` -> `extensionBundleIdentifier`
   (add `.share`) and `appGroupId` (`group.` + the new id). Put the new group
   in `plugins/withAssistantWidget.js` (`APP_GROUP`) too; the widgets' own ID
   follows by itself. The Android package can stay `com.connect.app`.
2. **App record.** App Store Connect -> Apps -> **+** -> New App: platform iOS,
   the bundle ID from step 1, any SKU (for example `connect-ios`). App names
   are unique on the App Store too; if "Connect" is taken, use something like
   "Connect BD". This is the name under the icon in the store, not on the phone.
3. **API key.** App Store Connect -> Users and Access -> Integrations ->
   App Store Connect API -> Team Keys -> **+**, access **Admin** (making
   distribution certificates needs it). Download the `.p8` file: Apple lets you
   download it only once. Note the **Key ID** and the **Issuer ID** shown above
   the list.
4. **Push key.** One key from Apple, used in two places. Make it at
   developer.apple.com -> Keys -> **+** -> Apple Push Notifications service
   and download the `AuthKey_XXXXXXXXXX.p8` file (Apple lets you download it
   only once; the X part is its **Key ID**). Keep it out of the app folder: the
   repository is public.
   - **Expo, for message notifications.** Upload the file at expo.dev ->
     project connect -> Credentials -> iOS -> Push key. (Or let
     `npx eas-cli credentials -p ios` -> production -> Push Notifications make
     and upload a key, and download that key from Expo for the next point.)
     Without it iPhones get no notifications at all.
   - **The Connect server, for calls that ring.** Add three settings where
     the server's other settings are (GoDaddy -> the Node app -> environment
     variables), then restart it:
     `APNS_KEY_ID` = the Key ID, `APNS_TEAM_ID` = the team ID from step 5,
     `APNS_KEY_BASE64` = the file as one line of text, which PowerShell makes
     with
     `[Convert]::ToBase64String([IO.File]::ReadAllBytes("AuthKey_XXXXXXXXXX.p8"))`.
     If you changed the bundle ID in step 1, also `APNS_BUNDLE_ID` = the new
     id. With these, a call rings on the iPhone's own call screen even after
     the app was closed (section 6). Without them iPhones only get a
     notification for a call.
5. **Your team ID.** developer.apple.com -> Account -> Membership details ->
   Team ID (10 characters).

## 4. Set up the cloud Mac (first time)

Connect with SSH from Windows PowerShell (your provider gives the address,
user and password):

```powershell
ssh USER@MAC-ADDRESS
```

On the Mac:

```bash
git clone https://github.com/itsikram/connect-app.git
cd connect-app
bash scripts/ios/cloud-mac.sh setup
cp scripts/ios/cloud-mac.env.example scripts/ios/cloud-mac.env
nano scripts/ios/cloud-mac.env        # fill in APPLE_TEAM_ID and the ASC_* lines
mkdir -p ~/.appstoreconnect/private_keys
```

`setup` checks macOS and Xcode, downloads the iOS platform for it if missing
(about 8 GB, once; Xcode does not include it), and installs Node 24, CocoaPods and
xcbeautify with Homebrew where they are missing. If Homebrew itself is missing, it prints the
one command that installs it (that one asks for the Mac password).

Copy the API key from Windows to the Mac. Keep it **outside** the app folder:
the repository is public, and the script refuses a key inside it.

```powershell
scp "$HOME\Downloads\AuthKey_ABC123XYZ.p8" USER@MAC-ADDRESS:~/.appstoreconnect/private_keys/
```

Then in `cloud-mac.env`: `ASC_KEY_PATH=/Users/USER/.appstoreconnect/private_keys/AuthKey_ABC123XYZ.p8`.

**Tip:** builds take 20 to 40 minutes and cloud SSH sessions drop. Start a
`tmux` session first (`brew install tmux`, then `tmux new -s build`; after a
drop, `tmux attach -t build`).

## 5. Build

All commands run on the Mac in the app folder. Each one checks the Mac,
runs `npm ci`, makes `ios/` with `expo prebuild`, gives the build a new
build number and runs `pod install`, then:

| Command | Result |
|---|---|
| `bash scripts/ios/cloud-mac.sh simulator` | Unsigned Release build for the Simulator. No Apple account. Add `--run` to open it in the Simulator (watch over Screen Sharing). |
| `bash scripts/ios/cloud-mac.sh ipa` | Signed `build/ios/Connect-<version>-<build>.ipa` for App Store Connect. |
| `bash scripts/ios/cloud-mac.sh upload` | The same, then uploads it. It shows in App Store Connect -> TestFlight after Apple processes it (5 to 30 minutes). |
| `bash scripts/ios/cloud-mac.sh eas` | Signed `.ipa` made on this Mac by EAS, with the certificates stored on expo.dev (no EAS build minutes used). Add `--submit` to send it with `eas submit`. Needs `EXPO_TOKEN` and `brew install fastlane`. |

Options: `--quick` rebuilds with the `ios/` folder and Pods of the last run
(much faster; leave it out after changing `app.json`, packages or plugins),
`--build-number 42` sets the build number, `--skip-npm` keeps `node_modules`.
`npm run ios:mac -- upload` works too.

Every log is in `build/ios/logs/`. When a step fails the script prints its
`error:` lines and the log's path.

### Getting it onto iPhones

- **TestFlight, internal testers** (up to 100 people in your App Store Connect
  team): available as soon as Apple finishes processing, no review. Add them in
  TestFlight -> Internal Testing; they install the TestFlight app and accept.
- **TestFlight, external testers** (anyone with a link, up to 10,000): needs a
  short beta review first.
- **App Store:** fill in the store listing, privacy answers and a demo account
  for the reviewer, choose the build, submit for review. See section 7 first.
- An App Store `.ipa` cannot be installed straight onto a phone. For that, set
  `EXPORT_METHOD=release-testing` (ad hoc), register each iPhone's UDID at
  developer.apple.com -> Devices, and run `ipa` again.

### Build numbers

Each upload of the same version needs a higher build number. The script uses
a time stamp (like `2612221530`), so it always grows. EAS counts its own
numbers from 1 (`appVersionSource: remote`). Use one way per version; if you
switch to `eas` after uploading with `upload`, first set EAS's number higher:
`npx eas-cli build:version:set -p ios`.

The version itself (`2.4.22`) comes from `app.json` `version`, as on Android.

## 6. What works differently on iPhone

These parts use Android-only native code and are switched off on iPhone; the
app checks for them and does not crash:

- in-app updates (TestFlight and the App Store update the app instead)
- the phone-wide ad blocker (its tile is hidden on iPhone)
- Android's own full-screen incoming call screen. iPhone has its own instead:
  with the push key on the server (step 3.4) a call arrives as an Apple call
  push and rings on the iPhone's call screen, also on the lock screen and
  after the app was closed (swiped away). Answer and Decline there work as in
  the app. Without the key on the server a call shows a normal notification.
  This is written and passes its tests, but nobody has tried it on a real
  iPhone yet: do that first with two accounts (call the iPhone with the app
  open, in the background, and closed).
- the walkie-talkie carrying on with the app closed, and the floating call window
- the background download service (downloads run while the app is open)

**Google sign-in** needs its own iOS OAuth client: Google Cloud Console ->
Credentials -> Create OAuth client -> iOS, bundle ID from step 3.1. Put its
client id in `app.json` `extra.googleIosClientId` and add
`{ "iosUrlScheme": "com.googleusercontent.apps.<the id part>" }` as the
options of `@react-native-google-signin/google-signin` in `plugins`. Until
then the Google button on iPhone shows a clear error and email sign-in works.

## 7. Before submitting to the App Store

TestFlight internal testing works with the app as it is. Apple's App Review
is stricter than Google Play, and these parts are likely to be rejected:

- **YouTube and Facebook downloaders** (guideline 5.2.3: saving videos from
  other services).
- **Sign in with Apple** (guideline 4.8): an app with Google sign-in must also
  offer a login that keeps the email private; Sign in with Apple counts.
- **VPN Browser** (5.4): VPN apps must come from an organisation account. On
  iPhone (iOS 17 and newer) it sends its pages through free public proxies,
  as on Android (`modules/connect-vpn-proxy`); it does not use Apple's VPN
  system, but its name says VPN: for the App Store, rename or hide the tile
  (`isAvailable` in `src/screens/Menu.tsx`). Sideloaded builds are not
  reviewed.
- **bKash / Nagad payments**: fine for real-world services, but paid digital
  features inside the app must use Apple's in-app purchase (3.1.1).
- A **demo account** for the reviewer, and the reporting and blocking tools
  for user content (already on the server) must be easy to find.

The Google Play build solved the same problem with a separate store build
(`EXPO_PUBLIC_STORE=play` on branch `feature/play-store`); an App Store build
could leave these parts out the same way.

## 8. When something fails

| Message | Fix |
|---|---|
| `errSecInternalComponent` while signing | The keychain is locked (normal over SSH). The script unlocks it when it has a terminal; otherwise run `security unlock-keychain ~/Library/Keychains/login.keychain-db` and build again. |
| `No Accounts` / `No signing certificate` | Fill in all three `ASC_*` settings, or sign in to Xcode -> Settings -> Accounts over Screen Sharing. The API key must have Admin access. |
| `An App ID with Identifier ... is not available` | The bundle ID belongs to another developer: see step 3.1. |
| `Provisioning profile ... doesn't include the App Groups capability` | developer.apple.com -> Identifiers -> the app (and `.share`) -> turn on App Groups, add `group.com.connect.app`, then build again. |
| `node: command not found` in "Bundle React Native code and images" | The script writes `ios/.xcode.env.local` with Node's path; run without `--quick` once. |
| `pod install` fails | The script retries with `--repo-update` once. Otherwise read `build/ios/logs/pod-install-retry.log`. |
| `macOS 15.x cannot run Xcode 26.6` | The Mac runs macOS Sequoia. Reinstall it with macOS Tahoe 26.2 or newer (on Scaleway: the console's reinstall, choosing the newest macOS image), or rent one that has it. |
| Xcode is too old / `xcodebuild` asks for first launch | Install Xcode 27 (or 26.6+) from developer.apple.com/download/all, then `sudo xcode-select -s /Applications/Xcode.app` (use the installed name) and `sudo xcodebuild -runFirstLaunch`. |
| `sending 'slot' risks causing data races` in ExpoModulesJSI | Xcode older than 26.6: as above. |
| `'RCTBridge.h' file not found` or `'React/RCTImageShadowView.h' file not found` | `plugins/withIosLibraryFixes.js` fixes these while making `ios/`: build again without `--quick`. If it appears after a library upgrade, add the fix there (the file says how). |
| Disk full | `rm -rf build/ios ~/Library/Developer/Xcode/DerivedData` and `xcrun simctl delete unavailable`. |

To get a log to Windows: `scp USER@MAC-ADDRESS:connect-app/build/ios/logs/xcodebuild-archive.log .`
