// app.json is the app's config. This file only changes it for sideload builds.
//
// Without SIDELOAD=1 (Android, EAS, scripts/ios/cloud-mac.sh) the config is
// app.json exactly as it is.
//
// With SIDELOAD=1 (.github/workflows/ios.yml) the iPhone app is made so that
// a free Apple ID can sign it in Sideloadly:
//   - no push notifications: a free Apple ID cannot sign the aps-environment
//     entitlement. Local notifications still work.
//   - no NFC reading: a free Apple ID cannot sign the "NFC Tag Reading"
//     entitlement either, so Ludo's tap to join is left out (the app sees
//     extra.sideload and does not offer it).
//   - no links to the website opening in the app ("Associated Domains"): the
//     same again. connect:// links still work.
//   - no Apple call pushes either: the "voip" background mode is left out,
//     which is how the native code knows not to ask Apple for them
//     (modules/connect-ios-background/ios/ConnectVoipPush.swift).
// The "Share to Connect" extension stays: a free Apple ID can sign it and its
// App Group. Sideloadly registers two App IDs for it (of the 10 a week a free
// Apple ID gets) and may rename the group; modules/connect-share-inbox copes.
// The app sees extra.sideload and skips push registration (src/lib/pushToken.ts).

const withSideload = config => {
  const plugins = (config.plugins || []).map(entry => {
    const [name, props = {}] = Array.isArray(entry) ? entry : [entry];
    if (name !== 'expo-notifications') return entry;
    const { enableBackgroundRemoteNotifications, ...rest } = props;
    return [name, { ...rest, enableRemoteNotifications: false }];
  });
  const { 'com.apple.developer.nfc.readersession.formats': _nfc, ...entitlements } = config.ios?.entitlements || {};
  const { associatedDomains: _domains, ...ios } = config.ios || {};
  const infoPlist = { ...(config.ios?.infoPlist || {}) };
  if (Array.isArray(infoPlist.UIBackgroundModes)) {
    infoPlist.UIBackgroundModes = infoPlist.UIBackgroundModes.filter(mode => mode !== 'voip');
  }
  return {
    ...config,
    ios: { ...ios, infoPlist, entitlements },
    plugins,
    extra: { ...config.extra, sideload: true },
  };
};

module.exports = ({ config }) => (process.env.SIDELOAD === '1' ? withSideload(config) : config);
