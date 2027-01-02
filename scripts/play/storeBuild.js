/**
 * One code base, two Android versions:
 *
 *   website  the APK on connect-bd.online, with everything (the default)
 *   play     the Google Play version, without what Google's rules forbid
 *
 * EXPO_PUBLIC_STORE=play picks the Play version for the JavaScript here and for
 * the native part in android/app/build.gradle. See docs/google-play/README.md.
 *
 * In the Play version the bundler never opens the files that are left out, so
 * their code is really absent and not just hidden:
 *   - a screen in LEFT_OUT_SCREENS becomes src/screens/NotInPlayVersion.tsx
 *   - any other src file with a neighbour called <name>.play.ts(x) becomes
 *     that neighbour
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const STORES = ['website', 'play'];
// Not process.env.EXPO_PUBLIC_STORE: Expo's Babel preset rewrites that in tests.
const { env } = process;
const STORE = env.EXPO_PUBLIC_STORE || 'website';
if (!STORES.includes(STORE)) {
  throw new Error(`EXPO_PUBLIC_STORE is "${STORE}"; use one of: ${STORES.join(', ')}`);
}

const LEFT_OUT_SCREENS = new Set(
  [
    // Blocks ads in other apps; a VPN over free public proxies.
    'AdBlockerScreen',
    'VpnBrowserScreen',
    'PrivateBrowserScreen',
    // Other companies' sites inside our own window, with their downloads and ad blocking.
    'YouTubeScreen',
    'FacebookScreen',
    'CricbuzzScreen',
    'GoogleMapsScreen',
    'GoogleContactsScreen',
    'GoogleMailScreen',
    'GoogleCalendarScreen',
    'GoogleDriveScreen',
    'GooglePhotosScreen',
    'QuickAppWebScreen',
    // Digital goods paid for outside Google Play's billing.
    'WalletScreen',
    'SubscriptionScreen',
    'PaymentInstructionsScreen',
    'PaymentSubmissionScreen',
    'PaymentPendingConfirmationScreen',
    // Body measurements: Google wants an organisation account for these.
    'HeartRateScreen',
    'BloodPressureScreen',
    // Needs access to every video on the phone.
    'VideoLibraryScreen',
  ].map(name => `src/screens/${name}.tsx`),
);
const STAND_IN = path.join(ROOT, 'src/screens/NotInPlayVersion.tsx');

/** The file the Play version uses in place of `file`. */
function playFile(file) {
  const relative = path.relative(ROOT, file).replace(/\\/g, '/');
  if (!relative.startsWith('src/')) return file;
  if (LEFT_OUT_SCREENS.has(relative)) return STAND_IN;
  const match = relative.match(/^(.+)\.[jt]sx?$/);
  if (!match || match[1].endsWith('.play')) return file;
  for (const extension of ['ts', 'tsx']) {
    const replacement = path.join(ROOT, `${match[1]}.play.${extension}`);
    if (fs.existsSync(replacement)) return replacement;
  }
  return file;
}

/** Adds the Play version's file choices to a Metro config. */
function withStore(config, store = STORE) {
  if (store !== 'play') return config;
  const upstream = config.resolver.resolveRequest;
  return {
    ...config,
    // Metro keeps finished files between builds; never mix the two versions.
    cacheVersion: `${config.cacheVersion || ''}-play`,
    resolver: {
      ...config.resolver,
      resolveRequest: (context, moduleName, platform) => {
        const found = (upstream || context.resolveRequest)(context, moduleName, platform);
        return found.type === 'sourceFile'
          ? { ...found, filePath: playFile(found.filePath) }
          : found;
      },
    },
  };
}

module.exports = { LEFT_OUT_SCREENS, ROOT, STORE, playFile, withStore };
