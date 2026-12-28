import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  DeviceEventEmitter,
  StyleSheet,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import CreatePost from '../components/CreatePost';
import api from '../lib/api';
import Post from '../components/Post';
import { useTheme } from '../contexts/ThemeContext';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import DebugInfo from '../components/DebugInfo';
import Icon from 'react-native-vector-icons/MaterialIcons';
import StorySlider from '../components/StorySlider';
import PostSkeleton from '../components/skeleton/PostSkeleton';
import FeedBoostCards from '../components/FeedBoostCards';
import FeedTopicsPrompt from '../components/post/FeedTopicsPrompt';
import CacheManager from '../utils/cacheManager';
import { useDataSaver } from '../lib/dataSaver';
import {
  TAB_BAR_BOTTOM_OFFSET,
  TAB_BAR_HEIGHT,
} from '../components/tabBarLayout';
import { useFeedTokens } from '../theme/feedTokens';
import { GlassBackground, useGlassHeaderInset } from '../components/glass';
import { HOME_SCROLL_TOP_EVENT } from '../components/FacebookHeader';
import { useHeaderVisibility } from '../contexts/HeaderVisibilityContext';
import { POST_UPDATED_EVENT, mergeUpdatedPost } from '../utils/postEvents';
import { GLASS_SIZE, glassHairline } from '../theme/glass';

/** Returning to Home sooner than this keeps the feed already shown. */
const FOCUS_REFRESH_AFTER_MS = 60 * 1000;

const INITIAL_POSTS_TO_RENDER = 5;
const MAX_BATCH_SIZE = 5;
const LIST_WINDOW_SIZE = 7;
// On mobile data fewer posts ahead have their pictures loaded.
const SAVING_WINDOW_SIZE = 5;

// A post counts as seen once half of it has stayed on screen for a second.
// Seen posts are reported together, a few at a time.
const SEEN_VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 1000 };
const SEEN_BATCH = 10;
const SEEN_FLUSH_MS = 4000;
type SeenToken = { item: any; isViewable: boolean };

