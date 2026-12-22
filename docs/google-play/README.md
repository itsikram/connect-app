# Connect on Google Play

One code base gives two Android versions. They are two separate apps on a phone: Google Play
already has another developer's app called `com.connect.app`, so the Play version is
`online.connectbd.app`. Both can be installed side by side; someone who moves from the website
APK to Google Play installs the Play version and signs in again.

| | Website version | Google Play version |
| --- | --- | --- |
| Where | APK on connect-bd.online | Bundle (.aab) in Play Console |
| Built by | tag `v2.4.17` | tag `play-v2.4.17` |
| Switch | nothing | `EXPO_PUBLIC_STORE=play` |
| Updates | the app updates itself | Google Play |
| App id | `com.connect.app` | `online.connectbd.app` (`applicationId` in `android/app/build.gradle`) |

## What the Play version leaves out, and why

| Left out | Google's rule |
| --- | --- |
| Update inside the app | Apps may only update through Google Play |
| Ad blocker, VPN Browser | VPNs may not touch other apps' ads and need approval |
| YouTube, Facebook, Google apps, Cricbuzz and quick apps in our own window, and downloads from them | No access to other services against their terms |
| Wallet, coins, subscriptions with bKash or Nagad | Digital goods must use Google Play's billing |
| Heart rate, blood pressure, Recovery | Counted as medical; medical apps need an organisation account |
| Video library, floating window, location | Permissions that are not needed for the app's main purpose |
| Opening an app file (.apk) received in Connect Share | Apps are installed from Google Play only |

The helplines page of Recovery stays, because the AI agent opens it for people in danger.

## Where it is in the code

- `scripts/play/storeBuild.js`: the screens left out, and the rule that `X.play.ts` replaces `X.ts`.
- `src/config/playLeftOut.ts`: Menu tiles and AI agent actions left out. The header search
  (`src/data/appSearchIndex.ts`) hides the same tiles, plus the entries in its `LEFT_OUT_OF_PLAY`.
- `src/config/store.ts`: `PLAY_STORE`, for small differences.
- `android/app/src/website`: native code only the APK has. `android/app/src/play`: its counterpart and the permissions taken out.
- `scripts/check_play_bundle.py`: checks the finished bundle. A build with a forbidden permission or feature fails.
- `npm run test:play`: tests of the Play version.

To bring something back, for example the health screens with an organisation account: remove it
from the first two files, run `npm run test:play`, and update the forms in Play Console
([play-console-answers.md](play-console-answers.md)).

## Making a new version

1. Raise `versionCode` and `versionName` in `android/app/build.gradle`, and the version in `app.json`
   and `package.json`. Google never accepts the same `versionCode` twice.
2. `git tag play-v2.4.28 && git push origin play-v2.4.28` (the version you just set)
3. After about 25 minutes, open the run "Google Play bundle" on GitHub and download `connect-play-bundle`.
4. Upload the `.aab` in Play Console.

## Signing, Firebase and Google sign-in

- The bundle from GitHub is signed with the app's own key (SHA-256 `045E6B76…F439FB`). On Google
  Play that key is only the **upload key**: Google signs what people install with a key it keeps
  (Play app signing, the default). The two versions are separate apps, so they need not share a key.
- `google-services.json` has a second client for `online.connectbd.app` (Firebase project
  `connect-2c209`, app "Connect (Google Play)"). Notifications need it. There are two copies of
  the file, `google-services.json` and `android/app/google-services.json`; Gradle reads the second,
  so change both.
- Google sign-in needs an Android OAuth client for `online.connectbd.app` with the SHA-1 of
  **Google's** signing key (Play Console, Protected with Play, App signing), in the same Google
  Cloud project as the web client id in `src/services/googleAuth.ts`. Done on 2026-12-22: client
  "Android client (Google Play)" in the Cloud project "Connect" (`uplifted-record-235507`), with
  Google's SHA-1 `42:CC:59:69:04:59:EE:EE:9D:49:A2:42:81:25:A0:5E:EF:1B:A6:2E`. Google's SHA-256
  (`1D:37:39:67…58:3A:65`) is in the Firebase app. Do not add the SHA-1 in Firebase as well: one
  package and SHA-1 pair can belong to one Cloud project only, and sign-in uses the other one.
- The sign-in consent screen of that Cloud project is "In production" since 2026-12-22 (it was
  "Testing", which let only listed test accounts sign in with Google). It has no logo and asks for
  no extra scopes; adding either starts a Google verification.
Never commit a key: this repository is public.

## Where the Play Console stands (2026-12-22, checked about 23:15)

Google approved everything sent on 2026-12-22. **Closed testing - Alpha is live**: 299 (2.4.27),
"Available to selected testers" since Dec 22 10:31 PM, 178 countries. App content: "You're all
caught up" (14 declarations). Policy status: no issues. Store listing: live. No crashes or ANRs.
No pre-launch report ran for 299 (Google's lab had no room); the next upload may get one.
**Managed publishing is on**: anything Google approves waits in Publishing overview until someone
presses Publish.

Saved and approved: store listing, content rating (Teen / 12+), privacy policy, ads, health,
finance, government, advertising ID, trader status, child safety, full-screen intent, **Sign in
details** ("Reviewer account"; the user typed its email and password), **Target audience** (13-15,
16-17, 18 and over), **Data safety**, and **Foreground service permissions** (data sync: "Other"
under network processing; media playback; media projection; background audio input). Each of the
four has a screen recording in the Google Drive folder "Connect - Google Play review videos"
(anyone with the link can view; the links are in the form). Keep that folder and the reviewer
account working: Google uses both again for every update.

Testers: the email list "Internal testers" (2 people, both opted in). Opt-in links:
`https://play.google.com/apps/testing/online.connectbd.app` (web) and
`https://play.google.com/store/apps/details?id=online.connectbd.app` (Play on the phone).
Internal testing also holds 299, with no testers. The next upload needs `versionCode` 300 or higher.

Still open, all in [production-access.md](production-access.md):

1. Ten more testers (better 15-20): add their Gmail addresses to the "Internal testers" list on
   the Alpha track's Testers tab and send them the links.
2. Those 12+ stay opted in for 14 days in a row; then **Apply for production** on the Dashboard
   (drafted answers in production-access.md). A personal developer account cannot skip this.
3. If Google rejects something, the reason is under Publishing overview and Policy status.

If the app gains or drops a foreground service type, record a new video and update that form.
