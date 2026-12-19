import React, { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';
import { extractYouTubeVideoId } from '../lib/ytDownload';
import {
  YoutubeDownloadBanner,
  YoutubeDownloadSheet,
  useBackgroundDownloadJobs,
  useBackgroundDownloadToasts,
} from '../components/YoutubeDownloadUI';
import { isBackgroundDownloadActive } from '../lib/ytDownloadManager';

type PageVideo = {
  url: string;
  videoId: string | null;
  title: string;
};

const YOUTUBE_RED = '#FF0000';
const YT = 'https://m.youtube.com';

const adBlockerJS = `
  (function() {
    const originalFetch = window.fetch;
    window.fetch = function(...args) {
      const url = args[0];
      if (typeof url === 'string' && (
        url.includes('doubleclick.net') ||
        url.includes('googleads') ||
        url.includes('googlesyndication') ||
        url.includes('googletagmanager')
      )) {
        return Promise.resolve(new Response('', { status: 200 }));
      }
      return originalFetch.apply(this, args);
    };
  })();
  true;
`;

const ytPageInfoJS = `
  (function() {
    function getVideoInfo() {
      var href = location.href || '';
      var id = null;
      var title = '';
      try {
        var canonical = document.querySelector('link[rel="canonical"]');
        if (canonical && canonical.href) href = canonical.href;
      } catch (e) {}
      try {
        var u = new URL(href);
        id = u.searchParams.get('v');
        if (!id) {
          var m = u.pathname.match(/\\/(shorts|embed|live)\\/([^/?]+)/);
          if (m) id = m[2];
        }
        if (!id && u.hostname.indexOf('youtu.be') !== -1) {
          id = u.pathname.replace(/^\\//, '').split('/')[0];
        }
      } catch (e) {}
      try {
        if (window.ytInitialPlayerResponse && window.ytInitialPlayerResponse.videoDetails) {
          if (!id) id = window.ytInitialPlayerResponse.videoDetails.videoId;
          title = window.ytInitialPlayerResponse.videoDetails.title || '';
        }
      } catch (e) {}
      try {
        if (!title) {
          var og = document.querySelector('meta[property="og:title"]');
          if (og) title = og.getAttribute('content') || '';
        }
      } catch (e) {}
      if (!title) title = document.title || '';
      title = String(title).replace(/\\s*-\\s*YouTube\\s*$/i, '').trim();
      return { url: href, videoId: id, title: title };
    }
    function post() {
      try {
        var info = getVideoInfo();
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'yt-nav', url: info.url, videoId: info.videoId, title: info.title }));
      } catch (e) {}
    }
    post();
    setInterval(post, 1500);
    window.addEventListener('yt-navigate-finish', post);
    document.addEventListener('visibilitychange', post);
  })();
  true;
`;

const YouTubeScreen = () => {
  // Downloads run in the background; there is no blocking progressState modal.
  const { colors } = useTheme();
  const [currentUrl, setCurrentUrl] = useState(YT);
  const [pageVideo, setPageVideo] = useState<PageVideo>({
    url: YT,
    videoId: null,
    title: '',
  });
  const [optionsVisible, setOptionsVisible] = useState(false);
  const jobs = useBackgroundDownloadJobs();
  const activeJobs = jobs.filter(isBackgroundDownloadActive);

  const hasVideo = !!(pageVideo.videoId || extractYouTubeVideoId(currentUrl));

  const updatePageVideo = useCallback((url: string, videoId?: string | null, title?: string) => {
    const id = videoId || extractYouTubeVideoId(url);
    setCurrentUrl(url);
    setPageVideo((prev) => {
      const nextTitle = title || prev.title;
      if (prev.url === url && prev.videoId === id && prev.title === nextTitle) return prev;
      return { url, videoId: id, title: nextTitle };
    });
  }, []);

  const handleBackPress = useCallback(() => {
    if (optionsVisible) {
      setOptionsVisible(false);
      return true;
    }
    return false;
  }, [optionsVisible]);

  useBackgroundDownloadToasts(jobs);

  const openDownloadOptions = () => {
    const videoId = pageVideo.videoId || extractYouTubeVideoId(currentUrl);
    if (!videoId) {
      Alert.alert('Open a video first', 'Play or open a YouTube video, then tap download.');
      return;
    }
    setOptionsVisible(true);
  };

  const shortcuts: WebAppShortcut[] = [
    {
      key: 'download',
      label: 'Download video',
      icon: 'download',
      tint: hasVideo ? YOUTUBE_RED : colors.text.secondary,
      onPress: openDownloadOptions,
    },
    {
      key: 'downloads',
      label: 'My downloads',
      icon: 'video-library',
      onPress: ({ navigation }) => navigation.navigate('Downloads'),
    },
    { key: 'subscriptions', label: 'Subscriptions', icon: 'subscriptions', url: `${YT}/feed/subscriptions` },
    { key: 'shorts', label: 'Shorts', icon: 'slideshow', url: `${YT}/shorts` },
    { key: 'history', label: 'History', icon: 'history', url: `${YT}/feed/history` },
    { key: 'playlists', label: 'Playlists', icon: 'playlist-play', url: `${YT}/feed/playlists` },
    { key: 'liked', label: 'Liked', icon: 'thumb-up', url: `${YT}/playlist?list=LL` },
    { key: 'later', label: 'Watch later', icon: 'watch-later', url: `${YT}/playlist?list=WL` },
  ];

  return (
    <WebAppScreen
      title="YouTube"
      homeUrl={YT}
      accentColor={YOUTUBE_RED}
      shortcuts={shortcuts}
      search={{
        placeholder: 'Search YouTube',
        toUrl: (q) => `${YT}/results?search_query=${encodeURIComponent(q)}`,
      }}
      busy={activeJobs.length > 0}
      onBackPress={handleBackPress}
      onNavigationStateChange={(navState) => {
        if (navState.url) updatePageVideo(navState.url);
      }}
      webViewProps={{
        injectedJavaScriptBeforeContentLoaded: adBlockerJS,
        injectedJavaScript: `${adBlockerJS}\n${ytPageInfoJS}`,
        geolocationEnabled: false,
        onMessage: (event) => {
          try {
            const data = JSON.parse(event.nativeEvent.data);
            if (data?.type === 'yt-nav') {
              updatePageVideo(data.url || currentUrl, data.videoId, data.title);
            }
          } catch (_) {}
        },
      }}
      footer={
        <YoutubeDownloadSheet
          visible={optionsVisible}
          onClose={() => setOptionsVisible(false)}
          videoId={pageVideo.videoId || extractYouTubeVideoId(currentUrl)}
          title={pageVideo.title}
        />
      }
    >
      <YoutubeDownloadBanner jobs={jobs} />
    </WebAppScreen>
  );
};

export default YouTubeScreen;
