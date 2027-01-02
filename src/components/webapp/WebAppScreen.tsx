import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  KeyboardTypeOptions,
  Linking,
  Platform,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import WebView, { WebViewNavigation, WebViewProps } from 'react-native-webview';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import FloatingConnectButton, { FabFrame } from './FloatingConnectButton';
import WebAppMenu, { WebAppAction, WebAppMenuSection } from './WebAppMenu';

export const MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36';

/** Live page state handed to shortcut and action builders. */
export type WebAppContext = {
  currentUrl: string;
  pageTitle: string;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Load a URL in this screen's WebView. */
  open: (url: string) => void;
  navigation: any;
};

export type WebAppShortcut = {
  key: string;
  label: string;
  /** MaterialIcons name. */
  icon: string;
  tint?: string;
  /** Opens this URL in the WebView. */
  url?: string;
  /** Runs instead of opening `url`. */
  onPress?: (ctx: WebAppContext) => void;
};

export type WebAppSearch = {
  placeholder: string;
  /** Turns what the user typed into the URL to open. */
  toUrl: (text: string) => string;
  /** Start the field with the current page address (browser style). */
  prefillCurrentUrl?: boolean;
  keyboardType?: KeyboardTypeOptions;
};

export type WebAppScreenProps = {
  /** Shown at the top of the floating menu. */
  title: string;
  /** First page, and where the "home" action goes. */
  homeUrl: string;
  /** Brand colour for the button ring and menu icons. */
  accentColor?: string;
  userAgent?: string;
  /** Site-specific links shown as their own menu section. */
  shortcuts?: WebAppShortcut[];
  shortcutsTitle?: string;
  /** Second site-specific section, e.g. switching between Google apps. */
  moreShortcuts?: WebAppShortcut[];
  moreShortcutsTitle?: string;
  /** Search / address field at the top of the menu. */
  search?: WebAppSearch;
  /** Small spinner on the floating button (e.g. a download is running). */
  busy?: boolean;
  /** Runs first on Android back; return true when it handled the press. */
  onBackPress?: () => boolean;
  onNavigationStateChange?: (nav: WebViewNavigation) => void;
  /** Extra WebView props (injected JS, onMessage, geolocation, ...). */
  webViewProps?: Omit<WebViewProps, 'source' | 'onNavigationStateChange'>;
  /** Overlays drawn above the page (banners). */
  children?: React.ReactNode;
  /** Rendered after the screen body (sheets and modals). */
  footer?: React.ReactNode;
  /** Receives a function that runs JavaScript in the page (e.g. on a button press). */
  webViewRefCallback?: (inject: (js: string) => void) => void;
  /** A bar above the page. */
  header?: React.ReactNode;
  /**
   * Shown instead of the page, which is closed while this is set. The last
   * address opens again afterwards.
   */
  cover?: React.ReactNode;
  /** Receives a function that loads the page again. */
  reloadRef?: React.RefObject<(() => void) | null>;
  /** Receives a function that opens an address in the page. */
  openRef?: React.RefObject<((url: string) => void) | null>;
};

/**
 * Google Maps, for one, tries to jump to its own app (intent://…). A page can't
 * show such an address: it became an error in place of the map. Left alone,
 * the site goes on in the page.
 */
function staysInPage({ url }: { url: string }): boolean {
  if (/^(https?|about|blob|data):/i.test(url)) return true;
  if (/^(tel|mailto|sms):/i.test(url)) Linking.openURL(url).catch(() => {});
  return false;
}

function hostOf(url: string): string {
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url);
  return match ? match[1].replace(/^www\./i, '') : url;
}

/**
 * Full-screen web app: no header bar, the page fills the screen and a
 * draggable Connect button opens a menu with page controls plus the
 * screen's own shortcuts.
 */
