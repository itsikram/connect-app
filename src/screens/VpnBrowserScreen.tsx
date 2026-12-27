import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';
import { VpnBar, VpnCover, VpnPageError, VpnSheet } from '../components/webapp/VpnControls';
import {
  connectVpn,
  disconnectVpn,
  loadVpnPreferences,
  nextVpnServer,
  releaseVpn,
  saveVpnEnabled,
  setVpnLocation,
  useVpn,
} from '../lib/vpnProxy';

const DEFAULT_URL = 'https://www.google.com';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Mobile Safari/537.36';

/** Address-bar input: a web address opens directly, anything else is searched. */
export function browserInputToUrl(input: string): string {
  const text = input.trim();
  if (!text) return DEFAULT_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  const looksLikeAddress =
    !/\s/.test(text) &&
    (/^localhost(:\d+)?(\/|$)/i.test(text) ||
      /^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(text) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(text));
  return looksLikeAddress
    ? `https://${text}`
    : `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

const SHORTCUTS: WebAppShortcut[] = [
  { key: 'google', label: 'Google', icon: 'search', url: DEFAULT_URL },
  { key: 'news', label: 'News', icon: 'newspaper', url: 'https://news.google.com' },
  { key: 'wikipedia', label: 'Wikipedia', icon: 'menu-book', url: 'https://www.wikipedia.org' },
  { key: 'translate', label: 'Translate', icon: 'translate', url: 'https://translate.google.com' },
];

// WebRTC asks for the phone's own address outside the proxy. On the iPhone this
// runs in the frames inside a page too. Android's WebView library runs it only
// in the page itself.
const HIDE_WEBRTC = `
  ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel'].forEach(function (name) {
    try { Object.defineProperty(window, name, { value: undefined, configurable: false }); } catch (e) {}
  });
  true;`;

// iPhone: the words of an error follow the phone's language, its number does
// not. Timed out, cannot find or reach the host, connection lost, bad answer,
// and the secure-connection and certificate failures (-1200 to -1206).
const IOS_CONNECTION_ERRORS = new Set([
  -1001, -1003, -1004, -1005, -1011, -1017, -1200, -1201, -1202, -1203, -1204, -1205, -1206,
]);

/**
 * Errors another server may fix, unlike a blocked http:// address. `code` and
 * `domain` are the error's number and family, which the iPhone reports.
 */
export function isConnectionError(description: string, code?: number, domain?: string): boolean {
  if (/CLEARTEXT|BLOCKED_BY|UNKNOWN_URL_SCHEME|ABORTED/i.test(description)) return false;
  if (domain === 'NSURLErrorDomain') return IOS_CONNECTION_ERRORS.has(Number(code));
  // Proxy and tunnel failures.
  if (domain === 'kCFErrorDomainCFNetwork') return true;
  return /ERR_(PROXY|TUNNEL|CONNECTION|TIMED_OUT|EMPTY_RESPONSE|SSL|CERT|HTTP2|NETWORK)|^SSL error/i.test(
    description,
  );
}

/**
 * A page without a secure (https) version: the app only opens secure pages.
 * Android names it in the error's words, the iPhone by number (-1022).
 */
export function isInsecurePageError(description: string, code?: number, domain?: string): boolean {
  return (
    /CLEARTEXT/i.test(description) || (domain === 'NSURLErrorDomain' && Number(code) === -1022)
  );
}

const VpnBrowserScreen = () => {
  const vpn = useVpn();
  // null until the saved choice is read.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [focused, setFocused] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const reloadRef = useRef<(() => void) | null>(null);
  // Pages already moved to another server once; a second failure is shown.
  const retriedUrls = useRef(new Set<string>());
  // The page is showing a connection error.
  const pageFailed = useRef(false);

  useEffect(() => {
    let mounted = true;
    loadVpnPreferences().then(saved => mounted && setEnabled(saved.enabled));
    return () => {
      mounted = false;
    };
  }, []);

  // The proxy covers every WebView in the app, so it is only on while this
  // screen is the one in front.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      if (enabled) connectVpn();
      else if (enabled === false) disconnectVpn();
      return () => {
        setFocused(false);
        if (enabled) releaseVpn();
      };
    }, [enabled]),
  );

  const reloadWhenOn = useCallback((on: boolean) => {
    if (!on) return;
    pageFailed.current = false;
    reloadRef.current?.();
  }, []);

  // Every server died and a new one took over: nothing else reloads the page
  // that failed meanwhile. A server the user asked for reloads it first.
  useEffect(() => {
    if (vpn.status !== 'on') return undefined;
    const timer = setTimeout(() => reloadWhenOn(pageFailed.current), 100);
    return () => clearTimeout(timer);
  }, [reloadWhenOn, vpn.status]);

  const changeEnabled = useCallback((next: boolean) => {
    retriedUrls.current.clear();
    saveVpnEnabled(next);
    setEnabled(next);
  }, []);

  const changeLocation = useCallback(
    (code: string | null) => {
      setSheetVisible(false);
      retriedUrls.current.clear();
      setVpnLocation(code);
      if (!enabled) changeEnabled(true);
      else connectVpn({ restart: true }).then(reloadWhenOn);
    },
    [changeEnabled, enabled, reloadWhenOn],
  );

  const changeServer = useCallback(
    (broken = false) => {
      setSheetVisible(false);
      nextVpnServer({ broken }).then(reloadWhenOn);
    },
    [reloadWhenOn],
  );

  const unsupported = vpn.status === 'unsupported';
  const vpnOn = enabled === true && vpn.active;
  // With the VPN on, a page only exists while the proxy carries it.
  const pageAllowed =
    unsupported ||
    (enabled === false
      ? !vpn.active && !vpn.stopping
      : vpnOn && focused && vpn.status !== 'failed');

  return (
    <WebAppScreen
      title="Browser"
      homeUrl={DEFAULT_URL}
      userAgent={BROWSER_USER_AGENT}
      shortcuts={SHORTCUTS}
      shortcutsTitle="Quick links"
      search={{
        placeholder: 'Search or type a web address',
        toUrl: browserInputToUrl,
        prefillCurrentUrl: true,
        // Other keyboards "correct" addresses (en.wikipedia → end. Wikipedia).
        keyboardType: Platform.OS === 'ios' ? 'web-search' : 'url',
      }}
      reloadRef={reloadRef}
      header={
        <VpnBar
          vpn={vpn}
          enabled={enabled !== false}
          onPress={() => (enabled === false ? changeEnabled(true) : setSheetVisible(true))}
        />
      }
      cover={
        pageAllowed ? undefined : (
          <VpnCover
            vpn={vpn}
            onRetry={() => connectVpn({ restart: true })}
            onAnyLocation={() => changeLocation(null)}
            onWithoutVpn={() => changeEnabled(false)}
          />
        )
      }
      webViewProps={{
        // iPhone: a private store of its own, which gets the proxy before the
        // first load (modules/connect-vpn-proxy, VpnWebViews.swift). The
        // page is always closed while the VPN turns on or off, so a page
        // never changes store.
        ...(Platform.OS === 'ios' && vpnOn ? { incognito: true, sharedCookiesEnabled: false } : null),
        // A page could otherwise ask for the real position.
        geolocationEnabled: !vpnOn,
        injectedJavaScriptBeforeContentLoaded: vpnOn ? HIDE_WEBRTC : undefined,
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly: !vpnOn,
        onError: ({ nativeEvent }) => {
          const { url, description, code, domain } = nativeEvent;
          const connection = isConnectionError(description, code, domain);
          pageFailed.current = connection;
          if (!vpnOn || !connection || retriedUrls.current.has(url)) return;
          retriedUrls.current.add(url);
          changeServer(true);
        },
        onLoadStart: () => {
          pageFailed.current = false;
        },
        renderError: (domain, code, description) => (
          <VpnPageError
            insecure={isInsecurePageError(description, code, domain)}
            vpnOn={vpnOn}
            finding={vpnOn && vpn.status === 'finding'}
            onRetry={() => reloadRef.current?.()}
            onNextServer={() => changeServer()}
          />
        ),
      }}
      footer={
        <VpnSheet
          visible={sheetVisible}
          onClose={() => setSheetVisible(false)}
          vpn={vpn}
          enabled={enabled !== false}
          onToggle={changeEnabled}
          onLocation={changeLocation}
          onNextServer={() => changeServer()}
        />
      }
    />
  );
};

export default VpnBrowserScreen;
