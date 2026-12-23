// iOS only: lets the VPN Browser give its web view a proxy before the first
// page loads (modules/connect-vpn-proxy, VpnWebViewStores).
//
// With the VPN on, the browser screen opens its page with `incognito`, so
// react-native-webview makes a fresh private website store for it. This adds
// one call right after that line in RNCWebViewImpl.m, which hands the new
// store to ConnectVpnWebViewStores; that sets the local proxy on it before
// anything is loaded. Why a store of its own: iOS does not move connections
// that are already open when a store's proxy changes (WebKit bug 316948), so
// setting the proxy on the shared store could let pages leave directly.
//
// Applied to node_modules during `expo prebuild` for iOS (EAS and
// scripts/ios/cloud-mac.sh). The build fails when the line is not found:
// without it the VPN Browser would show "VPN on" and browse directly.
// The iPhone workflows also check the built app for it.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

const MARK = 'ConnectVpnWebViewStores';
const ANCHOR =
  /([ \t]*)wkWebViewConfig\.websiteDataStore = \[WKWebsiteDataStore nonPersistentDataStore\];\r?\n(?=[ \t]*\} else if \(_cacheEnabled\))/;

const HOOK = indent =>
  [
    `${indent}// Connect VPN Browser (plugins/withVpnWebViewStore.js): proxy set before the first load.`,
    `${indent}Class connectVpnStores = NSClassFromString(@"${MARK}");`,
    `${indent}if (connectVpnStores) {`,
    `${indent}  #pragma clang diagnostic push`,
    `${indent}  #pragma clang diagnostic ignored "-Warc-performSelector-leaks"`,
    `${indent}  [connectVpnStores performSelector:NSSelectorFromString(@"prepare:") withObject:wkWebViewConfig.websiteDataStore];`,
    `${indent}  #pragma clang diagnostic pop`,
    `${indent}}`,
    '',
  ].join('\n');

/** The patched source, or null when the line to patch is not there. */
function patchSource(source) {
  if (source.includes(MARK)) return source;
  const match = ANCHOR.exec(source);
  if (!match) return null;
  const end = match.index + match[0].length;
  return source.slice(0, end) + HOOK(match[1]) + source.slice(end);
}

function patchWebView(projectRoot) {
  const root = path.dirname(
    require.resolve('react-native-webview/package.json', { paths: [projectRoot] }),
  );
  const file = path.join(root, 'apple', 'RNCWebViewImpl.m');
  const before = fs.readFileSync(file, 'utf8');
  const after = patchSource(before);
  if (after === null) {
    throw new Error(
      `withVpnWebViewStore: the incognito store line is gone from ${file}. ` +
        'react-native-webview changed: update plugins/withVpnWebViewStore.js, or the iPhone VPN Browser would browse without the VPN.',
    );
  }
  if (after !== before) fs.writeFileSync(file, after);
  return file;
}

const withVpnWebViewStore = config =>
  withDangerousMod(config, [
    'ios',
    async mod => {
      patchWebView(mod.modRequest.projectRoot);
      return mod;
    },
  ]);

module.exports = withVpnWebViewStore;
module.exports.patchSource = patchSource;
module.exports.MARK = MARK;
