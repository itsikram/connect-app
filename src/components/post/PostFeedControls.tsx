import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal from '../SystemBarsModal';
import api from '../../lib/api';
import CacheManager from '../../utils/cacheManager';
import { useTheme } from '../../contexts/ThemeContext';
import { useModernToast } from '../../contexts/ModernToastContext';
import { useFeedTokens } from '../../theme/feedTokens';
import { GLASS_RADIUS, GLASS_SIZE } from '../../theme/glass';
import GlassSheetFill, { useGlassFillColor } from '../glass/GlassSheetFill';

// What a person can tell the feed about one post, and what the feed tells
// them back: the short reason on a suggested post, "Show more / fewer like
// this", "Snooze", "Why am I seeing this?" and "Report".
//
// The same controls work for a video of the Videos screen (`video: true`):
// the server keeps those choices apart from the ones for posts, and snoozing
// a person hides both their posts and their videos.
//
// The server sends `post.feedContext` with every home feed post and video:
//   reason  { kind, label } | null   the line under the author's name
//   why     [{ kind, text }]         the list behind "Why am I seeing this?"

type Reason = { kind?: string; label?: string } | null | undefined;
type WhyLine = { kind: string; text: string };
export type FeedState = null | 'hidden' | 'snoozed' | 'reported';

const REASON_ICONS: Record<string, string> = {
  social: 'people',
  topic: 'star',
  know: 'person-add',
  popular: 'local-fire-department',
  suggested: 'explore',
};

const WHY_ICONS: Record<string, string> = {
  relation: 'people',
  interact: 'forum',
  topic: 'star',
  social: 'favorite',
  popular: 'local-fire-department',
  new: 'schedule',
  profile: 'place',
  resurfaced: 'mode-comment',
  suggested: 'explore',
};

/** The same reasons the website offers; the server accepts only these. */
export const REPORT_REASONS = [
  'Spam',
  'Harassment or bullying',
  'Hate speech',
  'Violence or dangerous acts',
  'Nudity or sexual content',
  'False information',
  'Impersonation',
  'Scam or fraud',
  'Other',
];

const FAILED = 'Check your connection and try again.';

const firstName = (author: any) =>
  String(author?.fullName || author?.displayName || '').trim().split(/\s+/)[0] || 'this person';

const sendFeedback = (body: Record<string, unknown>) => api.post('/feed/feedback', body);

// Cards leave the screen and come back while scrolling. What a person did to
// a post is remembered here, so its note (and Undo) is still there.
const remembered = new Map<string, { state: Exclude<FeedState, null>; hiddenFirst: boolean }>();

/** For tests: forget every hidden, snoozed and reported post. */
export const resetPostFeedMemory = () => remembered.clear();

/**
 * Feed controls for one post card.
 *
 *   const feed = usePostFeed(post, { onMenuClose, viewerId });
 *   <FeedReasonLine reason={post.feedContext?.reason} />   under the post time
 *   <FeedMenuItems feed={feed} post={post} />              in the post's menu
 *   <FeedHiddenCard feed={feed} post={post} />             instead of the card when feed.state is set
 *   <FeedSheets feed={feed} post={post} />                 "why" and "report" sheets
 *
 * `video: true` when `post` is a video of the Videos screen. `onForget(id)`
 * then runs once it is hidden or its author snoozed, for the screen to take
 * it out of its list (posts leave the remembered home feed by themselves).
 */
