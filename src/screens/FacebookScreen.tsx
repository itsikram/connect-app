import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, StatusBar, Platform, BackHandler, Linking, Text, TouchableOpacity } from 'react-native';
import WebView from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import FloatingBackButton from '../components/FloatingBackButton';
import { FacebookDownloadSheet } from '../components/FacebookDownloadUI';
import {
  YoutubeDownloadBanner,
  useBackgroundDownloadJobs,
  useBackgroundDownloadToasts,
} from '../components/YoutubeDownloadUI';
import { FACEBOOK_PAGE_SCRIPT, FacebookPageVideo } from '../lib/fbDownload';

const FB_BLUE = '#1877F2';
const GRAB_TIMEOUT_MS = 12000;

const FacebookScreen = () => {
  const { colors: themeColors } = useTheme();
  const webViewRef = useRef<WebView<{}>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  // Downloader: a Download pill shows while a video is on screen.
  const [videoOnScreen, setVideoOnScreen] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [pageVideo, setPageVideo] = useState<FacebookPageVideo | null>(null);
  const [grabError, setGrabError] = useState<string | null>(null);
  const grabTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobs = useBackgroundDownloadJobs();
  const fbJobs = jobs.filter(job => job.source === 'facebook');
  useBackgroundDownloadToasts(fbJobs);

  useEffect(() => () => {
    if (grabTimer.current) clearTimeout(grabTimer.current);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBackPress = () => {
      if (sheetVisible) {
        setSheetVisible(false);
        return true;
      }
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [canGoBack, sheetVisible]);

  const openDownload = useCallback(() => {
    setPageVideo(null);
    setGrabError(null);
    setSheetVisible(true);
    if (!webViewRef.current) {
      setGrabError('The page is still loading. Try again in a moment.');
      return;
    }
    // The script may be missing after a full page load; install, then read.
    webViewRef.current.injectJavaScript(
      `${FACEBOOK_PAGE_SCRIPT}\nwindow.__connectFbGrab && window.__connectFbGrab(); true;`,
    );
    if (grabTimer.current) clearTimeout(grabTimer.current);
    grabTimer.current = setTimeout(() => {
      setGrabError(prev => prev ?? 'Facebook did not answer. Play the video, then try again.');
    }, GRAB_TIMEOUT_MS);
  }, []);

  const onMessage = useCallback((raw: string) => {
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (data?.type === 'fb-video') {
      setVideoOnScreen(!!data.visible);
    } else if (data?.type === 'fb-grab') {
      if (grabTimer.current) clearTimeout(grabTimer.current);
      if (!data.ok || !data.data) {
        setGrabError(
          data?.error === 'no-video'
            ? 'No video on screen. Scroll to a video or reel, play it, then tap Download.'
            : 'Could not read this video. Play it, then try again.',
        );
        return;
      }
      const v = data.data;
      if (!v.pageUrl && !v.videoUrl) {
        setGrabError('Open the video (tap it to play full screen), then tap Download.');
        return;
      }
      setPageVideo({
        pageUrl: String(v.pageUrl || ''),
        videoUrl: String(v.videoUrl || ''),
        caption: String(v.caption || ''),
        thumbnail: String(v.thumbnail || ''),
        videoId: String(v.videoId || ''),
        author: String(v.author || ''),
      });
    }
  }, []);

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.container, { backgroundColor: themeColors.background.primary }]}
    >
      <StatusBar
        barStyle={Platform.OS === 'ios' ? 'dark-content' : 'light-content'}
      />
      <View style={styles.page}>
        <WebView
          ref={webViewRef}
          source={{ uri: 'https://m.facebook.com' }}
          style={styles.webview}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          cacheEnabled={true}
          // Android-only caching behavior
          cacheMode={Platform.OS === 'android' ? 'LOAD_DEFAULT' : undefined}
          incognito={false}
          // Persist and share cookies like a real browser
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}
          // Browser-like behaviors
          pullToRefreshEnabled={Platform.OS === 'android'}
          allowsBackForwardNavigationGestures={Platform.OS === 'ios'}
          setSupportMultipleWindows={false}
          allowFileAccess={true}
          geolocationEnabled={true}
          startInLoadingState={true}
          scalesPageToFit={true}
          allowsInlineMediaPlayback={true}
          mediaPlaybackRequiresUserAction={false}
          mixedContentMode="compatibility"
          userAgent="Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36"
          originWhitelist={["*"]}
          injectedJavaScript={FACEBOOK_PAGE_SCRIPT}
          onMessage={e => onMessage(e.nativeEvent.data)}
          onLoadStart={() => setVideoOnScreen(false)}
          onNavigationStateChange={(navState) => {
            setCanGoBack(navState.canGoBack);
            setCanGoForward(navState.canGoForward);
          }}
          onFileDownload={({ nativeEvent }) => {
            const { downloadUrl } = nativeEvent;
            if (downloadUrl) {
              Linking.openURL(downloadUrl).catch(() => {
                // no-op if cannot open
              });
            }
          }}
          onError={(syntheticEvent) => {
            const { nativeEvent } = syntheticEvent;
            console.warn('WebView error: ', nativeEvent);
          }}
          onHttpError={(syntheticEvent) => {
            const { nativeEvent } = syntheticEvent;
            console.warn('WebView HTTP error: ', nativeEvent);
          }}
        />

        {videoOnScreen && !sheetVisible ? (
          <View style={styles.pillWrap} pointerEvents="box-none">
            <TouchableOpacity style={styles.pill} activeOpacity={0.85} onPress={openDownload}>
              <Icon name="download" size={18} color="#fff" />
              <Text style={styles.pillText}>Download</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <YoutubeDownloadBanner jobs={fbJobs} />
      </View>
      <FloatingBackButton />
      <FacebookDownloadSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        video={pageVideo}
        error={grabError}
      />
    </SafeAreaView>
  );
};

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
  pillWrap: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 15,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: FB_BLUE,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 14, marginLeft: 6 },
});

export default FacebookScreen;