const dedupePosts = (list: any[]) => {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.filter(post => {
    const id = post?._id;
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

const Home = () => {
  const [posts, setPosts] = useState<any[]>([]);
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [debugMode, setDebugMode] = useState(false);
  const [showNewPostsNotification, setShowNewPostsNotification] =
    useState(false);
  const [newPostsCount, setNewPostsCount] = useState(0);
  const [storiesRefreshKey, setStoriesRefreshKey] = useState(0);
  const [storyToOpen, setStoryToOpen] = useState<{ storyId: string; at: number } | null>(null);
  const [composerSeed, setComposerSeed] = useState({ caption: '', nonce: 0 });
  const route = useRoute<any>();

  const isFocused = useIsFocused();
  const savingData = useDataSaver();
  const navigation = useNavigation();
  const { colors: themeColors, isDarkMode } = useTheme();
  const headerInset = useGlassHeaderInset();
  const { onScroll } = useHeaderVisibility();
  const listRef = useRef<FlatList<any>>(null);

  // Tapping the logo while already here brings the feed back to the top.
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      HOME_SCROLL_TOP_EVENT,
      () => {
        (navigation as any).navigate('HomeMain');
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      },
    );
    return () => subscription.remove();
  }, [navigation]);
  const feed = useFeedTokens();
  const myProfile = useSelector((state: RootState) => state.profile);
  const isFirstLoadRef = useRef(true);
  const loadLockRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const hasFocusedOnceRef = useRef(false);
  // Bumped by every refresh; a "load more" started before it is dropped so it
  // can't append a later page onto the fresh page 1.
  const feedGenRef = useRef(0);
  // The feed's order is fixed per visit; later pages ask for the same visit
  // so nothing repeats and nothing is skipped while scrolling.
  const feedVisitRef = useRef<string | null>(null);
  const [coldStart, setColdStart] = useState(false);

  const myProfileIdRef = useRef<string | undefined>(undefined);
  myProfileIdRef.current = myProfile?._id;
  const seenQueueRef = useRef<string[]>([]);
  const seenKnownRef = useRef(new Set<string>());
  const seenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushSeen = useCallback(() => {
    if (seenTimerRef.current) {
      clearTimeout(seenTimerRef.current);
      seenTimerRef.current = null;
    }
    const postIds = seenQueueRef.current.splice(0, 50);
    if (!postIds.length) return;
    api.post('/feed/seen', { postIds }).catch(() => {
      // Not counted this time; they are sent again when next on screen.
      postIds.forEach(id => seenKnownRef.current.delete(id));
    });
  }, []);

  // FlatList wants the same function for its whole life.
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: SeenToken[] }) => {
      for (const token of viewableItems) {
        const id = token.item?._id;
        if (!token.isViewable || !id || seenKnownRef.current.has(id)) continue;
        seenKnownRef.current.add(id);
        // Their own posts are not "seen" by them.
        const authorId = token.item?.author?._id ?? token.item?.author;
        if (authorId && authorId === myProfileIdRef.current) continue;
        seenQueueRef.current.push(id);
      }
      if (seenQueueRef.current.length >= SEEN_BATCH) flushSeen();
      else if (seenQueueRef.current.length && !seenTimerRef.current) {
        seenTimerRef.current = setTimeout(flushSeen, SEEN_FLUSH_MS);
      }
    },
  ).current;

  // Leaving the feed sends what is still waiting.
  useEffect(() => {
    if (!isFocused) flushSeen();
  }, [isFocused, flushSeen]);
  useEffect(() => flushSeen, [flushSeen]);

  const uniquePosts = useMemo(() => dedupePosts(posts), [posts]);
  // When the feed was last loaded from the server, and how much of it is
  // shown: coming back to Home soon after keeps what is there (see below).
  const lastFeedRefreshAtRef = useRef(0);
  const postCountRef = useRef(0);
  postCountRef.current = uniquePosts.length;

  // `fresh` asks the server for a new ranking now (pull to refresh).
  const refreshFeed = useCallback(async (fresh = false) => {
    if (refreshInFlightRef.current) {
      setRefreshing(false);
      return;
    }
    refreshInFlightRef.current = true;
    feedGenRef.current += 1;
    try {
      setError(null);
      const previousCachedPosts = (await CacheManager.getCachedPosts()) || [];
      const previousCachedPostIds = new Set(
        previousCachedPosts.map(post => post?._id),
      );

      const nfRes = await api.get('/feed/posts', {
        params: fresh ? { page: 1, refresh: 1 } : { page: 1 },
      });

      if (nfRes.status === 200) {
        const latestPosts = Array.isArray(nfRes.data.posts)
          ? nfRes.data.posts
          : [];
        const newPostsInFetch = isFirstLoadRef.current
          ? []
          : latestPosts.filter(
              (post: any) => post?._id && !previousCachedPostIds.has(post._id),
            );

        setPosts(dedupePosts(latestPosts));
        lastFeedRefreshAtRef.current = Date.now();
        await CacheManager.setCachedPosts(latestPosts);
        setPage(1);
        feedVisitRef.current = nfRes.data.visit || null;
        setColdStart(Boolean(nfRes.data.coldStart));
        setHasMore(nfRes.data.hasMore ?? nfRes.data.hasNewPost ?? false);

        if (newPostsInFetch.length > 0) {
          setNewPostsCount(newPostsInFetch.length);
          setShowNewPostsNotification(true);
        } else {
          setNewPostsCount(0);
          setShowNewPostsNotification(false);
        }
      }
    } catch (e: any) {
      console.error('Error refreshing news feed:', e);
      const errorMessage =
        e?.response?.data?.message || 'Failed to load posts. Please try again.';
      setError(errorMessage);
    } finally {
      setRefreshing(false);
      setFeedLoaded(true);
      isFirstLoadRef.current = false;
      refreshInFlightRef.current = false;
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!hasMore || loadLockRef.current) return;

    const nextPage = page + 1;
    const gen = feedGenRef.current;
    loadLockRef.current = true;
    setLoadingMore(true);

    try {
      const nfRes = await api.get('/feed/posts', {
        params: feedVisitRef.current
          ? { page: nextPage, visit: feedVisitRef.current }
          : { page: nextPage },
      });
      if (gen !== feedGenRef.current) return;
      if (nfRes.status === 200) {
        const newPosts = Array.isArray(nfRes.data.posts)
          ? nfRes.data.posts
          : [];
        setPosts(prev => dedupePosts([...prev, ...newPosts]));
        setPage(nextPage);
        setHasMore(nfRes.data.hasMore ?? nfRes.data.hasNewPost ?? false);
      }
    } catch (e: any) {
      console.error('Error loading news feed:', e);
    } finally {
      setLoadingMore(false);
      setFeedLoaded(true);
      loadLockRef.current = false;
    }
  }, [hasMore, page]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setShowNewPostsNotification(false);
    setStoriesRefreshKey(key => key + 1);
    await refreshFeed(true);
  }, [refreshFeed]);

  useEffect(() => {
    let cancelled = false;

    const hydrateFromCache = async () => {
      const cachedPosts = await CacheManager.getCachedPosts();
      if (!cancelled && cachedPosts && cachedPosts.length > 0) {
        setPosts(dedupePosts(cachedPosts));
      }
    };

    hydrateFromCache();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isFocused) return;

    // Coming back from a post, a profile or another tab within a minute keeps
    // the feed as it is. Loading page 1 again on every return threw away the
    // pages already loaded, redrew every post and made the list jump. Pull to
    // refresh and the "new posts" pill still load it at once.
    const keepFeed =
      hasFocusedOnceRef.current &&
      postCountRef.current > 0 &&
      Date.now() - lastFeedRefreshAtRef.current < FOCUS_REFRESH_AFTER_MS;
    if (!keepFeed) {
      setHasMore(true);
      setPage(0);
      refreshFeed();
    }
    if (hasFocusedOnceRef.current) {
      setStoriesRefreshKey(key => key + 1);
    }
    hasFocusedOnceRef.current = true;
  }, [isFocused, refreshFeed]);

  useEffect(() => {
    const caption = route.params?.composerCaption;
    if (typeof caption !== 'string') return;
    setComposerSeed({ caption, nonce: Date.now() });
    (navigation as any).setParams({ composerCaption: undefined });
  }, [navigation, route.params?.composerCaption]);

  // A link to a story (lib/appLinks.ts).
  useEffect(() => {
    const storyId = route.params?.storyId;
    if (typeof storyId !== 'string') return;
    setStoryToOpen({ storyId, at: Date.now() });
    (navigation as any).setParams({ storyId: undefined });
  }, [navigation, route.params?.storyId]);

  useEffect(() => {
    if (!showNewPostsNotification) return;
    const timeout = setTimeout(() => {
      setShowNewPostsNotification(false);
    }, 5000);
    return () => clearTimeout(timeout);
  }, [showNewPostsNotification]);

  const handleLoadMore = useCallback(() => {
    if (
      !loadingMore &&
      hasMore &&
      !error &&
      feedLoaded &&
      !refreshing &&
      !refreshInFlightRef.current
    ) {
      loadMore();
    }
  }, [loadingMore, hasMore, error, feedLoaded, refreshing, loadMore]);

  const handlePostCreated = useCallback((post: any) => {
    setPosts((prev: any[]) => dedupePosts([post, ...prev]));
    CacheManager.prependCachedPost(post);
  }, []);

  // A post made outside this page, from the share sheet of another app.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('post:created', handlePostCreated);
    return () => sub.remove();
  }, [handlePostCreated]);

  const handleOpenComposer = useCallback((caption: string) => {
    setComposerSeed({ caption, nonce: Date.now() });
  }, []);

  const handlePostDeleted = useCallback((postId: string) => {
    setPosts((prev: any[]) => prev.filter(post => post._id !== postId));
    CacheManager.removeCachedPost(postId);
  }, []);

  const handlePostUpdated = useCallback((updatedPost: any) => {
    if (!updatedPost?._id) return;
    setPosts((prev: any[]) => mergeUpdatedPost(prev, updatedPost));
    CacheManager.updateCachedPost(updatedPost);
  }, []);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      POST_UPDATED_EVENT,
      handlePostUpdated,
    );
    return () => sub.remove();
  }, [handlePostUpdated]);

  const renderPost = useCallback(
    ({ item }: { item: any }) => (
      <Post
        data={item}
        onPostDeleted={handlePostDeleted}
        onPostUpdated={handlePostUpdated}
      />
    ),
    [handlePostDeleted, handlePostUpdated],
  );

  const keyExtractor = useCallback(
    (item: any, idx: number) => item._id || idx.toString(),
    [],
  );

  const backgroundColor = themeColors.background.primary;
  const textColor = themeColors.text.primary;
  const borderColor = glassHairline(themeColors);
  const mutedText = themeColors.text.secondary;

  const listHeaderComponent = useMemo(
    () => (
      <View>
        <CreatePost
          onPostCreated={handlePostCreated}
          seedCaption={composerSeed.caption}
          seedNonce={composerSeed.nonce}
        />
        {showNewPostsNotification && (
          <View
            style={{
              marginHorizontal: 0,
              marginBottom: 10,
              paddingHorizontal: 14,
              paddingVertical: 12,
              borderRadius: 12,
              backgroundColor: feed.postAccentSoft,
              borderWidth: 1,
              borderColor: themeColors.primary + '59',
              flexDirection: 'row',
              alignItems: 'center',
            }}
          >
            <Text
              style={{
                flex: 1,
                color: feed.postText,
                fontSize: 14,
                fontWeight: '600',
              }}
            >
              🆕 New Posts! {newPostsCount} new{' '}
              {newPostsCount === 1 ? 'post' : 'posts'} available
            </Text>
            <TouchableOpacity
              onPress={() => setShowNewPostsNotification(false)}
              hitSlop={8}
            >
              <Icon name="close" size={18} color={feed.postTextMuted} />
            </TouchableOpacity>
          </View>
        )}
        <StorySlider refreshKey={storiesRefreshKey} open={storyToOpen} />
        <FeedTopicsPrompt visible={feedLoaded && coldStart} />
        <FeedBoostCards
          feedLoaded={feedLoaded}
          postCount={uniquePosts.length}
          onPostPrompt={handleOpenComposer}
        />
      </View>
    ),
    [
      handlePostCreated,
      composerSeed.caption,
      composerSeed.nonce,
      storiesRefreshKey,
      storyToOpen,
      showNewPostsNotification,
      newPostsCount,
      feedLoaded,
      coldStart,
      uniquePosts.length,
      handleOpenComposer,
      feed,
      themeColors.primary,
    ],
  );

  const listEmptyComponent = useMemo(() => {
    if (!feedLoaded) {
      return <PostSkeleton count={3} />;
    }
    if (error) {
      return (
        <View
          style={{ alignItems: 'center', marginTop: 40, paddingHorizontal: 24 }}
        >
          <Text
            style={{
              color: themeColors.status.error,
              fontSize: 16,
              textAlign: 'center',
              marginBottom: 16,
            }}
          >
            {error}
          </Text>
          <Text style={{ color: textColor, fontSize: 14, textAlign: 'center' }}>
            Pull down to refresh
          </Text>
        </View>
      );
    }
    return (
      <View
        style={{
          alignItems: 'center',
          paddingVertical: 40,
          paddingHorizontal: 24,
        }}
      >
        <Text
          style={{
            color: textColor,
            fontSize: 18,
            fontWeight: '700',
            marginBottom: 8,
          }}
        >
          Your feed is waiting
        </Text>
        <Text
          style={{
            color: mutedText,
            fontSize: 14,
            textAlign: 'center',
            lineHeight: 20,
          }}
        >
          Post something, add a connect, or answer today's question above.
        </Text>
      </View>
    );
  }, [feedLoaded, error, themeColors, textColor, mutedText]);

  const listFooterComponent = useMemo(
    () =>
      // Only while the next page is loading. Shown whenever there was more to
      // load, its shimmer (about twenty animated bones) ran for the whole
      // session, also under the chat and the other tabs.
      loadingMore && uniquePosts.length > 0 ? <PostSkeleton count={1} /> : null,
    [loadingMore, uniquePosts.length],
  );

  if (debugMode) {
    return (
      <View style={{ flex: 1, backgroundColor }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: 16,
            borderBottomWidth: 1,
            borderBottomColor: borderColor,
          }}
        >
          <Text style={{ color: textColor, fontSize: 18, fontWeight: 'bold' }}>
            Debug Mode
          </Text>
          <TouchableOpacity
            onPress={() => setDebugMode(false)}
            style={{ padding: 8 }}
          >
            <Icon name="close" size={24} color={textColor} />
          </TouchableOpacity>
        </View>
        <DebugInfo
          user={null}
          isLoading={!feedLoaded}
          isDarkMode={isDarkMode}
          posts={uniquePosts}
          profile={myProfile}
        />
      </View>
    );
  }

  return (
    <GlassBackground>
      <FlatList
        ref={listRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={uniquePosts}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeaderComponent}
        renderItem={renderPost}
        ListEmptyComponent={listEmptyComponent}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.2}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={SEEN_VIEWABILITY}
        ListFooterComponent={listFooterComponent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[themeColors.primary]}
            tintColor={themeColors.primary}
            progressViewOffset={headerInset}
          />
        }
        style={styles.transparent}
        scrollIndicatorInsets={{ top: headerInset }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: headerInset,
          paddingBottom: 100,
          // The one side margin of the feed: header, tab bar and cards line up.
          paddingHorizontal: GLASS_SIZE.tabBarSide,
        }}
        initialNumToRender={INITIAL_POSTS_TO_RENDER}
        maxToRenderPerBatch={MAX_BATCH_SIZE}
        windowSize={savingData ? SAVING_WINDOW_SIZE : LIST_WINDOW_SIZE}
        removeClippedSubviews
        updateCellsBatchingPeriod={50}
      />
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  transparent: { backgroundColor: 'transparent' },
});

export default Home;
