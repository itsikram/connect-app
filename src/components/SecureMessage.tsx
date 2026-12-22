// Vanishing secure messages (server: utils/secureMessages.js).
// A secure message arrives as a placeholder (messageType "secure"); its
// content is fetched once, by the receiver, from POST /message/secure/open
// and only ever lives in the viewer's state — never in the message list,
// Redux or AsyncStorage. Opening one first asks for the phone's own lock
// (fingerprint, face, PIN...), so someone holding an unlocked phone with the
// chat open still can't read it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useKeepAwake } from 'expo-keep-awake';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal from './SystemBarsModal';
import ProfileImage from './ProfileImage';
import { useTheme } from '../contexts/ThemeContext';
import api from '../lib/api';
import {
  authenticateWithDevice,
  explainDeviceAuthFailure,
} from '../lib/deviceSecurity';
import { bubbleCardMaxWidth } from '../lib/chatBubbleWidth';
import { formatReadTime, secureReadMs } from '../lib/secureReadTime';

// Reading two secure messages back to back needs one unlock.
const UNLOCK_REUSE_MS = 30 * 1000;

export const SECURE_MESSAGE_TYPE = 'secure';
export const SECURE_PLACEHOLDER = '🔒 Secure message';

export type SecureState = 'sealed' | 'opened' | 'expired';

export interface SecureInfo {
  state?: SecureState;
  expiresAt?: string | null;
  openedAt?: string | null;
}

export interface SecureContent {
  text: string;
  attachment: string;
  kind?: string;
}

export const isSecureMessage = (msg: any): boolean =>
  msg?.messageType === SECURE_MESSAGE_TYPE;

export const secureStateOf = (msg: any): SecureState => {
  const secure: SecureInfo = msg?.secure || {};
  if (secure.state === 'opened' || secure.openedAt) return 'opened';
  if (secure.state === 'expired') return 'expired';
  const expiresAt = secure.expiresAt ? new Date(secure.expiresAt).getTime() : 0;
  if (expiresAt && expiresAt <= Date.now()) return 'expired';
  return 'sealed';
};

const timeLeftLabel = (expiresAt?: string | null) => {
  const ms = new Date(expiresAt || 0).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return `Expires in ${hours}h`;
  return `Expires in ${Math.max(1, Math.floor(ms / 60000))}m`;
};

// A photo that takes longer than this to load counts as failed.
const PHOTO_LOAD_LIMIT_MS = 30 * 1000;
const TICK_MS = 200;
// From here on the countdown turns amber.
const LAST_CALL_MS = 5000;
// Short messages are shown in larger type.
const SHORT_TEXT = 80;

const RING_SIZE = 44;
const RING_RADIUS = 20;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const isImageUrl = (url: string) =>
  /\.(png|jpe?g|gif|webp|heic|heif|bmp)(\?|$)|\/image\/upload\//i.test(
    String(url || ''),
  );

/**
 * Full-screen one-time viewer. It stays open for as long as the message takes
 * to read (secureReadMs); the time a photo needs to load doesn't count.
 */
