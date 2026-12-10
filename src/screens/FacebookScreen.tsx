import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';
import { FacebookDownloadSheet } from '../components/FacebookDownloadUI';
import {
  YoutubeDownloadBanner,
  useBackgroundDownloadJobs,
  useBackgroundDownloadToasts,
} from '../components/YoutubeDownloadUI';
import { FACEBOOK_PAGE_SCRIPT, FacebookPageVideo } from '../lib/fbDownload';

const FB = 'https://m.facebook.com';
const FB_BLUE = '#1877F2';
const GRAB_TIMEOUT_MS = 12000;

const FacebookScreen = () => {
  const [videoOnScreen, setVideoOnScreen] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [pageVideo, setPageVideo] = useState<FacebookPageVideo | null>(null);
  const [grabError, setGrabError] = useState<string | null>(null);
  const injectRef = useRef<((js: string) => void) | null>(null);
  const grabTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobs = useBackgroundDownloadJobs();
  const fbJobs = jobs.filter(job => job.source === 'facebook');
  useBackgroundDownloadToasts(fbJobs);

  useEffect(() => () => {
    if (grabTimer.current) clearTimeout(grabTimer.current);
  }, []);

  const openDownload = useCallback(() => {
    setPageVideo(null);
    setGrabError(null);
    setSheetVisible(true);
    if (!injectRef.current) {
      setGrabError('The page is still loading. Try again in a moment.');
      return;
    }
    // The script may be missing after a full page load; install, then read.
    injectRef.current(`${FACEBOOK_PAGE_SCRIPT}\nwindow.__connectFbGrab && window.__connectFbGrab(); true;`);
    if (grabTimer.current) clearTimeout(grabTimer.current);
    grabTimer.current = setTimeout(() => {
      setGrabError(prev => prev ?? 'Facebook did not answer. Play the video, then try again.');
    }, GRAB_TIMEOUT_MS);
  }, []);

  const handleBackPress = useCallback(() => {
    if (sheetVisible) {
      setSheetVisible(false);
      return true;
    }
    return false;
  }, [sheetVisible]);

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

  const shortcuts: WebAppShortcut[] = [
    {
      key: 'download',
      label: 'Download video',
      icon: 'download',
      tint: videoOnScreen ? FB_BLUE : undefined,
      onPress: openDownload,
    },
    {
      key: 'downloads',
      label: 'My downloads',
      icon: 'video-library',
      onPress: ({ navigation }) => navigation.navigate('Downloads'),
    },
    { key: 'reels', label: 'Reels', icon: 'slideshow', url: `${FB}/reel/` },
    { key: 'watch', label: 'Watch', icon: 'ondemand-video', url: `${FB}/watch` },
    { key: 'notifications', label: 'Notifications', icon: 'notifications', url: `${FB}/notifications` },
    { key: 'messages', label: 'Messages', icon: 'chat', url: `${FB}/messages` },
    { key: 'friends', label: 'Friends', icon: 'people', url: `${FB}/friends` },
    { key: 'groups', label: 'Groups', icon: 'groups', url: `${FB}/groups` },
    { key: 'marketplace', label: 'Marketplace', icon: 'storefront', url: `${FB}/marketplace` },
    { key: 'saved', label: 'Saved', icon: 'bookmark', url: `${FB}/saved` },
    { key: 'profile', label: 'Profile', icon: 'person', url: `${FB}/me` },
  ];

  const running = fbJobs.some(job => job.status === 'running');

  return (
    <WebAppScreen
      title="Facebook"
      homeUrl={FB}
      accentColor={FB_BLUE}
      shortcuts={shortcuts}
      search={{
        placeholder: 'Search Facebook',
        toUrl: q => `${FB}/search/top/?q=${encodeURIComponent(q)}`,
      }}
      busy={running}
      onBackPress={handleBackPress}
      webViewRefCallback={inject => {
        injectRef.current = inject;
      }}
      webViewProps={{
        geolocationEnabled: true,
        injectedJavaScript: FACEBOOK_PAGE_SCRIPT,
        onMessage: e => onMessage(e.nativeEvent.data),
        onLoadStart: () => setVideoOnScreen(false),
      }}
      footer={
        <FacebookDownloadSheet
          visible={sheetVisible}
          onClose={() => setSheetVisible(false)}
          video={pageVideo}
          error={grabError}
        />
      }
    >
      {videoOnScreen && !sheetVisible ? (
        <View style={styles.pillWrap} pointerEvents="box-none">
          <TouchableOpacity style={styles.pill} activeOpacity={0.85} onPress={openDownload}>
            <Icon name="download" size={18} color="#fff" />
            <Text style={styles.pillText}>Download</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <YoutubeDownloadBanner jobs={fbJobs} />
    </WebAppScreen>
  );
};

const styles = StyleSheet.create({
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