export default function WebAppScreen({
  title,
  homeUrl,
  accentColor,
  userAgent = MOBILE_USER_AGENT,
  shortcuts,
  shortcutsTitle,
  moreShortcuts,
  moreShortcutsTitle,
  search,
  busy,
  onBackPress,
  onNavigationStateChange,
  webViewProps,
  children,
  footer,
  webViewRefCallback,
  header,
  cover,
  reloadRef,
  openRef,
}: WebAppScreenProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const navigation = useNavigation<any>();
  const accent = accentColor ?? colors.primary;

  const webViewRef = useRef<WebView<{}>>(null);
  const [source, setSource] = useState({ uri: homeUrl });
  const [nav, setNav] = useState({
    url: homeUrl,
    title: '',
    canGoBack: false,
    canGoForward: false,
  });
  const [menuAnchor, setMenuAnchor] = useState<FabFrame | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    webViewRefCallback?.(js => webViewRef.current?.injectJavaScript(js));
  }, [webViewRefCallback]);

  useEffect(() => {
    if (!reloadRef) return undefined;
    reloadRef.current = () => webViewRef.current?.reload();
    return () => {
      reloadRef.current = null;
    };
  }, [reloadRef]);

  // The page is closed while covered; afterwards it opens where it was.
  const covered = cover != null;
  const lastUrl = useRef(homeUrl);
  useEffect(() => {
    lastUrl.current = nav.url;
  }, [nav.url]);
  useEffect(() => {
    if (!covered) return;
    const uri = lastUrl.current;
    setSource(prev => (prev.uri === uri ? prev : { uri }));
    setLoading(true);
  }, [covered]);

  const open = useCallback(
    (url: string) => {
      if (url !== source.uri) {
        setSource({ uri: url });
        return;
      }
      // Same source again: the prop would not change, so navigate in-page.
      webViewRef.current?.injectJavaScript(
        `window.location.href = ${JSON.stringify(url)}; true;`,
      );
    },
    [source.uri],
  );

  useEffect(() => {
    if (!openRef) return undefined;
    openRef.current = open;
    return () => {
      openRef.current = null;
    };
  }, [open, openRef]);

  // Android back: screen hook first, then page history, then leave.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (onBackPress?.()) return true;
        if (nav.canGoBack) {
          webViewRef.current?.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [nav.canGoBack, onBackPress]),
  );

  const ctx: WebAppContext = useMemo(
    () => ({
      currentUrl: nav.url,
      pageTitle: nav.title,
      canGoBack: nav.canGoBack,
      canGoForward: nav.canGoForward,
      open,
      navigation,
    }),
    [nav, open, navigation],
  );

  const sections: WebAppMenuSection[] = useMemo(() => {
    const toAction = (s: WebAppShortcut): WebAppAction => ({
      key: s.key,
      label: s.label,
      icon: s.icon,
      tint: s.tint,
      onPress: () => {
        if (s.onPress) s.onPress(ctx);
        else if (s.url) open(s.url);
      },
    });

    const list: WebAppMenuSection[] = [
      {
        title: 'Navigate',
        actions: [
          {
            key: 'back',
            label: 'Back',
            icon: 'arrow-back',
            disabled: !nav.canGoBack,
            keepOpen: true,
            onPress: () => webViewRef.current?.goBack(),
          },
          {
            key: 'forward',
            label: 'Forward',
            icon: 'arrow-forward',
            disabled: !nav.canGoForward,
            keepOpen: true,
            onPress: () => webViewRef.current?.goForward(),
          },
          {
            key: 'reload',
            label: 'Reload',
            icon: 'refresh',
            onPress: () => webViewRef.current?.reload(),
          },
          {
            key: 'home',
            label: `${title} home`,
            icon: 'home',
            onPress: () => open(homeUrl),
          },
        ],
      },
    ];

    if (shortcuts?.length) {
      list.push({ title: shortcutsTitle ?? title, actions: shortcuts.map(toAction) });
    }
    if (moreShortcuts?.length) {
      list.push({ title: moreShortcutsTitle, actions: moreShortcuts.map(toAction) });
    }

    list.push({
      title: 'Page',
      actions: [
        {
          key: 'share',
          label: 'Share',
          icon: 'share',
          onPress: () => {
            Share.share(
              Platform.OS === 'ios'
                ? { url: nav.url, message: nav.title || undefined }
                : { message: nav.url, title: nav.title || title },
            ).catch(() => {});
          },
        },
        {
          key: 'copy',
          label: 'Copy link',
          icon: 'link',
          onPress: () => {
            Clipboard.setStringAsync(nav.url)
              .then(() => showToast('Link copied', 'success', 1800))
              .catch(() => showToast('Could not copy the link', 'error'));
          },
        },
        {
          key: 'browser',
          label: 'Open in browser',
          icon: 'open-in-browser',
          onPress: () => {
            Linking.openURL(nav.url).catch(() =>
              showToast('No browser could open this page', 'error'),
            );
          },
        },
        {
          key: 'close',
          label: `Close ${title}`,
          icon: 'close',
          tint: colors.status.error,
          onPress: () => {
            if (navigation.canGoBack()) navigation.goBack();
            else navigation.navigate('MenuHome');
          },
        },
      ],
    });
    return list;
  }, [
    colors.status.error,
    ctx,
    homeUrl,
    moreShortcuts,
    moreShortcutsTitle,
    nav,
    navigation,
    open,
    shortcuts,
    shortcutsTitle,
    showToast,
    title,
  ]);

  const handleNavigationStateChange = (state: WebViewNavigation) => {
    setNav(prev =>
      prev.url === state.url &&
      prev.title === state.title &&
      prev.canGoBack === state.canGoBack &&
      prev.canGoForward === state.canGoForward
        ? prev
        : {
            url: state.url || prev.url,
            title: state.title || '',
            canGoBack: state.canGoBack,
            canGoForward: state.canGoForward,
          },
    );
    onNavigationStateChange?.(state);
  };

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.container, { backgroundColor: colors.background.primary }]}
    >
      {header}
      <View style={styles.page}>
        {covered ? (
          cover
        ) : (
          <WebView
            ref={webViewRef}
            source={source}
            style={styles.webview}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled
            cacheMode={Platform.OS === 'android' ? 'LOAD_DEFAULT' : undefined}
            incognito={false}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            pullToRefreshEnabled={Platform.OS === 'android'}
            allowsBackForwardNavigationGestures={Platform.OS === 'ios'}
            setSupportMultipleWindows={false}
            startInLoadingState
            scalesPageToFit
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="compatibility"
            automaticallyAdjustContentInsets={false}
            contentInsetAdjustmentBehavior="never"
            userAgent={userAgent}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={staysInPage}
            onFileDownload={({ nativeEvent }) => {
              if (nativeEvent.downloadUrl) {
                Linking.openURL(nativeEvent.downloadUrl).catch(() => {});
              }
            }}
            onError={e => console.warn('WebView error: ', e.nativeEvent)}
            onHttpError={e => console.warn('WebView HTTP error: ', e.nativeEvent)}
            {...webViewProps}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadStart={e => {
              setLoading(true);
              progress.setValue(0.05);
              webViewProps?.onLoadStart?.(e);
            }}
            onLoadProgress={e => {
              Animated.timing(progress, {
                toValue: e.nativeEvent.progress,
                duration: 150,
                useNativeDriver: false,
              }).start();
              webViewProps?.onLoadProgress?.(e);
            }}
            onLoadEnd={e => {
              setLoading(false);
              webViewProps?.onLoadEnd?.(e);
            }}
          />
        )}

        {loading && !covered ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.progress,
              {
                backgroundColor: accent,
                width: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          />
        ) : null}

        {children}

        <FloatingConnectButton
          accentColor={accent}
          busy={busy}
          onPress={frame => {
            setMenuAnchor(frame);
            setMenuVisible(true);
          }}
        />
      </View>

      <WebAppMenu
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        anchor={menuAnchor}
        title={title}
        subtitle={
          nav.title && nav.title !== nav.url && !nav.url.endsWith(nav.title)
            ? `${hostOf(nav.url)} · ${nav.title}`
            : hostOf(nav.url)
        }
        accentColor={accent}
        sections={sections}
        search={
          search
            ? {
                placeholder: search.placeholder,
                keyboardType: search.keyboardType,
                initialValue: search.prefillCurrentUrl ? nav.url : '',
                onSubmit: text => open(search.toUrl(text)),
              }
            : undefined
        }
      />

      {footer}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  page: {
    flex: 1,
  },
  webview: {
    flex: 1,
  },
  progress: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 2.5,
    borderRadius: 2,
  },
});