export function SecureMessageViewer({
  content,
  senderName,
  senderPic,
  onClose,
}: {
  content: SecureContent;
  senderName?: string;
  senderPic?: string | null;
  onClose: () => void;
}) {
  const { colors, isDarkMode } = useTheme();
  const { text, attachment } = content;
  const photo = attachment && isImageUrl(attachment) ? attachment : '';

  const [total] = useState(() => secureReadMs(content));
  const [leftMs, setLeftMs] = useState(total);
  const [photoState, setPhotoState] = useState<'loading' | 'ready' | 'failed'>(
    photo ? 'loading' : 'ready',
  );
  const loading = photoState === 'loading';
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Leaving the app ends the view (below), so a long message must not let the
  // screen switch itself off half-way through.
  useKeepAwake('secure-message', { suppressDeactivateWarnings: true });

  useEffect(() => {
    let last = Date.now();
    let read = 0;
    let waited = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      const step = Math.max(0, now - last);
      last = now;
      if (loadingRef.current) {
        waited += step;
        if (waited >= PHOTO_LOAD_LIMIT_MS) {
          waited = 0;
          setPhotoState('failed');
        }
        return;
      }
      read += step;
      setLeftMs(Math.max(0, total - read));
      if (read >= total) {
        clearInterval(timer);
        closeRef.current();
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [total]);

  // Leaving the app (app switcher, notifications shade, screen recorder
  // prompt) ends the view: the content is gone for good.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') closeRef.current();
    });
    return () => sub.remove();
  }, []);

  const card = colors.surface.primary;
  const fill = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
  const line = isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
  const ink = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };
  const lastCall = !loading && leftMs <= LAST_CALL_MS;
  const ring = lastCall ? (isDarkMode ? '#ffb84d' : '#b45309') : colors.primary;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View
          style={[styles.card, { backgroundColor: card, borderColor: line }]}
          accessibilityViewIsModal
        >
          <View style={styles.head}>
            <View>
              <ProfileImage
                uri={senderPic}
                pixelSize={96}
                style={[styles.avatar, { backgroundColor: fill }]}
              />
              <View
                style={[
                  styles.avatarLock,
                  { backgroundColor: colors.primary, borderColor: card },
                ]}
              >
                <Icon name="lock" size={10} color={colors.onPrimary} />
              </View>
            </View>
            <View style={styles.who}>
              <Text style={[styles.name, ink]} numberOfLines={1}>
                {senderName || 'Secure message'}
              </Text>
              {senderName ? (
                <Text style={[styles.kind, muted]}>Secure message</Text>
              ) : null}
            </View>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            persistentScrollbar
            indicatorStyle={isDarkMode ? 'white' : 'black'}
          >
            {photo ? (
              <View style={[styles.photo, { backgroundColor: fill }]}>
                {photoState === 'failed' ? (
                  <>
                    <Text style={[styles.photoText, muted]}>
                      The photo didn't load.
                    </Text>
                    <TouchableOpacity
                      onPress={() => setPhotoState('loading')}
                      style={[styles.retry, { borderColor: line }]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.retryText, ink]}>Try again</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <Image
                    source={{ uri: photo }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="contain"
                    accessibilityLabel="Secure photo"
                    onLoad={() => setPhotoState('ready')}
                    onError={() => setPhotoState('failed')}
                  />
                )}
                {loading ? <ActivityIndicator color={colors.primary} /> : null}
              </View>
            ) : null}
            {attachment && !photo ? (
              <View style={[styles.file, { backgroundColor: fill }]}>
                <Icon
                  name="insert-drive-file"
                  size={18}
                  color={colors.primary}
                />
                <Text style={[styles.fileText, ink]}>Attachment</Text>
              </View>
            ) : null}
            {text ? (
              <Text
                style={[
                  styles.text,
                  ink,
                  !attachment && text.length <= SHORT_TEXT && styles.shortText,
                  attachment ? styles.caption : null,
                ]}
                selectable={false}
              >
                {text}
              </Text>
            ) : null}
          </ScrollView>

          <View style={[styles.foot, { borderTopColor: line }]}>
            <View
              style={styles.ring}
              accessible
              accessibilityRole="timer"
              accessibilityLabel={`${formatReadTime(leftMs)} left to read`}
            >
              <Svg
                width={RING_SIZE}
                height={RING_SIZE}
                style={styles.ringTrack}
              >
                <Circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  stroke={fill}
                  strokeWidth={3}
                  fill="none"
                />
                <Circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  stroke={ring}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeDasharray={RING_LENGTH}
                  strokeDashoffset={RING_LENGTH * (1 - leftMs / total)}
                  fill="none"
                />
              </Svg>
              <Text style={[styles.ringText, ink]} maxFontSizeMultiplier={1.2}>
                {formatReadTime(leftMs)}
              </Text>
            </View>
            <Text style={[styles.note, muted]}>
              {loading
                ? 'Time starts when the photo loads'
                : 'You can only open this once'}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.done, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Text style={[styles.doneText, { color: colors.onPrimary }]}>
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function SecureMessageBubble({
  msg,
  isMine,
  senderName,
  senderPic,
  textColor,
  metaColor,
  accentColor,
  onStateChange,
}: {
  msg: any;
  isMine: boolean;
  senderName?: string;
  senderPic?: string | null;
  textColor: string;
  metaColor: string;
  accentColor: string;
  onStateChange?: (
    messageId: string,
    state: SecureState,
    openedAt?: string | null,
  ) => void;
}) {
  const { width: screenWidth } = useWindowDimensions();
  const [opening, setOpening] = useState(false);
  const [content, setContent] = useState<SecureContent | null>(null);
  const [, setTick] = useState(0);
  const state = secureStateOf(msg);

  useEffect(() => {
    if (state !== 'sealed') return undefined;
    const timer = setInterval(() => setTick(n => n + 1), 60000);
    return () => clearInterval(timer);
  }, [state]);

  const markState = useCallback(
    (next: SecureState, openedAt: string | null = null) =>
      onStateChange?.(String(msg._id), next, openedAt),
    [msg._id, onStateChange],
  );

  const canOpen = !isMine && state === 'sealed' && !msg.isOptimistic;

  const open = async () => {
    if (!canOpen || opening) return;
    setOpening(true);
    try {
      // The content is handed out once; unlock before asking for it so a
      // cancelled prompt doesn't use the message up.
      const unlock = await authenticateWithDevice(
        'Unlock to view secure message',
        { reuseWithinMs: UNLOCK_REUSE_MS },
      );
      if (!unlock.ok) {
        explainDeviceAuthFailure('Secure message', unlock);
        return;
      }
      const { data } = await api.post('/message/secure/open', {
        messageId: msg._id,
      });
      setContent({
        text: String(data?.content?.text || ''),
        attachment: String(data?.content?.attachment || ''),
        kind: data?.content?.kind,
      });
    } catch (error: any) {
      const serverState = error?.response?.data?.state;
      if (serverState === 'opened' || serverState === 'expired') {
        markState(serverState);
      }
      Alert.alert(
        'Secure message',
        error?.response?.data?.message ||
          "Couldn't open this secure message.",
      );
    } finally {
      setOpening(false);
    }
  };

  const closeViewer = () => {
    setContent(null);
    markState('opened', new Date().toISOString());
  };

  let icon = 'lock';
  let detail = '';
  if (msg.isOptimistic) {
    detail = msg.sendFailed ? 'Not sent' : 'Sending securely…';
  } else if (state === 'opened') {
    icon = 'lock-open';
    detail = isMine ? 'Opened' : 'Opened · this message has vanished';
  } else if (state === 'expired') {
    icon = 'hourglass-empty';
    detail = isMine ? 'Expired before it was opened' : 'Expired';
  } else if (isMine) {
    detail = `Not opened yet · ${
      timeLeftLabel(msg.secure?.expiresAt) || "vanishes after it's read"
    }`;
  } else {
    const left = timeLeftLabel(msg.secure?.expiresAt);
    detail = `Vanishes after reading${left ? ` · ${left}` : ''}`;
  }

  const dim = state !== 'sealed';

  return (
    <>
      <Pressable
        onPress={canOpen ? open : undefined}
        disabled={!canOpen || opening}
        accessibilityRole={canOpen ? 'button' : 'text'}
        accessibilityLabel={
          canOpen
            ? 'Unlock and open secure message'
            : `Secure message, ${detail}`
        }
        style={[styles.bubble, { maxWidth: bubbleCardMaxWidth(screenWidth) }]}
      >
        <View
          style={[
            styles.bubbleIcon,
            {
              backgroundColor: dim
                ? 'rgba(255,255,255,0.08)'
                : `${accentColor}33`,
            },
          ]}
        >
          {opening ? (
            <ActivityIndicator size="small" color={accentColor} />
          ) : (
            <Icon name={icon} size={18} color={dim ? metaColor : accentColor} />
          )}
        </View>
        <View style={styles.bubbleCopy}>
          <Text style={[styles.bubbleTitle, { color: textColor }]}>
            Secure message
          </Text>
          <Text style={[styles.bubbleDetail, { color: metaColor }]}>
            {detail}
          </Text>
        </View>
        {canOpen ? (
          <View style={[styles.cta, { backgroundColor: accentColor }]}>
            <Icon name="fingerprint" size={14} color="#0b1220" />
            <Text style={styles.ctaText}>View</Text>
          </View>
        ) : null}
      </Pressable>
      {content ? (
        <SecureMessageViewer
          content={content}
          senderName={senderName}
          senderPic={senderPic}
          onClose={closeViewer}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 210,
    paddingVertical: 2,
  },
  bubbleIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  bubbleCopy: { flexShrink: 1, flexGrow: 1 },
  bubbleTitle: { fontSize: 14, fontWeight: '700' },
  bubbleDetail: { fontSize: 12, marginTop: 1 },
  cta: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ctaText: { color: '#0b1220', fontSize: 12, fontWeight: '800' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4,8,10,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 12,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarLock: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  who: { flex: 1, marginLeft: 12 },
  name: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  kind: { fontSize: 13, lineHeight: 18 },
  // Shrinks for a long message, so the header and Done stay on screen.
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: {
    minHeight: 120,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
  },
  photo: {
    height: 320,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoText: { fontSize: 14 },
  retry: {
    marginTop: 12,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  retryText: { fontSize: 14, fontWeight: '600' },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
  },
  fileText: { marginLeft: 10, fontSize: 15, fontWeight: '600' },
  text: { fontSize: 17, lineHeight: 27 },
  shortText: { fontSize: 22, lineHeight: 32 },
  caption: { marginTop: 16 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  ring: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Starts at the top instead of at 3 o'clock.
  ringTrack: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  ringText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { flex: 1, marginHorizontal: 12, fontSize: 13, lineHeight: 18 },
  done: {
    minHeight: 44,
    paddingHorizontal: 24,
    borderRadius: 14,
    justifyContent: 'center',
  },
  doneText: { fontSize: 15, fontWeight: '600' },
});
