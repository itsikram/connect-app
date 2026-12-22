# Connect on Google Play

One code base gives two Android versions with the same package name and key:

| | Website version | Google Play version |
| --- | --- | --- |
| Where | APK on connect-bd.online | Bundle (.aab) in Play Console |
| Built by | tag `v2.4.17` | tag `play-v2.4.17` |
| Switch | nothing | `EXPO_PUBLIC_STORE=play` |
| Updates | the app updates itself | Google Play |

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
2. `git tag play-v2.4.17 && git push origin play-v2.4.17`
3. After about 25 minutes, open the run "Google Play bundle" on GitHub and download `connect-play-bundle`.
4. Upload the `.aab` in Play Console.

## First upload: the signing key

In Play Console choose **App integrity**, **Play app signing**, and *use your own key* instead of a
key made by Google, **before the first release**. It cannot be changed later.

With our own key, people who have the APK from the website can move to the Play version without
losing anything, and Google sign-in keeps working. With a new key, everyone would have to uninstall
first, and the new key's SHA-1 would have to be added to the Google sign-in settings.

The key's certificate (SHA-256) starts with `045E6B76` and ends with `F439FB`. Play Console gives a
small tool (PEPK) and the exact command to encrypt the key; only the encrypted file is uploaded.
Never commit the key: this repository is public.
