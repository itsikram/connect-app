# Cloud prompt — Liquid Glass theme for the Expo app (repo: itsikram/connect-app)

Start the cloud session on repository `itsikram/connect-app`, base branch `main`. Paste everything below the line.

---

Apply the iOS "Liquid Glass" design language to every screen of this Expo / React Native app, in both dark and light mode. Work on a new branch `claude/liquid-glass-theme` cut from `main`, commit in reviewable chunks, push it, and open a pull request into `main`. Do not merge it and do not push to `main` or `expo-sdk-58`.

**First step, before any styling:** `main` and `origin/expo-sdk-58` have diverged. `main` has the AI "Help me write" and chat "Catch me up" features plus CI fixes; `expo-sdk-58` has the newest Android SDK 58 release-build fixes (app 2.3.6) and a chat fix ("no screen flash when capturing expression frames"). On your new branch run `git merge origin/expo-sdk-58`, resolve any conflicts keeping both sides' features, make sure `tsc` and `jest` pass, and commit that merge on its own. Then start the theme work on top of it.

## What already exists (build on it, don't replace it)

- `src/theme/glass.ts` — glass tokens: `GLASS.dark` / `GLASS.light` with variants `bar | chip | sheet | card`, each with a `fallback` solid colour, an `overlay` wash for the iOS < 26 blur, a `blurTint`, a `hairline` and an `activeLens`. Also `GLASS_BLUR_INTENSITY`.
- `src/components/glass/GlassSurface.tsx` — renders real iOS 26 Liquid Glass via `expo-glass-effect` when available, falls back to `expo-blur` material on older iOS, and to the solid themed colour on Android, web and when "Reduce Transparency" is on. Native modules are `require`d lazily in try/catch so old clients don't crash. Keep that behaviour.
- It is currently used only in `src/components/FacebookHeader.tsx`, `src/components/ProfessionalTabBar.tsx` and `src/components/AIAgentModal.tsx`.
- Theme state comes from `src/contexts/ThemeContext.tsx` (`useTheme()`, `isDarkMode`, modes `default | light | dark`); base colours in `src/theme/colors.ts` and `src/theme/theme.ts`. Per-chat themes live in `src/utils/chatThemes.ts` and must keep working.
- `expo-glass-effect` and `expo-blur` are already installed. Do not add new native modules.

## What to do

1. **Extend the system first.** Add any missing variants/tokens to `glass.ts` (e.g. `input`, `button`, `toast`, `fab`, `listCell`), consistent radii (chips/pills fully rounded, cards ~20, sheets/modals ~28), a top specular hairline highlight, soft shadow, and pressed-state scale/opacity. Add small reusable wrappers on top of `GlassSurface` where they help: `GlassCard`, `GlassButton`, `GlassIconButton`, `GlassInput`, `GlassSheet`/modal container, `GlassToolbar`, `GlassFAB`. Put them in `src/components/glass/` and export from an index.
2. **Give glass something to refract.** Screens need a background with some depth (subtle themed gradient or the existing wallpaper/chat background) rather than flat opaque fills directly behind glass. Keep text contrast at WCAG AA on top of every glass variant in both modes.
3. **Apply it to every screen under `src/screens/` (about 85 files) and the shared components they use:** headers and nav bars, bottom tab bar, top tabs/segmented controls, search bars, text inputs and chat composer, buttons and icon buttons, cards (feed posts, profile cards, settings groups), bottom sheets, modals, action sheets, menus, toasts/snackbars, floating action buttons, story/reel overlays and media viewers' chrome. Auth/onboarding screens, settings, profile, feed, chat list, chat thread, notifications, friends, search, stories, reels, calls UI chrome, games — all of them.
4. **Navigation:** make headers and the tab bar float over content (translucent, content scrolls under them) with correct safe-area and `contentInset`/padding so nothing is hidden behind them. Keep the active-tab "lens" from `activeLens`.
5. **Motion:** subtle spring on press and on sheet presentation using what's already in the project (reanimated / Animated). Respect `AccessibilityInfo.isReduceMotionEnabled`.

## Constraints — read before touching anything

- **Performance:** do not put a `GlassSurface` (blur/glass view) on every row of a `FlatList`/`FlashList`. Use real glass for chrome (bars, sheets, modals, composer, FABs) and the cheap tinted `card`/`listCell` fallback colour + hairline for repeated list items.
- **Android:** Android gets the solid/translucent fallback, not blur. It must still carry the same shape language (radii, hairlines, highlight, shadows), so it looks like the same design.
- **Video/voice calls:** the call engine runs in a WebView. Do not wrap the call WebView or video views in glass/blur and do not change its `androidLayerType` (it must stay `'none'` for video, otherwise calls go black). Only restyle the call controls and overlays.
- **Native folders:** `android/` is a hand-maintained bare project with custom native code. Never run `expo prebuild --clean` and don't edit `android/` or `ios/` for this task. Don't bump the app version, `runtimeVersion` or build numbers, and don't start EAS builds.
- Don't change behaviour, navigation structure, socket/API logic or text content — this is a visual change only.
- Don't commit secrets, `.env` files or build output.

## Checks before opening the PR

- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit` passes with no new errors.
- `npx jest` passes (tests are in `__tests__/`).
- If a web/simulator preview is possible in the cloud environment, screenshot a handful of key screens (feed, chat thread, profile, settings, a modal) in dark and light mode and attach them to the PR description.

## PR description

List the new tokens and components, a table of screens touched grouped by area, what Android / older iOS / Reduce Transparency fall back to, anything you deliberately left unstyled and why, and any screens you could not verify visually.
