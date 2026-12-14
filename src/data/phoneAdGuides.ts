/**
 * Where each phone maker keeps the switches for its own ads.
 *
 * The ad blocker (src/lib/adBlock.ts) stops ads that are fetched from the
 * maker's ad servers. Ads the maker pushes as notifications, or that are
 * already on the phone, only go away in the phone's own settings.
 *
 * Paths come from the makers' support pages where they have one (Xiaomi,
 * Samsung, realme, vivo) and from phone guides for the rest. Names move
 * between versions, so the screen says they may differ.
 *
 * Every app named in `apps` must also be under <queries> in AndroidManifest.xml.
 */
export type GuideStep = {
  title: string;
  /** Where to go, one menu per entry, starting in the phone's Settings. */
  path?: string[];
  detail?: string;
  /** Settings page to open; the main Settings when left out. */
  page?: 'privacy' | 'google-ads';
  /** Steps about one app: shown when it is on the phone, and opens its notifications. */
  apps?: string[];
};

const COLOR_OS: GuideStep[] = [
  {
    title: 'Turn off recommendations',
    path: ['Additional settings (or System settings)', 'Get recommendations'],
    detail: 'Can’t find it? Search Settings for “recommendations” or “Personalized news”.',
  },
  {
    title: 'Silence the app store',
    detail: 'Turn off its notifications so it stops suggesting apps and games.',
    apps: ['com.heytap.market', 'com.oppo.market'],
  },
  {
    title: 'Silence the built-in browser',
    detail: 'Its news alerts carry ads.',
    apps: ['com.heytap.browser'],
  },
];

const GUIDES: Record<string, GuideStep[]> = {
  xiaomi: [
    {
      title: 'Switch off the ad service (msa)',
      path: ['Fingerprints, face data and screen lock', 'Authorization and revocation', 'msa'],
      detail:
        'Tap Revoke. On some phones this is under “Passwords & security”. If it does not switch off, turn the ad blocker off for a minute and try again.',
    },
    {
      title: 'Turn off personalized ads',
      path: ['Privacy', 'Ad services', 'Personalized ad recommendations'],
      page: 'privacy',
    },
    {
      title: 'Turn off ads inside Xiaomi’s apps',
      detail:
        'Open the settings of Security, Themes, Downloads, Music and Mi Browser and turn off “Show ads” and “Recommendations”.',
    },
    {
      title: 'Silence GetApps',
      detail: 'Turn off its notifications so it stops suggesting apps.',
      apps: ['com.xiaomi.mipicks'],
    },
    { title: 'Silence Mi Browser', detail: 'Its news alerts carry ads.', apps: ['com.mi.globalbrowser'] },
    { title: 'Silence Themes', detail: 'Turn off its offers.', apps: ['com.android.thememanager'] },
  ],
  samsung: [
    {
      title: 'Turn off customized ads',
      path: ['Samsung account', 'Security and privacy', 'Customization Service'],
      detail: 'Turn off “Customized ads and direct marketing”.',
    },
    {
      title: 'Silence Galaxy Store',
      detail: 'Turn off “Promotions”.',
      apps: ['com.sec.android.app.samsungapps'],
    },
    {
      title: 'Silence Samsung Push Service',
      detail: 'Turn off “Marketing”. Other Samsung apps send their offers through it.',
      apps: ['com.sec.spp.push'],
    },
  ],
  realme: COLOR_OS,
  oppo: COLOR_OS,
  oneplus: COLOR_OS,
  vivo: [
    {
      title: 'Turn off the lock-screen poster',
      path: ['Home screen, lock screen and wallpaper', 'Lock screen settings', 'Lockscreen Poster'],
    },
    {
      title: 'Silence V-Appstore',
      detail: 'Turn off its notifications so it stops suggesting apps and games.',
      apps: ['com.vivo.appstore'],
    },
    { title: 'Silence the built-in browser', detail: 'Its news alerts carry ads.', apps: ['com.vivo.browser'] },
  ],
  honor: [
    { title: 'Turn off personalized ads', path: ['Privacy', 'Ads'], page: 'privacy' },
    {
      title: 'Silence HONOR App Market',
      detail: 'Turn off its notifications so it stops suggesting apps.',
      apps: ['com.hihonor.appmarket'],
    },
  ],
  huawei: [
    {
      title: 'Turn off personalized ads',
      path: ['Privacy', 'Ads and Privacy', 'Disable personalized ads'],
      page: 'privacy',
    },
    {
      title: 'Silence AppGallery',
      detail: 'Turn off its notifications so it stops suggesting apps.',
      apps: ['com.huawei.appmarket'],
    },
    { title: 'Silence the built-in browser', detail: 'Its news alerts carry ads.', apps: ['com.huawei.browser'] },
  ],
  transsion: [
    {
      title: 'Turn off app suggestions on the home screen',
      detail:
        'Hold an empty spot on the home screen, open its settings, then “Other settings”, and turn off “Application Recommendation”.',
    },
    {
      title: 'Turn off news and hot searches',
      path: ['Display & Designs', 'News Headlines'],
      detail: 'Also turn off “Hot Search” under “Intelligence”, if your phone has it.',
    },
    {
      title: 'Silence Palm Store',
      detail: 'Turn off its notifications so it stops suggesting apps and games.',
      apps: ['com.transsnet.store'],
    },
  ],
};

/** Google's own switch; it is on every phone with Google Play. */
const GOOGLE_ADS: GuideStep = {
  title: 'Delete your advertising ID',
  detail: 'Apps then can’t use it to follow you for ads.',
  page: 'google-ads',
};

export const guideFor = (brand: string): GuideStep[] => [...(GUIDES[brand] ?? []), GOOGLE_ADS];

/** All apps the guides name. */
export const guideApps = (steps: GuideStep[]): string[] => steps.flatMap(step => step.apps ?? []);

export const ALL_GUIDES: GuideStep[][] = Object.values(GUIDES);