export const usePostFeed = (
  post: any,
  {
    onMenuClose,
    viewerId,
    video = false,
    onForget,
  }: {
    onMenuClose?: () => void;
    viewerId?: string;
    video?: boolean;
    onForget?: (id: string) => void;
  } = {},
) => {
  const postId = post?._id;
  const authorId = post?.author?._id;
  const noun: 'post' | 'video' = video ? 'video' : 'post';
  // What the server is told this is: { postId } or { watchId }.
  const idField = video ? 'watchId' : 'postId';
  const memoryKey = postId ? `${viewerId || ''}:${video ? 'w:' : ''}${postId}` : '';
  const [state, setShownState] = useState<FeedState>(
    () => remembered.get(memoryKey)?.state ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | 'why' | 'report'>(null);
  // A snooze started from a hidden card goes back to that card when undone.
  const hiddenFirst = useRef(remembered.get(memoryKey)?.hiddenFirst ?? false);
  const { showToast } = useModernToast();

  const setState = useCallback(
    (next: FeedState) => {
      if (memoryKey) {
        if (next) remembered.set(memoryKey, { state: next, hiddenFirst: hiddenFirst.current });
        else remembered.delete(memoryKey);
      }
      setShownState(next);
    },
    [memoryKey],
  );

  const run = useCallback(
    async (body: Record<string, unknown>, next: FeedState, back: FeedState) => {
      setState(next);
      setBusy(true);
      try {
        const res = await sendFeedback(body);
        if (res?.status !== 200) throw new Error('Unexpected response');
        return true;
      } catch (error: any) {
        setState(back);
        showToast({
          type: 'error',
          title: "That didn't work",
          message: error?.response?.data?.message || FAILED,
        });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [setState, showToast],
  );

  const forget = useCallback(() => {
    if (onForget) {
      onForget(postId);
      return;
    }
    // So the post is not painted from the remembered feed on the next visit.
    if (!video) void CacheManager.removeCachedPost?.(postId);
  }, [onForget, postId, video]);

  const hide = useCallback(async () => {
    if (!postId) return;
    onMenuClose?.();
    setSheet(null);
    hiddenFirst.current = true;
    if (await run({ [idField]: postId, action: 'hide' }, 'hidden', null)) forget();
  }, [forget, idField, onMenuClose, postId, run]);

  const snooze = useCallback(async () => {
    if (!postId) return;
    onMenuClose?.();
    setSheet(null);
    if (!state) hiddenFirst.current = false;
    if (await run({ [idField]: postId, action: 'snooze' }, 'snoozed', state)) forget();
  }, [forget, idField, onMenuClose, postId, run, state]);

  const undo = useCallback(async () => {
    if (state === 'snoozed') {
      await run({ action: 'unsnooze', authorId }, hiddenFirst.current ? 'hidden' : null, 'snoozed');
      return;
    }
    hiddenFirst.current = false;
    await run({ [idField]: postId, action: 'undo' }, null, 'hidden');
  }, [authorId, idField, postId, run, state]);

  const showMore = useCallback(async () => {
    if (!postId) return;
    onMenuClose?.();
    try {
      await sendFeedback({ [idField]: postId, action: 'more' });
      showToast({ type: 'success', title: 'Got it', message: `You'll see more ${noun}s like this.` });
    } catch (error: any) {
      showToast({
        type: 'error',
        title: "That didn't work",
        message: error?.response?.data?.message || FAILED,
      });
    }
  }, [idField, noun, onMenuClose, postId, showToast]);

  const report = useCallback(
    async (reason: string) => {
      if (!postId || busy) return;
      setBusy(true);
      try {
        await api.post('/report/post', { postId, reason, details: '' });
        setSheet(null);
        setState('reported');
        forget();
      } catch (error: any) {
        showToast({
          type: 'error',
          title: 'Could not report this post',
          message: error?.response?.data?.message || FAILED,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, forget, postId, setState, showToast],
  );

  const open = useCallback(
    (which: 'why' | 'report') => {
      onMenuClose?.();
      setSheet(which);
    },
    [onMenuClose],
  );
  const closeSheet = useCallback(() => setSheet(null), []);

  return { state, busy, sheet, noun, hide, snooze, undo, showMore, report, open, closeSheet };
};

export type PostFeed = ReturnType<typeof usePostFeed>;

/** "Because you like posts about sports", under the time of a suggested post. */
export const FeedReasonLine = ({ reason }: { reason: Reason }) => {
  const feed = useFeedTokens();
  if (!reason?.label) return null;
  return (
    <View style={styles.reason} accessibilityRole="text" accessibilityLabel={reason.label}>
      <Icon
        name={REASON_ICONS[reason.kind || ''] || REASON_ICONS.suggested}
        size={13}
        color={feed.postAccent}
      />
      <Text style={[styles.reasonText, { color: feed.postTextMuted }]} numberOfLines={2}>
        {reason.label}
      </Text>
    </View>
  );
};

export const FeedMenuRow = ({
  icon,
  title,
  subtitle,
  onPress,
  danger,
  last,
}: {
  icon: string;
  title: string;
  subtitle: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) => {
  const { colors } = useTheme();
  const feed = useFeedTokens();
  const tint = danger ? colors.status.error : colors.primary;
  return (
    <TouchableOpacity
      style={[styles.row, { borderBottomColor: feed.postBorder }, last && styles.rowLast]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
    >
      <View style={[styles.rowIcon, { backgroundColor: tint + '15' }]}>
        <Icon name={icon} size={20} color={tint} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: danger ? tint : feed.postText }]}>{title}</Text>
        <Text style={[styles.rowSubtitle, { color: danger ? tint + '99' : feed.postTextMuted }]}>
          {subtitle}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color={danger ? tint : feed.postTextMuted} />
    </TouchableOpacity>
  );
};

/**
 * The menu rows of someone else's post or video. A video is reported through
 * `onReport` (the report sheet of components/report/useReport).
 */
export const FeedMenuItems = ({
  feed,
  post,
  onReport,
}: {
  feed: PostFeed;
  post: any;
  onReport?: () => void;
}) => {
  const name = firstName(post?.author);
  const { noun } = feed;
  const isVideo = noun === 'video';
  const hasWhy = Boolean(post?.feedContext);
  const canReport = !isVideo || Boolean(onReport);
  return (
    <>
      <FeedMenuRow
        icon="thumb-up-off-alt"
        title="Show more like this"
        subtitle={`More ${noun}s like this one in your feed`}
        onPress={feed.showMore}
      />
      <FeedMenuRow
        icon="visibility-off"
        title="Show fewer like this"
        subtitle={`Hide this ${noun} and see fewer like it`}
        onPress={feed.hide}
      />
      <FeedMenuRow
        icon="notifications-paused"
        title={`Snooze ${name} for 30 days`}
        subtitle={isVideo ? 'Take a break from their posts and videos' : 'Take a break from their posts'}
        onPress={feed.snooze}
        last={!canReport && !hasWhy}
      />
      {hasWhy ? (
        <FeedMenuRow
          icon="help-outline"
          title="Why am I seeing this?"
          subtitle={`What put this ${noun} in your feed`}
          onPress={() => feed.open('why')}
          last={!canReport}
        />
      ) : null}
      {canReport ? (
        <FeedMenuRow
          icon="flag"
          title={`Report ${noun}`}
          subtitle="Tell us what is wrong with it"
          onPress={onReport || (() => feed.open('report'))}
          danger
          last
        />
      ) : null}
    </>
  );
};

const HIDDEN_TEXT: Record<Exclude<FeedState, null>, { icon: string; title: string }> = {
  hidden: { icon: 'visibility-off', title: 'Post hidden' },
  snoozed: { icon: 'notifications-paused', title: 'Snoozed for 30 days' },
  reported: { icon: 'flag', title: 'Thanks for telling us' },
};

/** What takes the card's place once a post is hidden, snoozed or reported. */
export const FeedHiddenCard = ({ feed, post }: { feed: PostFeed; post: any }) => {
  const { colors } = useTheme();
  const tokens = useFeedTokens();
  if (!feed.state) return null;
  const name = firstName(post?.author);
  const { icon, title } = HIDDEN_TEXT[feed.state];
  const body =
    feed.state === 'snoozed'
      ? `You won't see posts from ${name} in your feed until then.`
      : feed.state === 'reported'
        ? "We received your report. You won't see this post again."
        : "You'll see fewer posts like this.";
  return (
    <View
      style={[styles.hidden, { backgroundColor: tokens.postBg, borderColor: tokens.postBorder }]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.hiddenHead}>
        <Icon name={icon} size={20} color={tokens.postTextMuted} />
        <View style={styles.hiddenText}>
          <Text style={[styles.hiddenTitle, { color: tokens.postText }]}>{title}</Text>
          <Text style={[styles.hiddenBody, { color: tokens.postTextMuted }]}>{body}</Text>
        </View>
      </View>
      {feed.state === 'reported' ? null : (
        <View style={styles.hiddenActions}>
          <TouchableOpacity
            style={[styles.pill, { backgroundColor: tokens.postAccentSoft }]}
            onPress={feed.undo}
            disabled={feed.busy}
            accessibilityRole="button"
            accessibilityLabel="Undo"
            accessibilityState={{ disabled: feed.busy }}
          >
            <Text style={[styles.pillText, { color: colors.primary }]}>Undo</Text>
          </TouchableOpacity>
          {feed.state === 'hidden' ? (
            <TouchableOpacity
              style={[styles.pill, { backgroundColor: tokens.chipBg }]}
              onPress={feed.snooze}
              disabled={feed.busy}
              accessibilityRole="button"
              accessibilityLabel={`Snooze ${name} for 30 days`}
              accessibilityState={{ disabled: feed.busy }}
            >
              <Text style={[styles.pillText, { color: tokens.postText }]}>
                Snooze {name} for 30 days
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );
};

export const FeedSheet = ({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) => {
  const tokens = useFeedTokens();
  const sheetBg = useGlassFillColor(tokens.postBg);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.overlay} onPress={onClose} activeOpacity={1}>
        {/* Taps inside the sheet stay in the sheet. */}
        <TouchableOpacity
          activeOpacity={1}
          style={[styles.sheet, { backgroundColor: sheetBg, borderColor: tokens.postBorder }]}
        >
          <GlassSheetFill />
          <View style={[styles.handle, { backgroundColor: tokens.postBorder }]} />
          <View style={styles.sheetHead}>
            <Text style={[styles.sheetTitle, { color: tokens.postText }]} accessibilityRole="header">
              {title}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Icon name="close" size={22} color={tokens.postTextMuted} />
            </TouchableOpacity>
          </View>
          {children}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
};

/** The reasons to choose from in a report sheet. */
export const ReportReasonList = ({
  busy,
  onPick,
}: {
  busy: boolean;
  onPick: (reason: string) => void;
}) => {
  const tokens = useFeedTokens();
  return (
    <ScrollView style={styles.reasons}>
      {REPORT_REASONS.map((reason, index) => (
        <TouchableOpacity
          key={reason}
          style={[
            styles.reasonRow,
            { borderBottomColor: tokens.postBorder },
            index === REPORT_REASONS.length - 1 && styles.rowLast,
          ]}
          onPress={() => onPick(reason)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={reason}
        >
          <Text style={[styles.reasonRowText, { color: tokens.postText }]}>{reason}</Text>
          <Icon name="chevron-right" size={20} color={tokens.postTextMuted} />
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
};

/**
 * The menu rows in a sheet of their own, for a screen whose cards have no
 * menu to put them in (the Videos screen).
 */
export const FeedMenuSheet = ({
  feed,
  post,
  visible,
  onClose,
  onReport,
}: {
  feed: PostFeed;
  post: any;
  visible: boolean;
  onClose: () => void;
  onReport?: () => void;
}) =>
  visible ? (
    <FeedSheet title={feed.noun === 'video' ? 'This video' : 'This post'} onClose={onClose}>
      <FeedMenuItems feed={feed} post={post} onReport={onReport} />
    </FeedSheet>
  ) : null;

/** The "Why am I seeing this?" and "Report post" sheets. */
export const FeedSheets = ({ feed, post }: { feed: PostFeed; post: any }) => {
  const { colors } = useTheme();
  const tokens = useFeedTokens();
  const navigation = useNavigation<any>();
  if (feed.sheet === 'why') {
    const lines: WhyLine[] = Array.isArray(post?.feedContext?.why) ? post.feedContext.why : [];
    return (
      <FeedSheet title={`Why you're seeing this ${feed.noun}`} onClose={feed.closeSheet}>
        <View style={styles.sheetBody}>
          {lines.length ? (
            lines.map(line => (
              <View key={line.kind} style={styles.whyLine}>
                <View style={[styles.whyIcon, { backgroundColor: tokens.postAccentSoft }]}>
                  <Icon name={WHY_ICONS[line.kind] || WHY_ICONS.suggested} size={18} color={colors.primary} />
                </View>
                <Text style={[styles.whyText, { color: tokens.postText }]}>{line.text}</Text>
              </View>
            ))
          ) : (
            <Text style={[styles.note, { color: tokens.postTextMuted }]}>
              This {feed.noun} is from your feed.
            </Text>
          )}
          <Text style={[styles.note, { color: tokens.postTextMuted }]}>
            Your feed puts first the people you are close to, the topics you like and what is new.
            Nobody pays to be shown here.
          </Text>
          <TouchableOpacity
            style={[styles.pill, styles.sheetButton, { backgroundColor: tokens.postAccentSoft }]}
            onPress={() => {
              feed.closeSheet();
              navigation.navigate('Settings', { tab: 'feed' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Feed settings"
          >
            <Text style={[styles.pillText, { color: colors.primary }]}>Feed settings</Text>
          </TouchableOpacity>
        </View>
      </FeedSheet>
    );
  }
  if (feed.sheet === 'report') {
    return (
      <FeedSheet title="Report post" onClose={feed.closeSheet}>
        <Text style={[styles.note, styles.reportNote, { color: tokens.postTextMuted }]}>
          What is wrong with this post? Only our team sees your report.
        </Text>
        <ReportReasonList busy={feed.busy} onPick={(reason) => void feed.report(reason)} />
      </FeedSheet>
    );
  }
  return null;
};

const styles = StyleSheet.create({
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 3,
  },
  reasonText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  rowText: {
    flex: 1,
    justifyContent: 'center',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 20,
    marginBottom: 2,
  },
  rowSubtitle: {
    fontSize: 13,
    lineHeight: 16,
  },
  hidden: {
    marginHorizontal: GLASS_SIZE.tabBarSide,
    marginBottom: 12,
    padding: 14,
    borderRadius: GLASS_RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hiddenHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  hiddenText: {
    flex: 1,
  },
  hiddenTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  hiddenBody: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  hiddenActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  pill: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontSize: 14,
    fontWeight: '600',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxHeight: '80%',
    paddingTop: 8,
    paddingBottom: 30,
    borderTopLeftRadius: GLASS_RADIUS.sheet,
    borderTopRightRadius: GLASS_RADIUS.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginVertical: 8,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  sheetTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    marginRight: 12,
  },
  sheetBody: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  sheetButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  whyLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  whyIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whyText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  note: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  reportNote: {
    paddingHorizontal: 20,
    marginBottom: 4,
  },
  reasons: {
    flexGrow: 0,
  },
  reasonRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  reasonRowText: {
    flex: 1,
    fontSize: 16,
  },
});
