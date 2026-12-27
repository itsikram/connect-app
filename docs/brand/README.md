# Connect logo and animations

The Connect badge (ring, two linked dots, name), redrawn cleanly, with matching animations.

## Still logos (`svg/` and `png/`)

| File | Use |
| --- | --- |
| `logo` | Main logo |
| `logo-bd-online` | Main logo with "BD ONLINE" under the name |
| `logo-small` | Without the name, for favicons and anything under about 64 px |
| `logo-horizontal`, `logo-horizontal-on-dark` | Website headers, documents |
| `logo-black`, `logo-white` | One-colour print, watermarks, Android themed icon |
| `app-icon` | Square with a white background, for app stores |

## Animations (`animated/`)

| File | Use |
| --- | --- |
| `connect-entrance` (svg, mp4, gif) | Plays the 2.8 s entrance, then the calm 5.4 s idle loop |
| `connect-bd-online-entrance` (svg, mp4) | The same, with "BD ONLINE" |
| `connect-idle` (svg) | Idle loop only, for headers |
| `connect-loading` (svg, mp4, gif) | 2.4 s seamless loading loop |

The SVGs have a transparent background and work in a plain `<img>`; the videos and GIFs are on
white. Placed inline in a page, the SVGs stay still for people who turn on Reduce Motion.

Lettering: Inter Bold (SIL Open Font License), converted to outlines, so no font is needed.

## In the app

`src/components/AnimatedLogo.tsx` plays the same three animations natively (drawing in
`src/components/logo/logoArt.tsx`, timing in `logoMotion.ts`). Icons, favicon and splash come
from `assets/logo-master.png`, `logo-mono.png` and `logo-small.png`: export those from `svg/`,
then run `python scripts/generate-app-icons.py`. The notification icon is drawn by hand in
`android/app/src/main/res/drawable/ic_notification.xml`.
