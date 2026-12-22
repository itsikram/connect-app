// app.json is the app's config. This file only changes it for sideload builds.
//
// Without SIDELOAD=1 (Android, EAS, scripts/ios/cloud-mac.sh) the config is
// app.json exactly as it is.
//
// With SIDELOAD=1 (.github/workflows/ios.yml) the iPhone app is made so that
// a free Apple ID can sign it in Sideloadly:
//   - no push notifications: a free Apple ID cannot sign the aps-environment
//     entitlement. Local notifications still work.
//   - no "Share to Connect" extension, and so no App Group: Sideloadly then
//     registers one App ID instead of two (a free Apple ID gets 10 a week).
// The app sees extra.sideload and skips push registration (src/lib/pushToken.ts).

const pluginName = entry => (Array.isArray(entry) ? entry[0] : entry);

const withSideload = config => {
  const plugins = (config.plugins || [])
    .filter(entry => pluginName(entry) !== './plugins/withShareExtensionDetails')
    .map(entry => {
      const [name, props = {}] = Array.isArray(entry) ? entry : [entry];
      if (name === 'expo-notifications') {
        const { enableBackgroundRemoteNotifications, ...rest } = props;
        return [name, { ...rest, enableRemoteNotifications: false }];
      }
      if (name === 'expo-sharing') {
        return [name, { ...props, ios: { ...props.ios, enabled: false } }];
      }
      return entry;
    });
  return { ...config, plugins, extra: { ...config.extra, sideload: true } };
};

module.exports = ({ config }) => (process.env.SIDELOAD === '1' ? withSideload(config) : config);
