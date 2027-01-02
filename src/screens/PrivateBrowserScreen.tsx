import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';
import {
  PrivateBar,
  PrivateCover,
  PrivatePageError,
  PrivateSheet,
} from '../components/webapp/PrivateControls';
import { addressOrSearch } from '../lib/browserAddress';
import { DEVICES } from '../lib/privateBrowser/identity';
import {
  closePrivateSession,
  loadKeepIdentity,
  openPrivateSession,
  PrivateSession,
  saveKeepIdentity,
} from '../lib/privateBrowser/session';

const HOME_URL = 'https://duckduckgo.com';
const toUrl = (text: string) => addressOrSearch(text, HOME_URL, 'https://duckduckgo.com/?q=');

type Status = 'opening' | 'open' | 'app' | 'webview' | 'failed';

const PrivateBrowserScreen = () => {
  const [status, setStatus] = useState<Status>('opening');
  const [session, setSession] = useState<PrivateSession | null>(null);
  // A new number starts the page and its history from nothing.
  const [round, setRound] = useState(0);
  const [url, setUrl] = useState(HOME_URL);
  const [keep, setKeep] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const openRef = useRef<((url: string) => void) | null>(null);
  const reloadRef = useRef<(() => void) | null>(null);
  const latest = useRef(0);

  const start = useCallback(async (fresh: boolean) => {
    const mine = ++latest.current;
    setSheetVisible(false);
    setSession(null);
    setStatus('opening');
    setUrl(HOME_URL);
    setRound(mine);
    try {
      const result = await openPrivateSession(fresh);
      if (mine !== latest.current) return;
      if ('problem' in result) {
        setStatus(result.problem);
        return;
      }
      setSession(result.session);
      setStatus('open');
    } catch {
      if (mine === latest.current) setStatus('failed');
    }
  }, []);

  useEffect(() => {
    loadKeepIdentity().then(setKeep);
    start(false);
    return () => {
      latest.current += 1;
      closePrivateSession();
    };
  }, [start]);

  const changeKeep = useCallback((next: boolean) => {
    setKeep(next);
    saveKeepIdentity(next);
  }, []);

  const shortcuts: WebAppShortcut[] = useMemo(
    () => [
      { key: 'new', label: 'New identity', icon: 'autorenew', onPress: () => start(true) },
      { key: 'hidden', label: 'What is hidden', icon: 'shield', onPress: () => setSheetVisible(true) },
      { key: 'test', label: 'Test it', icon: 'fingerprint', url: 'https://amiunique.org/fingerprint' },
      { key: 'wikipedia', label: 'Wikipedia', icon: 'menu-book', url: 'https://www.wikipedia.org' },
    ],
    [start],
  );

  const device =
    session && Platform.OS === 'android' ? DEVICES[session.identity.device].label : null;

  return (
    <WebAppScreen
      key={round}
      title="Private"
      homeUrl={HOME_URL}
      userAgent={session?.userAgent}
      shortcuts={shortcuts}
      shortcutsTitle="Identity"
      reloadRef={reloadRef}
      openRef={openRef}
      onNavigationStateChange={nav => nav.url && setUrl(nav.url)}
      header={
        <PrivateBar
          url={url === HOME_URL || url === `${HOME_URL}/` ? '' : url}
          ready={status === 'open'}
          onSubmit={text => openRef.current?.(toUrl(text))}
          onShield={() => setSheetVisible(true)}
          onNewIdentity={() => start(true)}
        />
      }
      cover={
        status === 'open' && session ? undefined : (
          <PrivateCover
            problem={status === 'open' || status === 'opening' ? null : status}
            onRetry={() => start(false)}
          />
        )
      }
      webViewProps={{
        ...(Platform.OS === 'ios'
          ? {
              // A private store of its own. On Android this prop would clear
              // the cookies of every page in the app: never set it there.
              incognito: true,
              injectedJavaScriptBeforeContentLoaded: session?.script,
              injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false,
            }
          : // Read by PrivateWebViewManager.kt, which opens the page inside
            // this identity's storage.
            { nativeID: session?.identity.id }),
        sharedCookiesEnabled: false,
        thirdPartyCookiesEnabled: false,
        // Sites would get the exact position without being asked about it.
        geolocationEnabled: false,
        allowsFullscreenVideo: true,
        renderError: () => <PrivatePageError onRetry={() => reloadRef.current?.()} />,
      }}
      footer={
        <PrivateSheet
          visible={sheetVisible}
          onClose={() => setSheetVisible(false)}
          device={device}
          keep={keep}
          onKeep={Platform.OS === 'android' ? changeKeep : undefined}
          onNewIdentity={() => start(true)}
        />
      }
    />
  );
};

export default PrivateBrowserScreen;
