import { screenImage, sizedImage, viewerImage } from '../lib/imageUrl';
import { isSavingData } from '../lib/dataSaver';
import * as DocumentPicker from 'expo-document-picker';
import DriveChatAttachment from '../components/DriveChatAttachment';
import { driveChatFile, loadDriveChatFile } from '../lib/privateChatFiles';
import { uploadChatFile } from '../lib/chatUpload';
import { useViaLan } from '../lib/lan/hooks';
import { keepForNearby } from '../lib/lan/keepForNearby';
import { lan } from '../lib/lan/service';
import { isServerId, mergeLanMessages } from '../lib/lan/store';
import { openLink, trimLink } from '../lib/linkText';
import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
} from 'react';
import {
  View,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Platform,
  ToastAndroid,
  StatusBar,
  Alert,
  Pressable,
  Image,
  ImageBackground,
  Dimensions,
  ScrollView,
  ActivityIndicator,
  Linking,
  AppState,
  Keyboard,
  Animated,
  Easing,
  DeviceEventEmitter,
  type KeyboardEvent,
  type TextInputInstance,
} from 'react-native';
import Modal from '../components/SystemBarsModal';
import { WebView } from 'react-native-webview';
import SwipeToReply from '../components/chat/SwipeToReply';
import MessageAppear from '../components/chat/MessageAppear';
import DayChip from '../components/chat/DayChip';
import {
  dayLabel,
  groupInfo,
  isFileNameCaption,
  messageTime,
  shortTime,
} from '../lib/chatGrouping';
import {
  chatSaveKind,
  chatSaveLabel,
  saveChatAttachment,
} from '../lib/chatAttachmentSave';
import {
  useRoute,
  useNavigation,
  useFocusEffect,
  useIsFocused,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { openWalkieTalkie } from '../lib/walkie';
import { isWalkieActive, onWalkieActiveChange } from '../lib/walkieSession';
import { useMicBusy } from '../lib/micSession';
import Slider from '@react-native-community/slider';
// react-native-permissions replaced with expo-permissions for Expo compatibility
import { Audio } from '../lib/avCompat';
import useComposerLiveTranscribe, {
  requestChatMicPermission,
  restoreChatPlaybackAudioMode,
  setChatRecordingAudioMode,
  stopLiveTranscription,
} from '../hooks/useComposerLiveTranscribe';

// Audio recording functionality uses the local SDK 57 compatibility adapter.
import { useTheme } from '../contexts/ThemeContext';
import SmartReplies from '../components/SmartReplies';
import ChatWallpaperFill from '../components/ChatWallpaperFill';
import { canSuggestReplies } from '../services/smartReplyService';
import {
  ChatBubblesSkeleton,
  ChatComposerSkeleton,
  ChatPageSkeleton,
} from '../components/skeleton/ChatSkeleton';
import { SkeletonBlock } from '../components/skeleton/Skeleton';
import ScreenShareMenuItems from '../components/chat/ScreenShareMenuItems';
import UserPP from '../components/UserPP';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import ProfileImage from '../components/ProfileImage';
import {
  markMessagesAsRead,
  addNewMessage,
  updateUnreadMessageCount,
  removeConversation,
} from '../reducers/chatReducer';
import { updateProfileField } from '../reducers/profileReducer';
import { useSocket } from '../contexts/SocketContext';
import socketService from '../services/socketService';
import moment from 'moment';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import api, { connectAPI } from '../lib/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
// Background TTS service removed for Expo compatibility
import { CameraView, Camera } from 'expo-camera';
import { useSettings } from '../contexts/SettingsContext';
import { translateMessageText } from '../services/messageTranslation';
import { useCallMinimize } from '../contexts/CallMinimizeContext';
import {
  MINIMIZED_CALL_BAR_HEIGHT,
  MINIMIZED_CALL_BAR_TOP_GAP,
} from '../components/MinimizedCallBar';
import { io, Socket } from 'socket.io-client';
import { getExplicitFaceServiceUrl } from '../lib/config';
import { getSocket } from '../socket/socket';
import ExpressionDetector, {
  type DetectedExpression,
} from '../components/ExpressionDetector';
import { createExpressionSharer } from '../lib/expressionSharing';
import { createMoodReactor } from '../lib/moodReactions';
import {
  emitStartAudioCall,
  emitStartVideoCall,
  CALL_EVENTS,
} from '../lib/callEvents';
import { isCallBusy, newCallChannelName } from '../lib/callSession';
import useConnectChatSettings from '../hooks/useConnectChatSettings';
import { isRomanticMessage, QUICK_REACTION_PRESETS } from '../utils/chatThemes';
import ChatSettingsModal from '../components/ChatSettingsModal';
import ConnectSoundSettings from '../components/ConnectSoundSettings';
import EditConnectionModal from '../components/EditConnectionModal';
import SearchModal from '../components/SearchModal';
import LoveEmojiRain from '../components/LoveEmojiRain';
import MoodRainbow from '../components/MoodRainbow';
import { EmojiReact, PopIn } from '../components/post/ReactIcons';
import { firstSeenAt, isFresh, takeOnce } from '../lib/motion';
import { LinearGradient } from 'expo-linear-gradient';
import {
  upsertConfirmedMessage,
  mergeHistoryWithLive,
  isConversationMessage,
  applyMessageEdit,
  canEditMessage,
} from '../utils/optimisticMessage';
import KeyboardSafeView from '../components/KeyboardSafeView';
import {
  playSocketSpeakPayload,
  stopSpokenPlayback,
} from '../lib/speakMessagePlayback';
import {
  createPlayableVoiceSound,
  isAudioAttachmentUrl,
} from '../lib/voiceMessageAudio';
import * as FileSystem from 'expo-file-system/legacy';
import {
  hideTabBarForChat,
  restoreTabBarAfterChat,
} from '../lib/chatScreenChrome';
import {
  compatibleImagePickerOptions,
  normalizeImageAsset,
} from '../utils/imageUpload';
import { messageLinks } from '../lib/messageLinks';
import { gameMessagePreview, gameOfMessage, isGameMessage } from '../lib/gameMessage';
import { gameRoute } from '../lib/games';
import GameInviteCard from '../components/GameInviteCard';
import { canOpenSearch } from '../lib/appLinkSignals';
import { setActiveChat, getActiveChat, dismissChatNotifications } from '../lib/activeChat';
import {
  SecureMessageBubble,
  isSecureMessage,
  SECURE_MESSAGE_TYPE,
  SECURE_PLACEHOLDER,
  SecureInfo,
  SecureState,
} from '../components/SecureMessage';
import CatchUpBanner from '../components/CatchUpBanner';
import {
  CATCH_UP_MIN_UNREAD,
  selectUnreadForCatchUp,
} from '../services/chatCatchUpService';
import { useReport } from '../components/report/useReport';
import {
  CAN_INSET_SHADOW,
  glassFill,
  glassGradient,
  glassHairline,
  glassShadow,
  withAlpha,
} from '../theme/glass';

// Liquid Glass chat (DESIGN.md §4): a bright top rim and a soft sheen over
// the chat theme's own colours on the grouped bubbles; the composer is a
// glass capsule with round glass buttons.
const BUBBLE_RIM = CAN_INSET_SHADOW
  ? 'inset 0px 1px 0px 0px rgba(255, 255, 255, 0.22), inset 0px -1px 0px 0px rgba(255, 255, 255, 0.05)'
  : undefined;
const BUBBLE_SHEEN = glassGradient([
  'rgba(255, 255, 255, 0.10)',
  'rgba(255, 255, 255, 0)',
  'rgba(255, 255, 255, 0)',
]);
const COMPOSER_RIM = CAN_INSET_SHADOW
  ? 'inset 0px 1px 0px 0px rgba(255, 255, 255, 0.24), inset 0px -1px 0px 0px rgba(255, 255, 255, 0.06)'
  : undefined;
// VideoCall and AudioCall components moved to App.tsx for global rendering

interface Message {
  _id: string;
  message: string;
  receiverId: string;
  senderId: string;
  room: string;
  attachment?: string;
  timestamp: Date;
  isSeen: boolean;
  parent?: any | null;
  tempId?: string;
  reacts?: MessageReaction[];
  messageType?: 'text' | 'call' | 'audio' | 'secure' | 'game';
  secure?: SecureInfo;
  duration?: number;
  callType?: 'audio' | 'video';
  callEvent?: 'missed' | 'ended' | 'declined' | 'started';
  isOptimistic?: boolean;
  sendFailed?: boolean;
  isEdited?: boolean;
  editedAt?: string | Date | null;
}

interface MessageReaction {
  profile: string | { _id?: string };
  type: string;
}

const normalizeMessageReactions = (reacts: any[] = []): MessageReaction[] =>
  (Array.isArray(reacts) ? reacts : []).reduce(
    (result: MessageReaction[], reaction: any) => {
      const profile = reaction?.profile || reaction;
      const profileId = String(profile?._id || profile || '');
      if (
        !profileId ||
        result.some(item => reactionProfileId(item) === profileId)
      ) {
        return result;
      }
      result.push({ profile, type: reaction?.type || '👍' });
      return result;
    },
    [],
  );

const reactionProfileId = (reaction: MessageReaction) =>
  String(
    typeof reaction?.profile === 'object'
      ? reaction.profile?._id || ''
      : reaction?.profile || '',
  );

const MESSAGES_PER_PAGE = 20;

/**
 * Draws its child (the message list) again only when `version` changes.
 * The chat screen renders on every keystroke and on every tick of the
 * recording clock; none of that changes a message bubble, and redrawing a
 * hundred of them per keystroke is what made typing lag.
 */
const ChatListGate = React.memo(
  ({ children }: { version: number; children: () => React.ReactElement }) =>
    children(),
  (before, after) => before.version === after.version,
);
// Keep in step with the server limit (utils/messageEdit.js in connect-server).
const MAX_EDIT_LENGTH = 10000;

// Message box: one line by default, grows up to 5 lines, then scrolls.
const COMPOSER_LINE_HEIGHT = 22;
const COMPOSER_PADDING_VERTICAL = 8;
const COMPOSER_MAX_LINES = 5;
const COMPOSER_MAX_HEIGHT =
  COMPOSER_LINE_HEIGHT * COMPOSER_MAX_LINES + COMPOSER_PADDING_VERTICAL * 2;
const NEAR_BOTTOM_PX = 100;
const LOAD_OLDER_SCROLL_PERCENT = 30;

const COMPOSER_INSERT_EMOJIS = [
  ...QUICK_REACTION_PRESETS,
  '😊',
  '😢',
  '🙏',
  '🎉',
  '💯',
  '🌹',
  '🫶',
  '😅',
  '😎',
  '🥺',
];

// Function to validate if a string is a valid image URL
const isValidImageUrl = (url: string): boolean => {
  if (typeof url !== 'string') return false;
  // Basic check for image file extensions
  // file: went from phone to phone over the same Wi-Fi (lib/lan)
  return /^(https?|file):\/\/.+\.(jpg|jpeg|png|gif|bmp|webp|svg)$/i.test(url);
};

const isAudioUrl = (url: string): boolean => isAudioAttachmentUrl(url);

/** The message's text; for an attachment-only message, its link. */
const messageCopyText = (msg: any): string => {
  const text = typeof msg?.message === 'string' ? msg.message.trim() : '';
  if (text) return text;
  const attachment = typeof msg?.attachment === 'string' ? msg.attachment : '';
  return /^https?:\/\//i.test(attachment) ? attachment : '';
};

// expo-camera selects the physical camera through `facing`; it does not expose
// the device object used by the old camera implementation.
const EXPO_CAMERA_DEVICE = { id: 'expo-camera', position: 'front' as const };

const messageTokenPattern =
  /(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})|\b((?:https?:\/\/|www\.)[^\s<>"']+)/giu;

// A message of only emoji (up to five), as typed: a picture, its skin tone and
// joined pictures, or a flag, with spaces between.
const EMOJI_ONLY =
  /^(?:\s*(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|\p{Regional_Indicator}{2})){1,5}\s*$/u;
const EMOJI_POP: [number, { s?: number }][] = [[0, { s: 0.4 }], [0.55, { s: 1.3 }], [0.8, { s: 0.94 }], [1, {}]];

const MessageText = ({
  children,
  style,
  numberOfLines,
  popKey,
}: {
  children: string;
  style: any;
  numberOfLines?: number;
  /** Set for a message that just came or was sent: emoji-only text pops once. */
  popKey?: string;
}) => {
  const value = String(children || '');
  const [pop] = useState(() => !!popKey && EMOJI_ONLY.test(value) && takeOnce(popKey));
  if (pop) {
    return (
      <PopIn frames={EMOJI_POP} ms={420} style={{ alignSelf: 'flex-start' }}>
        <Text style={style} numberOfLines={numberOfLines}>
          {value}
        </Text>
      </PopIn>
    );
  }
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  messageTokenPattern.lastIndex = 0;
  while ((match = messageTokenPattern.exec(value))) {
    const hashtag = match[2];
    if (match.index > lastIndex) parts.push(value.slice(lastIndex, match.index));
    if (match[3]) {
      const link = trimLink(match[3]);
      parts.push(
        <Text
          key={`link-${match.index}`}
          accessibilityRole="link"
          onPress={() => openLink(link)}
          style={[style, { textDecorationLine: 'underline' }]}
        >
          {link}
        </Text>,
      );
      lastIndex = match.index + link.length;
      messageTokenPattern.lastIndex = lastIndex;
      continue;
    }
    if (match[1]) parts.push(match[1]);
    parts.push(
      <Text
        key={`hashtag-${match.index}`}
        accessibilityRole="link"
        onPress={() =>
          DeviceEventEmitter.emit('open-hashtag-search', `#${hashtag}`)
        }
        style={[style, { color: '#12C8EA', textDecorationLine: 'underline' }]}
      >
        #{hashtag}
      </Text>,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.length ? parts : value}
    </Text>
  );
};

const normalizeSpeechText = (value: string) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const mergeCommittedTranscript = (previous = '', incoming = '') => {
  const prev = normalizeSpeechText(previous);
  const next = normalizeSpeechText(incoming);
  if (!prev) return next;
  if (!next) return prev;

  const prevLower = prev.toLowerCase();
  const nextLower = next.toLowerCase();
  if (nextLower === prevLower) return prev;
  if (prevLower.endsWith(nextLower)) return prev;
  if (nextLower.startsWith(prevLower)) {
    const rest = nextLower.slice(prevLower.length).trim();
    if (!rest || rest === prevLower) return prev;
    return next;
  }
  if (prevLower.includes(nextLower)) return prev;

  const prevWords = prev.split(' ');
  const nextWords = next.split(' ');
  const maxOverlap = Math.min(prevWords.length, nextWords.length);
  for (let size = maxOverlap; size > 0; size -= 1) {
    if (
      prevWords.slice(-size).join(' ').toLowerCase() ===
      nextWords.slice(0, size).join(' ').toLowerCase()
    ) {
      return `${prev} ${nextWords.slice(size).join(' ')}`.trim();
    }
  }

  return `${prev} ${next}`.trim();
};

const clampUploadProgress = (value: number | null | undefined) => {
  if (!Number.isFinite(value as number)) return 0;
  return Math.min(100, Math.max(0, Number(value)));
};

const updateUploadProgressState = (
  progressEvent: any,
  setProgress: React.Dispatch<React.SetStateAction<number | null>>,
) => {
  const loaded = Number(progressEvent?.loaded ?? 0);
  const total = Number(progressEvent?.total ?? 0);
  if (loaded <= 0 && total <= 0) return;

  const progress =
    total > 0
      ? clampUploadProgress((loaded / total) * 100)
      : clampUploadProgress(loaded > 0 ? 50 : 0);

  setProgress(prev => {
    const previous = typeof prev === 'number' ? prev : 0;
    return Math.max(previous, progress);
  });
};

const VOICE_MESSAGE_RECORDING: Audio.RecordingOptions = {
  ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

const meteringToLevel = (metering?: number | null) => {
  if (typeof metering !== 'number' || !Number.isFinite(metering)) return 0.12;
  return Math.max(0.08, Math.min(1, (metering + 48) / 48));
};

const getMessageTime = (timestamp: Date | string) => {
  const inputDate = moment(timestamp);
  return inputDate.isValid() ? inputDate.format('DD/MM/YY hh:mm A') : '';
};

const formatHeaderLastSeen = (lastSeenValue?: string | Date | null) => {
  if (!lastSeenValue) return '';
  const lastSeenTimeStamp = moment(lastSeenValue);
  if (!lastSeenTimeStamp.isValid()) return '';
  const diffDays = moment().diff(lastSeenTimeStamp, 'days');
  if (diffDays === 0) return lastSeenTimeStamp.format('hh:mm A');
  if (diffDays > 365) return lastSeenTimeStamp.format('MM/YY hh:mm A');
  return lastSeenTimeStamp.format('DD/MM hh:mm A');
};

const getMessageSnippet = (msg: any) => {
  if (isGameMessage(msg)) return gameMessagePreview(msg);
  const text = String(msg?.message || msg?.body || '').trim();
  if (text) return text;
  if (msg?.messageType === 'call') return msg?.message || 'Call';
  if (msg?.messageType === 'audio' || isAudioUrl(msg?.attachment || ''))
    return 'Voice message';
  const privateFile = driveChatFile(msg?.attachment);
  if (privateFile) return privateFile[2] === 'image' ? 'Photo' : 'Attachment';
  if (typeof msg?.attachment === 'string' && isValidImageUrl(msg.attachment))
    return 'Photo';
  return 'Message';
};

const normalizeChatMessage = (msg: any): Message => {
  if (!msg) return msg;
  return {
    ...msg,
    _id: String(msg._id || msg.tempId || ''),
    timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
    isSeen: Boolean(msg.isSeen),
    isOptimistic: Boolean(msg.isOptimistic),
    sendFailed: Boolean(msg.sendFailed),
  };
};

const toTimestampIso = (value: Date | string | undefined | null) => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

const TypingDots = ({ color }: { color: string }) => {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.35))).current;

  useEffect(() => {
    const loops = dots.map((dot, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 160),
          Animated.timing(dot, {
            toValue: 1,
            duration: 280,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(dot, {
            toValue: 0.35,
            duration: 280,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    loops.forEach(loop => loop.start());
    return () => loops.forEach(loop => loop.stop());
  }, [dots]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {dots.map((dot, index) => (
        <Animated.View
          key={index}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            marginRight: index === 2 ? 0 : 4,
            backgroundColor: color,
            opacity: dot,
          }}
        />
      ))}
    </View>
  );
};

const MessageImage = ({
  uri,
  onPress,
  onLongPress,
}: {
  uri: string;
  onPress: () => void;
  /** Holding the photo opens the message menu (Save photo, Reply…). */
  onLongPress?: (event: any) => void;
}) => {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    'loading',
  );
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    setStatus('loading');
    setRetryKey(0);
  }, [uri]);

  return (
    <TouchableOpacity
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={250}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel="View image"
      style={{
        width: 220,
        height: 220,
        borderRadius: 18,
        marginTop: 0,
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {status === 'loading' ? (
        <SkeletonBlock width="100%" height={220} borderRadius={18} />
      ) : null}
      {status === 'error' ? (
        <TouchableOpacity
          onPress={() => {
            setStatus('loading');
            setRetryKey(value => value + 1);
          }}
          accessibilityRole="button"
          accessibilityLabel="Reload message image"
          style={{
            position: 'absolute',
            inset: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.16)',
          }}
        >
          <Icon name="refresh" size={30} color="rgba(255,255,255,0.85)" />
        </TouchableOpacity>
      ) : null}
      {status !== 'error' ? (
        <Image
          key={retryKey}
          source={{ uri: sizedImage(uri, 320) }}
          style={{
            position: status === 'loading' ? 'absolute' : 'relative',
            top: 0,
            left: 0,
            width: 220,
            height: 220,
            borderRadius: 12,
            opacity: status === 'loading' ? 0 : 1,
          }}
          resizeMode="cover"
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
        />
      ) : null}
    </TouchableOpacity>
  );
};

/** While saving data, the least time between two photos for the face service. */
const SAVING_FACE_PHOTO_GAP_MS = 15000;

const listHasId = (list: any, id: any) => {
  if (!id || !Array.isArray(list)) return false;
  const target = String(id?._id || id);
  return list.some(item => String(item?._id || item) === target);
};

const SingleMessage = () => {
  const route: any = useRoute();
  const navigation: any = useNavigation();
  const dispatch = useDispatch<AppDispatch>();
  const connect: any =
    route && route.params && route.params.connect ? route.params.connect : null;
  const myProfile = useSelector((state: RootState) => state.profile);
  // Only this person's status: selecting the whole online list re-rendered
  // the chat whenever anyone else came or went.
  const connectIdForPresence = connect?._id ? String(connect._id) : '';
  const isConnectOnline = useSelector((state: RootState) => {
    const online = (state as any).presence?.activeConnects;
    return (
      !!connectIdForPresence &&
      Array.isArray(online) &&
      online.includes(connectIdForPresence)
    );
  });
  const connectLastSeenIso = useSelector((state: RootState) =>
    connectIdForPresence
      ? ((state as any).presence?.lastSeen || {})[connectIdForPresence]
      : undefined,
  ) as string | undefined;
  const [room, setRoom] = useState('');
  const {
    connect: socketConnect,
    isConnected: serverConnected,
    emit,
    on,
    off,
    checkUserActive,
  } = useSocket();
  // Without internet their phone can be reached over the same Wi-Fi (lib/lan).
  const viaLan = useViaLan(connect?._id);
  const isConnected = serverConnected || viaLan;
  const viaLanRef = useRef(viaLan);
  viaLanRef.current = viaLan;
  const [isCallActive, setIsCallActive] = useState<boolean>(false);
  const { colors: themeColors, isDarkMode } = useTheme();
  const { settings } = useSettings();
  const shareFaceModeEnabled = settings.isShareEmotion === true;
  const shareFaceModeEnabledRef = useRef(shareFaceModeEnabled);
  shareFaceModeEnabledRef.current = shareFaceModeEnabled;
  const { minimizedCalls } = useCallMinimize();
  const {
    settings: chatAppearance,
    theme: chatTheme,
    wallpaper,
    updateSettings: updateChatAppearance,
  } = useConnectChatSettings(connect?._id);
  const [loveRainBurst, setLoveRainBurst] = useState(0);
  const lastLoveRainRef = useRef(0);
  const chatThemeRef = useRef(chatTheme);
  const [isChatSettingsOpen, setIsChatSettingsOpen] = useState(false);
  const CHAT_BG_STORAGE_KEY = '@chat_background_image';
  const getMessagesStorageKey = (profileId: string, connectId: string) => {
    const conversationKey = [String(profileId), String(connectId)]
      .sort()
      .join('_');
    return `@chat_messages_${conversationKey}`;
  };

  useEffect(() => {
    chatThemeRef.current = chatTheme;
  }, [chatTheme]);

  // Ensure status bar sits above header when this screen is focused
  useFocusEffect(
    React.useCallback(() => {
      try {
        StatusBar.setBarStyle('light-content');
      } catch (e) {}
      return () => {};
    }, [chatTheme.colors.headerBg]),
  );

  // Add state for context menu
  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [contextMenuPosition, setContextMenuPosition] = useState({
    x: 0,
    y: 0,
  });
  const [contextMenuUseBottom, setContextMenuUseBottom] = useState(false);
  const [contextMenuBottom, setContextMenuBottom] = useState(20);
  const [isReactedByMe, setIsReactedByMe] = useState<boolean>(false);

  // AI translation of one message (opened from the long-press menu).
  const [translation, setTranslation] = useState<{
    original: string;
    text: string;
    loading: boolean;
    error: string;
  } | null>(null);
  const translationAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => translationAbortRef.current?.abort(), []);

  // Editing one of my messages (opened from the long-press menu).
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const editInputRef = useRef<TextInputInstance | null>(null);

  // Add state for image modal
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string>('');
  const [imageScale, setImageScale] = useState(1);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<string | null>(
    null,
  );
  const [pendingAttachmentLocal, setPendingAttachmentLocal] = useState<
    string | null
  >(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  // Height of the floating glass header; the list scrolls under it.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResultIds, setSearchResultIds] = useState<string[]>([]);
  const [searchResultIndex, setSearchResultIndex] = useState(0);
  const [hashtagSearchQuery, setHashtagSearchQuery] = useState<string | null>(
    null,
  );
  const searchInputRef = useRef<TextInputInstance | null>(null);

  // Voice message recording uses the local SDK 57 compatibility adapter.
  const [recording, setRecording] = React.useState<Audio.Recording | null>(
    null,
  );
  const recordingRef = React.useRef<Audio.Recording | null>(null);

  React.useEffect(() => {
    return () => {
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (recordingRef.current) {
        recordingRef.current.stopAndUnloadAsync();
        recordingRef.current = null;
      }
      void stopVoicePlaybackRef.current();
    };
  }, []);

  // Only while this chat is on screen: it stays mounted when a link or a
  // notification opens a page in another tab.
  useFocusEffect(
    useCallback(() => {
      const subscription = DeviceEventEmitter.addListener(
        'open-hashtag-search',
        (query: string) => setHashtagSearchQuery(query),
      );
      const leave = canOpenSearch();
      return () => {
        subscription.remove();
        leave();
      };
    }, []),
  );
  const [isRecording, setIsRecording] = useState(false);
  // The walkie-talkie does not join by itself into a recording.
  useMicBusy('voice-message', isRecording);
  const [recordSecs, setRecordSecs] = useState(0);
  const [recordTime, setRecordTime] = useState('00:00');
  const [recordMeter, setRecordMeter] = useState(0.12);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartedAtRef = useRef(0);
  const isRecordingRef = useRef(false);
  const stopTranscriptionRef = useRef<
    (opts?: { discard?: boolean }) => void | Promise<void>
  >(() => {});
  const sendVoiceMessageRef = useRef<(url: string, duration: number) => void>(
    () => {},
  );
  const emitTypingForTextRef = useRef<(text: string) => void>(() => {});
  const stopVoicePlaybackRef = useRef<() => Promise<void>>(async () => {});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playingProgress, setPlayingProgress] = useState<
    Record<string, { current: number; duration: number }>
  >({});
  const voiceSoundRef = useRef<Audio.Sound | null>(null);
  const playingIdRef = useRef<string | null>(null);
  const [isMicPermissionGranted, setIsMicPermissionGranted] =
    useState<boolean>(false);
  const [isCameraPermissionGranted, setIsCameraPermissionGranted] =
    useState<boolean>(false);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  // 'device': ExpressionDetector on the phone; 'server': still photos sent to
  // the face service, only when the phone's WebView cannot run the model.
  const [expressionDetectorMode, setExpressionDetectorMode] = useState<
    'device' | 'server'
  >('device');
  const isCameraReadyRef = useRef<boolean>(false);
  // Smallest supported still size that keeps enough face detail for the
  // expression server; full-sensor JPEGs dominate per-frame latency.
  const [detectionPictureSize, setDetectionPictureSize] = useState<
    string | undefined
  >(undefined);

  // Check if screen is focused and app is in foreground before using camera
  const isFocused = useIsFocused();
  const [appState, setAppState] = useState(AppState.currentState);
  const isAppActive = appState === 'active';
  const shouldUseCamera =
    shareFaceModeEnabled && isFocused && isAppActive && !isCallActive;
  const shouldUseCameraRef = useRef(shouldUseCamera);
  shouldUseCameraRef.current = shouldUseCamera;

  useLayoutEffect(() => {
    if (!isFocused) {
      restoreTabBarAfterChat(navigation);
      return undefined;
    }
    hideTabBarForChat(navigation);
    return () => restoreTabBarAfterChat(navigation);
  }, [isFocused, navigation]);

  // Monitor app state changes
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      setAppState(nextAppState);
    });
    return () => subscription.remove();
  }, []);

  // Get camera device for emotion detection
  // Note: Hook must always be called, but we'll conditionally use the camera based on shouldUseCamera
  // expo-camera has no device-discovery hook. Permission and CameraView
  // readiness determine availability, while `facing` selects the camera.
  const cameraDevice = EXPO_CAMERA_DEVICE;

  const ensureCameraPermission = async () => {
    try {
      // Expo Camera handles permissions differently
      const { status } = await Camera.requestCameraPermissionsAsync();
      const granted = status === 'granted';

      console.log('[SingleMessage] 📷 Camera permission status:', status);
      setIsCameraPermissionGranted(granted);

      if (!granted) {
        Alert.alert(
          'Permission needed',
          'Camera permission is required for this feature.',
          [{ text: 'OK' }],
        );
      }

      return granted;
    } catch (e) {
      console.error('[SingleMessage] ❌ Error checking camera permission:', e);
      setIsCameraPermissionGranted(false);
      return false;
    }
  };

  const ensureMicPermission = async () => {
    const granted = await requestChatMicPermission();
    setIsMicPermissionGranted(granted);
    if (!granted) {
      Alert.alert(
        'Permission needed',
        'Microphone permission is required for this feature.',
        [{ text: 'OK' }],
      );
    }
    return granted;
  };

  const startRecording = async () => {
    if (isRecordingRef.current || isUploadingAudio) return;
    // Agora owns the microphone during a call; a second
    // recorder (and its audio mode change) cuts the call's audio.
    if (isCallBusy()) {
      Alert.alert(
        'Voice message unavailable',
        'You can record voice messages after your call ends.',
      );
      return;
    }
    // The walkie-talkie has the microphone and plays the friend's voice,
    // which would be recorded into the message.
    if (isWalkieActive()) {
      Alert.alert(
        'Voice message unavailable',
        'Close the walkie-talkie to record a voice message.',
      );
      return;
    }

    await stopTranscriptionRef.current?.();
    await stopVoicePlaybackRef.current?.();

    const ok = await ensureMicPermission();
    if (!ok) {
      Alert.alert(
        'Permission required',
        'Microphone permission is required to record voice messages',
      );
      return;
    }
    if (isCallBusy()) return;

    try {
      // The AI agent (or voice typing) may be listening: it lets go first.
      await stopLiveTranscription();
      await setChatRecordingAudioMode();
      isRecordingRef.current = true;
      setIsRecording(true);
      setRecordSecs(0);
      setRecordTime('00:00');
      setRecordMeter(0.12);
      recordStartedAtRef.current = Date.now();

      const { recording } = await Audio.Recording.createAsync(
        VOICE_MESSAGE_RECORDING,
        status => {
          if (!status.isRecording) return;
          setRecordMeter(meteringToLevel(status.metering));
        },
        120,
      );

      // Stopped, or a call started, while the recorder was starting.
      if (!isRecordingRef.current || isCallBusy()) {
        await recording.stopAndUnloadAsync().catch(() => {});
        if (isRecordingRef.current) {
          isRecordingRef.current = false;
          setIsRecording(false);
          setRecordSecs(0);
          setRecordTime('00:00');
          setRecordMeter(0.12);
        }
        await restoreChatPlaybackAudioMode();
        return;
      }

      setRecording(recording);
      recordingRef.current = recording;
      recordTimerRef.current = setInterval(() => {
        if (!isRecordingRef.current) return;
        const elapsed = Math.floor(
          (Date.now() - recordStartedAtRef.current) / 1000,
        );
        setRecordSecs(elapsed);
        setRecordTime(formatSecs(elapsed));
      }, 250);
    } catch (e: any) {
      console.error('Error in startRecording:', e);
      isRecordingRef.current = false;
      setIsRecording(false);
      setRecordSecs(0);
      setRecordTime('00:00');
      setRecordMeter(0.12);
      await restoreChatPlaybackAudioMode();
      Alert.alert('Error', 'Failed to start recording');
    }
  };

  const stopRecording = async (shouldSend: boolean) => {
    if (!isRecordingRef.current && !recordingRef.current) return;

    isRecordingRef.current = false;
    setIsRecording(false);
    setRecordMeter(0.12);
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const elapsedMs = Date.now() - recordStartedAtRef.current;
    const recordedDuration = Math.max(recordSecs, Math.floor(elapsedMs / 1000));

    try {
      if (!recordingRef.current) {
        console.error('Recording is null in stopRecording');
        setRecordSecs(0);
        setRecordTime('00:00');
        await restoreChatPlaybackAudioMode();
        return;
      }

      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      console.log('Recording stopped, URI:', uri);

      setRecording(null);
      recordingRef.current = null;
      setRecordSecs(0);
      setRecordTime('00:00');
      await restoreChatPlaybackAudioMode();

      if (shouldSend && uri) {
        if (elapsedMs < 400) {
          Alert.alert(
            'Voice message',
            'Hold a bit longer to record a voice message.',
          );
          return;
        }
        await uploadAndSendAudio(uri, recordedDuration);
      }
    } catch (e) {
      console.error('Error in stopRecording:', e);
      setRecordSecs(0);
      setRecordTime('00:00');

      try {
        if (recordingRef.current) {
          await recordingRef.current.stopAndUnloadAsync();
        }
      } catch (cleanupError) {
        console.warn('Error cleaning up after failed stop:', cleanupError);
      }
      setRecording(null);
      recordingRef.current = null;
      await restoreChatPlaybackAudioMode();
    }
  };

  const cancelRecording = async () => {
    await stopRecording(false);
  };

  // A call started mid-recording: hand the microphone to it.
  // The unfinished clip is not sent.
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'communication-session-active',
      (active: boolean) => {
        if (!active || !isRecordingRef.current) return;
        void stopRecordingRef.current(false);
      },
    );
    // The same when the walkie-talkie opens in the middle of a recording.
    const stopWatchingWalkie = onWalkieActiveChange(active => {
      if (active && isRecordingRef.current) void stopRecordingRef.current(false);
    });
    return () => {
      subscription.remove();
      stopWatchingWalkie();
    };
  }, []);

  const uploadAndSendAudio = async (filePath: string, duration: number) => {
    try {
      setIsUploadingAudio(true);
      let uri = filePath;
      if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
        uri = `file://${uri}`;
      }
      const fileInfo: any = await FileSystem.getInfoAsync(uri);
      console.log('Voice recording file info:', {
        exists: fileInfo.exists,
        size: fileInfo.size,
        uri,
      });
      if (!fileInfo.exists || !fileInfo.size || fileInfo.size < 1024) {
        throw new Error('Voice recording file is empty or unavailable');
      }
      const fileName = `voice-${Date.now()}.m4a`;
      if (viaLanRef.current) {
        sendVoiceMessageRef.current?.(await keepForNearby(uri, fileName), duration);
        return;
      }
      const formData: any = new FormData();
      formData.append('file', {
        uri,
        name: fileName,
        type: 'audio/mp4',
      } as any);

      if (connect?._id) formData.append('recipient', String(connect._id));
      const res = await api.post('/upload/chat/voice', formData);
      const voiceUrl = res?.data?.secure_url || res?.data?.url;
      if (voiceUrl) {
        sendVoiceMessageRef.current?.(voiceUrl, duration);
      } else {
        Alert.alert('Upload failed', 'Could not upload voice message.');
      }
    } catch (e: any) {
      console.error(
        'Voice upload failed:',
        e?.response?.status,
        e?.response?.data || e?.message || e,
      );
      Alert.alert('Upload failed', e?.response?.data?.error || 'Could not upload voice message.');
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const privateVoiceRef = useRef<Awaited<ReturnType<typeof loadDriveChatFile>> | null>(null);
  const privateVoiceLoad = useRef<AbortController | null>(null);

  const unloadVoiceSound = async () => {
    privateVoiceLoad.current?.abort();
    privateVoiceLoad.current = null;
    const localFile = privateVoiceRef.current;
    privateVoiceRef.current = null;
    const sound = voiceSoundRef.current;
    voiceSoundRef.current = null;
    playingIdRef.current = null;
    setPlayingId(null);
    if (!sound) return localFile?.dispose();
    try {
      await sound.stopAsync();
    } catch {
      /* ignore */
    }
    try {
      await sound.unloadAsync();
    } catch {
      /* ignore */
    } finally {
      localFile?.dispose();
    }
  };

  stopVoicePlaybackRef.current = unloadVoiceSound;

  const togglePlay = async (item: Message) => {
    if (!item.attachment || isRecordingRef.current) return;

    if (playingIdRef.current === item._id && voiceSoundRef.current) {
      try {
        const status = await voiceSoundRef.current.getStatusAsync();
        if (status.isLoaded && status.isPlaying) {
          await voiceSoundRef.current.pauseAsync();
          setPlayingId(null);
          playingIdRef.current = null;
          return;
        }
        if (status.isLoaded) {
          await voiceSoundRef.current.playAsync();
          playingIdRef.current = item._id;
          setPlayingId(item._id);
          return;
        }
      } catch {
        /* fall through and recreate */
      }
    }

    await unloadVoiceSound();
    const controller = new AbortController();
    privateVoiceLoad.current = controller;
    let localFile: Awaited<ReturnType<typeof loadDriveChatFile>> | undefined;
    try {
      await stopSpokenPlayback();
      await restoreChatPlaybackAudioMode();
      let sound: Audio.Sound | null = null;
      if (driveChatFile(item.attachment)) {
        localFile = await loadDriveChatFile(item.attachment, controller.signal);
        if (controller.signal.aborted) return localFile.dispose();
      }
      sound = await createPlayableVoiceSound(
        localFile?.uri || item.attachment,
        {
          shouldPlay: true,
          progressUpdateIntervalMillis: 200,
          volume: 1,
          isLooping: false,
        },
        status => {
          if (!status.isLoaded) return;
          setPlayingProgress(prev => ({
            ...prev,
            [item._id]: {
              current: (status.positionMillis || 0) / 1000,
              duration: Math.max(
                (status.durationMillis || 0) / 1000,
                item.duration || 0,
                prev[item._id]?.duration || 0,
              ),
            },
          }));
          if (status.didJustFinish) {
            playingIdRef.current = null;
            setPlayingId(null);
            sound?.setPositionAsync(0).catch(() => {});
          }
        },
      );
      if (controller.signal.aborted) {
        await sound.unloadAsync();
        localFile?.dispose();
        return;
      }
      privateVoiceRef.current = localFile || null;
      voiceSoundRef.current = sound;
      playingIdRef.current = item._id;
      setPlayingId(item._id);
    } catch (error) {
      localFile?.dispose();
      if (controller.signal.aborted) return;
      console.error('Voice message playback failed:', error);
      Alert.alert('Playback failed', 'Could not play this voice message.');
    }
  };

  const seekTo = async (item: Message, seconds: number) => {
    setPlayingProgress(prev => ({
      ...prev,
      [item._id]: {
        current: seconds,
        duration: prev[item._id]?.duration || item.duration || 0,
      },
    }));
    if (playingIdRef.current !== item._id || !voiceSoundRef.current) return;
    try {
      await voiceSoundRef.current.setPositionAsync(Math.max(0, seconds) * 1000);
    } catch (e) {}
  };

  const formatSecs = (secs: number) => {
    const s = Math.floor(secs % 60)
      .toString()
      .padStart(2, '0');
    const m = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    return `${m}:${s}`;
  };

  // Add state for info menu
  const [infoMenuVisible, setInfoMenuVisible] = useState(false);
  const [connectLocation, setConnectLocation] = useState<{
    latitude: number;
    longitude: number;
    timestamp: number;
  } | null>(null);
  const [optionMenuVisible, setOptionMenuVisible] = useState(false);
  const openSharedMedia = () => {
    if (!connect?._id) return;
    // It plays voice messages too: never two at once
    stopVoicePlaybackRef.current?.();
    navigation.navigate('SharedMedia', {
      connectId: String(connect._id),
      connectName: connect.fullName,
    });
  };
  const [editConnectionOpen, setEditConnectionOpen] = useState(false);
  const [editConnectionLoading, setEditConnectionLoading] = useState(false);
  const [relationshipTypes, setRelationshipTypes] = useState<string[]>(
    Array.isArray(connect?.relationshipTypes) ? connect.relationshipTypes : [],
  );
  const [callMenuVisible, setCallMenuVisible] = useState(false);
  const [userInfoData, setUserInfoData] = useState<any>(null);
  const [loadingUserInfo, setLoadingUserInfo] = useState(false);
  const [chatBackground, setChatBackground] = useState<string | null>(null);
  const [connectEmotion, setConnectEmotion] = useState<string | null>('');
  const [connectExpression, setConnectExpression] = useState<string | null>(
    null,
  ); // Store connect's expression
  const [myEmotion, setMyEmotion] = useState<string | null>(null);
  const [isBlocked, setIsBlocked] = useState<boolean>(() =>
    listHasId(myProfile?.blockedUsers, connect?._id),
  );

  useEffect(() => {
    if (!connect?._id) return;
    let isMounted = true;
    connectAPI.getRelationships(String(connect._id))
      .then(response => {
        if (isMounted && Array.isArray(response.data?.relationTypes)) {
          setRelationshipTypes(response.data.relationTypes);
        }
      })
      .catch(error => {
        console.error('Error loading connection relationship:', error);
      });
    return () => {
      isMounted = false;
    };
  }, [connect?._id]);

  // Emotion detection state
  const emotionServerSocketRef = React.useRef<Socket | null>(null);
  const cameraRef = React.useRef<CameraView>(null);
  const cameraViewRef = React.useRef<View>(null);
  const emotionDetectionIntervalRef = React.useRef<ReturnType<
    typeof setInterval
  > | null>(null);
  const serverRequestInFlightRef = React.useRef(false);
  const cameraCaptureInFlightRef = React.useRef(false);
  const serverRequestSeqRef = React.useRef(0);
  const serverRequestTimeoutRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const lastFrameSentAtRef = React.useRef<number | null>(null);
  const labelHistoryRef = React.useRef<Array<{ t: number; label: string }>>([]);
  const lastMajorityLabelRef = React.useRef<string | null>(null);
  const lastExpressionRef = React.useRef<string | null>(null);
  const lastEmotionTimestampRef = React.useRef<number>(0);
  const expressionDataRef = React.useRef<any>(null);
  const handleEmotionServerResponseRef = React.useRef<
    ((data: any) => void) | null
  >(null);
  const cameraSetupTimeoutRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const previousCameraRef = React.useRef<CameraView | null>(null);
  const lastPermissionCheckRef = React.useRef<number>(0);
  const isConnectedRef = React.useRef(isConnected);
  isConnectedRef.current = isConnected;
  const detectionStatsRef = React.useRef({
    intervalTicks: 0,
    captureAttempts: 0,
    captureSuccesses: 0,
    framesSent: 0,
    updatesReceived: 0,
    lastProgressLogAt: 0,
  });
  const MAJORITY_WINDOW_MS = 1500;
  // Models are warmed when the face service starts, so a reply normally takes
  // well under a second; a lost reply must not pause detection for long.
  const SERVER_REQUEST_TIMEOUT_MS = 8000;
  const PERMISSION_CHECK_COOLDOWN_MS = 10000; // Only check permission every 10 seconds

  const logDetectionProgress = (
    event: string,
    details: Record<string, unknown> = {},
  ) => {
    const stats = detectionStatsRef.current;
    const now = Date.now();
    if (now - stats.lastProgressLogAt < 5000 && event === 'interval') return;
    stats.lastProgressLogAt = now;
    console.log('[SingleMessage] 🔎 Detection progress:', {
      event,
      ...details,
      cameraRef: !!cameraRef.current,
      cameraReady: isCameraReadyRef.current,
      permission: isCameraPermissionGranted,
      device: !!cameraDevice,
      socketConnected: !!emotionServerSocketRef.current?.connected,
      requestInFlight: serverRequestInFlightRef.current,
      ...stats,
    });
  };

  // Emotion emoji map (matching web version)
  const emotionEmojiMap: Record<string, string> = {
    Smiling: '😊',
    Neutral: '😐',
    Sad: '😢',
    Surprised: '😲',
    Angry: '😠',
    Happy: '😃',
  };
  const [isBlocking, setIsBlocking] = useState<boolean>(false);
  const [isBlockedByConnect, setIsBlockedByConnect] = useState<boolean>(false);
  const [expandedMessageIds, setExpandedMessageIds] = useState<
    Record<string, boolean>
  >({});
  const profileRef = useRef(myProfile);

  useEffect(() => {
    profileRef.current = myProfile;
  }, [myProfile]);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);

  // Message-related state - MUST be before early returns to follow React hooks rules
  const [messages, setMessages] = useState<Message[]>([]);
  // Messages that were unread when this chat was opened, for "Catch me up".
  const [catchUpMessages, setCatchUpMessages] = useState<Message[]>([]);
  const dismissCatchUp = useCallback(() => setCatchUpMessages([]), []);
  const [inputText, setInputText] = useState('');
  // The message box grows with its text up to COMPOSER_MAX_LINES lines, then
  // scrolls. Once the text wraps, the buttons move to the bottom line.
  const [isComposerMultiline, setIsComposerMultiline] = useState(false);
  const composerSingleLineHeightRef = useRef<number | null>(null);
  const composerMultiline = isComposerMultiline && inputText.length > 0;
  const [isTyping, setIsTyping] = useState(false);
  const [typingMessage, setTypingMessage] = useState('');
  const [pendingMessages, setPendingMessages] = useState<Message[]>([]);
  const [emojiPanelOpen, setEmojiPanelOpen] = useState(false);
  const [showAttachTray, setShowAttachTray] = useState(false);
  const [showMicMenu, setShowMicMenu] = useState(false);
  const [micMenuView, setMicMenuView] = useState<'main' | 'transcribe'>('main');
  const [editReactionOpen, setEditReactionOpen] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const scrollOffsetRef = useRef<number>(0);
  const contentSizeRef = useRef<number>(0);
  const viewportHeightRef = useRef<number>(0);
  const visibleMessageIdRef = useRef<string | null>(null);
  const isSendingRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const pendingFollowLatestRef = useRef(false);
  const pendingScrollRestoreRef = useRef<{
    prevHeight: number;
    prevTop: number;
  } | null>(null);
  const hasInitialScrolledRef = useRef(false);
  const hasLoadedFreshMessagesRef = useRef(false);
  const isInitialLoadingRef = useRef(true);
  const loadingOlderRef = useRef(false);
  const skipNextEndReachedRef = useRef(true);
  const hasMoreMessagesRef = useRef(true);
  const messagesRef = useRef<Message[]>([]);
  // Face mode: the mood a new message causes becomes its reaction
  // (lib/moodReactions.ts). The map holds the reactions given that way.
  const autoReactRef = useRef<(messageId: string, emoji: string) => void>(
    () => {},
  );
  const autoReactionsRef = useRef(new Map<string, string>());
  const moodReactor = useMemo(
    () =>
      createMoodReactor({
        react: (messageId, emoji) => autoReactRef.current(messageId, emoji),
      }),
    [],
  );
  // The conversation on screen right now, for async work (older pages,
  // storage writes) that must not land in another chat after a switch.
  const activeConnectIdRef = useRef<string>('');
  activeConnectIdRef.current = String(connect?._id || '');
  // Secure mode: composer messages vanish after the receiver opens them.
  const [secureMode, setSecureMode] = useState(false);
  const secureModeRef = useRef(false);
  secureModeRef.current = secureMode;
  useEffect(() => {
    setSecureMode(false);
  }, [connect?._id]);
  const [lockVisibleOnPrepend, setLockVisibleOnPrepend] = useState(false);
  const [composerHeight, setComposerHeight] = useState(72);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const insets = useSafeAreaInsets();
  // Android: the app shell reserves the keyboard area below this screen
  // (useAndroidKeyboardSpace in App.tsx), so only iOS lifts the composer.
  const composerBottomOffset = Platform.OS === 'ios' ? keyboardHeight : 0;
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const incomingTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const isTypingOutgoingRef = useRef(false);
  const lastTypingEmitRef = useRef(0);
  const transcribeBaseRef = useRef('');
  const inputTextRef = useRef('');
  const [transcribeLang, setTranscribeLang] = useState('en-US');
  const [transcribeInterim, setTranscribeInterim] = useState('');

  const handleTranscriptInterim = useCallback((text: string) => {
    if (!text) return;
    const next = mergeCommittedTranscript(transcribeBaseRef.current, text);
    inputTextRef.current = next;
    setInputText(next);
    setTranscribeInterim(text);
    emitTypingForTextRef.current(next);
  }, []);

  const handleTranscriptFinal = useCallback((text: string) => {
    if (!text) return;
    const next = mergeCommittedTranscript(transcribeBaseRef.current, text);
    transcribeBaseRef.current = next;
    inputTextRef.current = next;
    setInputText(next);
    setTranscribeInterim('');
    emitTypingForTextRef.current(next);
  }, []);

  const {
    listening: isTranscribing,
    supported: isTranscribeSupported,
    start: startTranscription,
    stop: stopTranscription,
  } = useComposerLiveTranscribe({
    onFinal: handleTranscriptFinal,
    onInterim: handleTranscriptInterim,
  });

  stopTranscriptionRef.current = stopTranscription;

  useEffect(() => {
    inputTextRef.current = inputText;
  }, [inputText]);

  useEffect(() => {
    if (!isTranscribing) setTranscribeInterim('');
  }, [isTranscribing]);

  // Pagination state for loading old messages
  const [isLoadingOldMessages, setIsLoadingOldMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);

  // Helper function to save messages to AsyncStorage
  const saveMessagesToStorage = async (
    profileId: string,
    connectId: string,
    messagesToSave: Message[],
  ) => {
    try {
      if (
        !profileId ||
        !connectId ||
        !messagesToSave ||
        messagesToSave.length === 0
      )
        return;

      // Serialize messages - convert Date objects to ISO strings. Only this
      // conversation's messages are stored, whatever the list held.
      const serializedMessages = messagesToSave
        .filter(
          msg =>
            msg &&
            msg._id &&
            !msg.isOptimistic &&
            isConversationMessage(msg, profileId, connectId),
        )
        .map(msg => ({
          ...msg,
          timestamp:
            msg.timestamp instanceof Date
              ? msg.timestamp.toISOString()
              : msg.timestamp,
        }));
      if (serializedMessages.length === 0) return;

      const storageKey = getMessagesStorageKey(profileId, connectId);
      await AsyncStorage.setItem(
        storageKey,
        JSON.stringify(serializedMessages),
      );
      console.log(
        `Saved ${serializedMessages.length} messages to storage for connect ${connectId}`,
      );
    } catch (error) {
      console.error('Error saving messages to storage:', error);
    }
  };

  // Helper function to load messages from AsyncStorage
  const loadMessagesFromStorage = async (
    profileId: string,
    connectId: string,
  ): Promise<Message[]> => {
    try {
      if (!profileId || !connectId) return [];

      const storageKey = getMessagesStorageKey(profileId, connectId);
      const storedData = await AsyncStorage.getItem(storageKey);

      if (!storedData) {
        console.log(`No stored messages found for connect ${connectId}`);
        return [];
      }

      const parsedMessages = JSON.parse(storedData);

      // Deserialize messages - convert ISO strings back to Date objects.
      // Drops anything from another conversation (older app versions could
      // save one chat's messages under another chat's key).
      const deserializedMessages: Message[] = (
        Array.isArray(parsedMessages) ? parsedMessages : []
      )
        .filter((msg: any) => isConversationMessage(msg, profileId, connectId))
        .map((msg: any) => ({
          ...msg,
          timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
        }));

      console.log(
        `Loaded ${deserializedMessages.length} messages from storage for connect ${connectId}`,
      );
      return deserializedMessages;
    } catch (error) {
      console.error('Error loading messages from storage:', error);
      return [];
    }
  };

  const clearMessagesFromStorage = async (
    profileId: string,
    connectId: string,
  ) => {
    if (!profileId || !connectId) return;
    try {
      await AsyncStorage.removeItem(
        getMessagesStorageKey(profileId, connectId),
      );
    } catch (error) {
      console.error('Error clearing messages from storage:', error);
    }
  };

  // Debounce save to avoid too many writes
  const saveTimeoutRef = useRef<any>(null);
  const clearPendingMessageSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
  }, []);

  const debouncedSaveMessages = (
    profileId: string,
    connectId: string,
    messagesToSave: Message[],
  ) => {
    clearPendingMessageSave();
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      saveMessagesToStorage(profileId, connectId, messagesToSave);
    }, 500); // Save after 500ms of no changes
  };

  // Mark/suspend during call lifecycle
  useEffect(() => {
    const handleCallAccepted = ({ isAudio }: any) => setIsCallActive(true);
    // Only once no call is left: an event for another call (or a late one)
    // must not hand the front camera back to emotion detection mid-call. The
    // overlays send LOCAL_ENDED after their call is over.
    const handleCallEnded = () => {
      if (!isCallBusy()) setIsCallActive(false);
    };
    on('call-accepted', handleCallAccepted);
    on('video-call-ended', handleCallEnded);
    on('videoCallEnd', handleCallEnded);
    on('video-call-cancelled', handleCallEnded);
    on('video-call-rejected', handleCallEnded);
    on('audio-call-ended', handleCallEnded);
    on('audio-call-cancelled', handleCallEnded);
    on('audio-call-rejected', handleCallEnded);
    on('call-not-accepted', handleCallEnded);
    const localEnded = DeviceEventEmitter.addListener(
      CALL_EVENTS.LOCAL_ENDED,
      handleCallEnded,
    );
    return () => {
      off('call-accepted', handleCallAccepted);
      off('video-call-ended', handleCallEnded);
      off('videoCallEnd', handleCallEnded);
      off('video-call-cancelled', handleCallEnded);
      off('video-call-rejected', handleCallEnded);
      off('audio-call-ended', handleCallEnded);
      off('audio-call-cancelled', handleCallEnded);
      off('audio-call-rejected', handleCallEnded);
      off('call-not-accepted', handleCallEnded);
      localEnded.remove();
    };
  }, [on, off]);

  // Reset suppression when this screen regains focus after ending a call
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (!isCallBusy()) setIsCallActive(false);
    });
    return unsubscribe;
  }, [navigation]);

  // Set up room and socket events when both IDs are available
  useEffect(() => {
    if (!connect?._id || !myProfile?._id) return;

    const newRoom = [connect._id, myProfile._id].sort().join('_');
    setRoom(newRoom);

    // Only emit and set up listeners if socket is connected
    if (isConnected) {
      emit('startChat', { user1: myProfile._id, user2: connect._id });
      emit('joinRoom', newRoom);
      try {
        checkUserActive(connect._id, myProfile._id);
      } catch (_) {}

      // Set up room joined listener
      const handleRoomJoined = ({ room }: { room: string }) => {
        console.log(`Joined room: ${room}`);
      };

      const rejoinRoom = () => {
        emit('joinRoom', newRoom);
      };

      on('roomJoined', handleRoomJoined);
      on('connect', rejoinRoom);

      return () => {
        off('roomJoined', handleRoomJoined);
        off('connect', rejoinRoom);
        emit('leaveRoom', newRoom);
      };
    }
  }, [
    connect?._id,
    myProfile?._id,
    isConnected,
    serverConnected,
    emit,
    on,
    off,
    checkUserActive,
  ]);

  const patchMyBlockedUsers = useCallback(
    (shouldBlock: boolean, id?: string) => {
      if (!id) return;
      const currentProfile = profileRef.current || {};
      const current = Array.isArray(currentProfile.blockedUsers)
        ? currentProfile.blockedUsers
        : [];
      const alreadyBlocked = listHasId(current, id);
      const isCurrentConnect = String(id) === String(connect?._id);
      if (shouldBlock === alreadyBlocked) {
        if (isCurrentConnect) setIsBlocked(shouldBlock);
        return;
      }
      const next = shouldBlock
        ? [...current, id]
        : current.filter((item: any) => String(item) !== String(id));
      if (isCurrentConnect) setIsBlocked(shouldBlock);
      dispatch(updateProfileField({ field: 'blockedUsers', value: next }));
    },
    [dispatch, connect?._id],
  );

  useEffect(() => {
    if (!connect?._id) {
      setIsBlocked(false);
      return;
    }
    setIsBlocked(listHasId(myProfile?.blockedUsers, connect._id));
  }, [connect?._id, myProfile?.blockedUsers]);

  const refreshBlockStatus = useCallback(
    async (isStillActive: () => boolean = () => true) => {
      if (!connect?._id || !myProfile?._id) return;

      try {
        const response = await connectAPI.getBlockStatus(connect._id);
        if (!isStillActive()) return;
        if (response.status === 200 && response.data) {
          const iBlocked = Boolean(response.data.iBlocked);
          const blockedMe = Boolean(response.data.blockedMe);
          setIsBlocked(iBlocked);
          setIsBlockedByConnect(blockedMe);
          const currentBlocked = listHasId(
            profileRef.current?.blockedUsers,
            connect._id,
          );
          if (currentBlocked !== iBlocked) {
            patchMyBlockedUsers(iBlocked, connect._id);
          }
          return;
        }
      } catch (error) {
        console.error('Error fetching block status:', error);
      }

      try {
        const response = await api.get(`/profile?profileId=${myProfile._id}`);
        if (!isStillActive()) return;
        const blockedUsers = response.data?.blockedUsers;
        if (response.status === 200 && Array.isArray(blockedUsers)) {
          const isUserBlocked = listHasId(blockedUsers, connect._id);
          const currentBlocked = listHasId(
            profileRef.current?.blockedUsers,
            connect._id,
          );
          setIsBlocked(isUserBlocked);
          if (currentBlocked !== isUserBlocked) {
            patchMyBlockedUsers(isUserBlocked, connect._id);
          }
        }
      } catch (error) {
        console.error('Error checking block status:', error);
      }

      try {
        const response = await api.get(`/profile?profileId=${connect._id}`);
        if (!isStillActive()) return;
        if (
          response.status === 200 &&
          Array.isArray(response.data?.blockedUsers)
        ) {
          setIsBlockedByConnect(
            listHasId(response.data.blockedUsers, myProfile._id),
          );
        }
      } catch (error) {
        console.error('Error checking if blocked by connect:', error);
      }
    },
    [connect?._id, myProfile?._id, patchMyBlockedUsers],
  );

  const fetchChatHistory = useCallback(
    async (
      profileId: string,
      connectIdArg: string,
      limit = MESSAGES_PER_PAGE,
    ) => {
      try {
        const response = await api.get('/message/getChatHistory', {
          params: {
            profileId,
            connectId: connectIdArg,
            limit,
          },
        });
        const fetched = Array.isArray(response?.data?.messages)
          ? response.data.messages
              .map(normalizeChatMessage)
              .filter((m: Message) => m && m._id)
          : [];
        const hasMore =
          typeof response?.data?.hasMore === 'boolean'
            ? response.data.hasMore
            : fetched.length >= limit;
        return { messages: fetched, hasMore };
      } catch (error) {
        console.error('Error fetching messages:', error);
        return { messages: [] as Message[], hasMore: false, failed: true };
      }
    },
    [],
  );

  const fetchOldMessages = useCallback(
    async (
      profileId: string,
      connectIdArg: string,
      beforeTimestamp: string,
      limit = MESSAGES_PER_PAGE,
    ) => {
      if (!beforeTimestamp) {
        return { messages: [] as Message[], hasMore: false };
      }
      try {
        const response = await api.get('/message/getOldMessages', {
          params: {
            profileId,
            connectId: connectIdArg,
            beforeTimestamp,
            limit,
          },
        });
        const fetched = Array.isArray(response?.data?.messages)
          ? response.data.messages
              .map(normalizeChatMessage)
              .filter((m: Message) => m && m._id)
          : [];
        const hasMore =
          typeof response?.data?.hasMore === 'boolean'
            ? response.data.hasMore
            : fetched.length >= limit;
        return { messages: fetched, hasMore };
      } catch (error) {
        console.error('Error fetching old messages:', error);
        return { messages: [] as Message[], hasMore: false };
      }
    },
    [],
  );

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const listData = useMemo(
    () =>
      Array.isArray(messages) ? messages.filter(Boolean).slice().reverse() : [],
    [messages],
  );

  // A render caused only by typing, by the recording clock or by the friend's
  // typing changes nothing in the message list. The version goes up on every
  // other render, and ChatListGate draws the list again only when it does.
  // `listSettle` forces one full render shortly after the fast changes stop,
  // so nothing a bubble shows can stay out of date for longer than that.
  const [, setListSettle] = useState(0);
  const fastKey = `${inputText}|${recordSecs}|${recordTime}|${recordMeter}|${isTyping}|${typingMessage}`;
  const chatListVersionRef = useRef(0);
  const lastFastKeyRef = useRef(fastKey);
  const lastListDataRef = useRef(listData);
  if (
    fastKey === lastFastKeyRef.current ||
    listData !== lastListDataRef.current
  ) {
    chatListVersionRef.current += 1;
  }
  lastFastKeyRef.current = fastKey;
  lastListDataRef.current = listData;
  const firstFastKeyRef = useRef(true);
  const settleDeadlineRef = useRef(0);
  useEffect(() => {
    if (firstFastKeyRef.current) {
      firstFastKeyRef.current = false;
      return;
    }
    // Shortly after the last fast change, and at the latest 1.2 s after the
    // first one, so a long recording cannot hold the list back either.
    const now = Date.now();
    if (!settleDeadlineRef.current) settleDeadlineRef.current = now + 1200;
    const wait = Math.max(0, Math.min(350, settleDeadlineRef.current - now));
    const timer = setTimeout(() => {
      settleDeadlineRef.current = 0;
      setListSettle(n => n + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [fastKey]);

  useEffect(() => {
    hasMoreMessagesRef.current = hasMoreMessages;
  }, [hasMoreMessages]);

  useEffect(() => {
    isInitialLoadingRef.current = isInitialLoading;
  }, [isInitialLoading]);

  // While this chat is on screen, suppress its notification banners and clear
  // any of its notifications still sitting in the tray.
  useFocusEffect(
    React.useCallback(() => {
      if (!connect?._id) return;
      const chatId = String(connect._id);
      setActiveChat(chatId);
      dismissChatNotifications(chatId);
      // Only clear if another chat hasn't already taken over (focus/blur order
      // is not guaranteed when navigating chat -> chat).
      return () => {
        if (getActiveChat() === chatId) setActiveChat(null);
      };
    }, [connect?._id]),
  );

  // Opened without internet: load the chat again as soon as the server is back.
  const loadFailedRef = useRef(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!serverConnected || !loadFailedRef.current) return;
    loadFailedRef.current = false;
    setReload(n => n + 1);
  }, [serverConnected]);

  // Load cached latest page immediately, then fetch the same window the web chat uses.
  useFocusEffect(
    React.useCallback(() => {
      if (!connect?._id || !myProfile?._id) return;

      let cancelled = false;
      clearPendingMessageSave();
      setMessages([]);
      setCatchUpMessages([]);
      setHasMoreMessages(true);
      hasMoreMessagesRef.current = true;
      setIsInitialLoading(true);
      isInitialLoadingRef.current = true;
      setIsLoadingOldMessages(false);
      setLockVisibleOnPrepend(false);
      hasLoadedFreshMessagesRef.current = false;
      hasInitialScrolledRef.current = false;
      pendingScrollRestoreRef.current = null;
      pendingFollowLatestRef.current = false;
      isNearBottomRef.current = true;
      loadingOlderRef.current = false;
      skipNextEndReachedRef.current = true;

      const loadAndFetchMessages = async () => {
        try {
          const storedMessages = await loadMessagesFromStorage(
            myProfile._id,
            connect._id,
          );
          // What went from phone to phone and the server does not have yet.
          let nearby = await lan.messagesWith(String(connect._id));
          if (cancelled) return;

          if (storedMessages.length === 0 && nearby.length > 0) {
            setMessages(mergeLanMessages([] as Message[], nearby));
            setIsInitialLoading(false);
            isInitialLoadingRef.current = false;
          }
          if (storedMessages.length > 0) {
            const sortedStored = [...storedMessages].sort((a, b) => {
              const timeA = new Date(a.timestamp as any).getTime();
              const timeB = new Date(b.timestamp as any).getTime();
              return timeA - timeB;
            });
            const latestPage = sortedStored.slice(-MESSAGES_PER_PAGE);
            setMessages(mergeLanMessages(latestPage, nearby));
            setHasMoreMessages(sortedStored.length >= MESSAGES_PER_PAGE);
            setIsInitialLoading(false);
            isInitialLoadingRef.current = false;
          }

          const cachedMessageIds = new Set(
            storedMessages.map(message => String(message._id)),
          );
          const response = await fetchChatHistory(
            myProfile._id,
            connect._id,
            MESSAGES_PER_PAGE,
          );
          if (cancelled) return;
          // No internet: what this phone has stays on the screen. (It used to
          // be replaced by the empty answer.)
          if (response.failed) {
            loadFailedRef.current = true;
            hasLoadedFreshMessagesRef.current = true;
            return;
          }
          loadFailedRef.current = false;
          lan.learnAll(response.messages);
          nearby = await lan.messagesWith(String(connect._id));
          if (cancelled) return;

          // The HTTP response is authoritative for the loaded page. Keep only
          // messages received while the request was in flight, not stale cache
          // entries that are no longer part of the current server window.
          setMessages(prev => {
            const liveMessages = prev.filter(
              message =>
                message.isOptimistic ||
                !cachedMessageIds.has(String(message._id)),
            );
            const nextMessages = mergeLanMessages(
              mergeHistoryWithLive(response.messages, liveMessages),
              nearby,
              response.hasMore,
            );
            messagesRef.current = nextMessages;
            return nextMessages;
          });
          setHasMoreMessages(response.hasMore);
          hasMoreMessagesRef.current = response.hasMore;
          hasLoadedFreshMessagesRef.current = true;
          // Snapshot before the messages get marked as seen on screen.
          const unread = selectUnreadForCatchUp(response.messages, connect._id);
          if (unread.length >= CATCH_UP_MIN_UNREAD) {
            setCatchUpMessages(unread as Message[]);
          }
        } catch (error: any) {
          if (cancelled) return;
          console.error('Error fetching initial messages from HTTP:', error);
          setHasMoreMessages(false);
          hasLoadedFreshMessagesRef.current = true;
        } finally {
          if (!cancelled) {
            setIsInitialLoading(false);
            isInitialLoadingRef.current = false;
          }
        }
      };

      loadAndFetchMessages();
      return () => {
        cancelled = true;
        clearPendingMessageSave();
      };
    }, [
      connect?._id,
      myProfile?._id,
      fetchChatHistory,
      clearPendingMessageSave,
      reload,
    ]),
  );

  // Keep the cache warm for live messages and call-event messages as well as HTTP loads.
  useEffect(() => {
    if (!connect?._id || messages.length === 0) return;
    debouncedSaveMessages(myProfile?._id, connect._id, messages);
    return () => {
      clearPendingMessageSave();
    };
  }, [messages, connect?._id, myProfile?._id, clearPendingMessageSave]);

  // Listen for incoming messages via socket
  useEffect(() => {
    if (!isConnected) return;

    if (serverConnected) emit('fetchMessages', myProfile?._id);

    const handlePreviousMessages = (messages: any) => {
      // This is from socket - only use it to update, not replace
      console.log('Socket previousMessages received:', messages?.length || 0);
      // Don't update messages here to avoid conflicts with HTTP load
    };

    on('previousMessages', handlePreviousMessages);

    const handleNewMessage = (messageData: any) => {
      console.log('New message received:', messageData);
      let updatedMessage = messageData?.updatedMessage || messageData;
      if (!updatedMessage) return;
      if (!isConversationMessage(updatedMessage, myProfile?._id, connect?._id))
        return;

      // Follow new messages only when the reader is at the bottom (or sent
      // it); someone reading older messages is not yanked down.
      if (
        String(updatedMessage.senderId) === String(myProfile?._id) ||
        isNearBottomRef.current
      ) {
        pendingFollowLatestRef.current = true;
      }

      const newMessage: Message = {
        _id: updatedMessage._id || Date.now().toString(),
        message: updatedMessage.message || '',
        receiverId: updatedMessage.receiverId,
        senderId: updatedMessage.senderId,
        tempId: updatedMessage.tempId,
        timestamp: new Date(updatedMessage.timestamp || Date.now()),
        isSeen: Boolean(updatedMessage.isSeen),
        room,
        attachment: updatedMessage.attachment,
        parent: updatedMessage.parent || null,
        messageType: updatedMessage.messageType,
        secure: updatedMessage.secure,
        callType: updatedMessage.callType,
        callEvent: updatedMessage.callEvent,
        reacts: updatedMessage.reacts || [],
        isEdited: updatedMessage.isEdited,
        editedAt: updatedMessage.editedAt,
      };

      // Create a serializable version for Redux
      const serializableMessage = {
        _id: newMessage._id,
        room: newMessage.room,
        senderId: newMessage.senderId,
        receiverId: newMessage.receiverId,
        message: newMessage.message,
        attachment: newMessage.attachment ? newMessage.attachment : false,
        reacts: newMessage.reacts || [],
        isSeen: newMessage.isSeen,
        timestamp: newMessage.timestamp.toISOString(),
        __v: 0,
        messageType: newMessage.messageType,
        callType: newMessage.callType,
        callEvent: newMessage.callEvent,
      };

      const nextMessages = upsertConfirmedMessage(
        messagesRef.current,
        newMessage,
        newMessage.tempId,
      );
      messagesRef.current = nextMessages;
      setMessages(nextMessages);
      // Persist live data immediately so the next screen mount can render it before HTTP returns.
      void saveMessagesToStorage(myProfile?._id, connect._id, nextMessages);

      if (newMessage.tempId) {
        setPendingMessages(prev =>
          prev.filter(msg => msg.tempId !== newMessage.tempId),
        );
      }

      // The friend's message is being read with the detector on: the next
      // mood on this face is its reaction. Not for someone reading further up.
      if (
        String(newMessage.senderId) === String(connect?._id) &&
        updatedMessage._id &&
        shouldUseCameraRef.current &&
        isNearBottomRef.current &&
        newMessage.messageType !== 'call' &&
        !newMessage.callEvent &&
        !isSecureMessage(newMessage)
      ) {
        moodReactor.messageArrived(String(updatedMessage._id));
      }

      if (String(newMessage.senderId) === String(connect?._id)) {
        const currentTheme = chatThemeRef.current;
        if (currentTheme?.loveRain && isRomanticMessage(newMessage.message)) {
          const now = Date.now();
          if (now - lastLoveRainRef.current >= 450) {
            lastLoveRainRef.current = now;
            setLoveRainBurst(n => n + 1);
          }
        }
      }

      dispatch(
        addNewMessage({
          chatId: connect?._id,
          person: connect,
          message: serializableMessage,
          currentUserId: myProfile?._id,
        }),
      );
    };

    const handleReceiveTyping = (typingData: any) => {
      if (String(typingData?.receiverId) !== String(myProfile?._id)) return;
      if (
        typingData?.senderId &&
        String(typingData.senderId) !== String(connect?._id)
      )
        return;

      if (typingData?.isTyping) {
        setIsTyping(true);
        setTypingMessage(
          typeof typingData.type === 'string' ? typingData.type : '',
        );
        if (incomingTypingTimeoutRef.current) {
          clearTimeout(incomingTypingTimeoutRef.current);
        }
        incomingTypingTimeoutRef.current = setTimeout(() => {
          setIsTyping(false);
          setTypingMessage('');
          incomingTypingTimeoutRef.current = null;
        }, 1800);
      } else {
        setIsTyping(false);
        setTypingMessage('');
        if (incomingTypingTimeoutRef.current) {
          clearTimeout(incomingTypingTimeoutRef.current);
          incomingTypingTimeoutRef.current = null;
        }
      }
    };

    const handleSeenMessage = (data: any) => {
      const seenId = data?.messageId || data?._id;
      if (!seenId) return;
      // Seen events carry the participants; ignore ones for other chats.
      // Previously any seen event anywhere marked all my messages as seen.
      if (
        data?.senderId &&
        data?.receiverId &&
        !isConversationMessage(data, myProfile?._id, connect?._id)
      )
        return;
      setMessages(prevMessages => {
        const target = prevMessages.find(
          msg => msg && String(msg._id) === String(seenId),
        );
        if (!target) return prevMessages;
        const cutoff = new Date(target.timestamp as any).getTime();
        let changed = false;
        const next = prevMessages.map(msg => {
          if (!msg || msg.isSeen === true || msg.isOptimistic) return msg;
          const isTarget = String(msg._id) === String(seenId);
          const isEarlierFromSameSender =
            String(msg.senderId) === String(target.senderId) &&
            new Date(msg.timestamp as any).getTime() <= cutoff;
          if (isTarget || isEarlierFromSameSender) {
            changed = true;
            return { ...msg, isSeen: true };
          }
          return msg;
        });
        return changed ? next : prevMessages;
      });
    };

    const handleReactionUpdate = (payload: any) => {
      const updated = payload?.message || payload;
      if (
        !updated?._id ||
        !isConversationMessage(updated, myProfile?._id, connect?._id)
      )
        return;
      const reacts = normalizeMessageReactions(
        payload?.reactions || updated.reacts,
      );
      setMessages(prevMessages =>
        prevMessages.map(message =>
          String(message._id) === String(updated._id)
            ? { ...message, reacts }
            : message,
        ),
      );
    };

    const handleEmotionChange = (payload: any) => {
      try {
        if (!payload) return;
        // Only apply if the event is for this connect (when profileId provided)
        if (
          payload?.profileId &&
          String(payload.profileId) !== String(connect?._id)
        )
          return;

        if (typeof payload === 'string') {
          setConnectEmotion(payload);
          setConnectExpression(null);
          return;
        }
        if (typeof payload === 'object') {
          const emotion = String(payload.emotion || '').trim();
          const emotionText = String(payload.emotionText || '').trim();
          const emoji =
            String(payload.emoji || '').trim() || emotion.split(' ')[0];
          const display = emotionText
            ? `${emoji} ${emotionText}`.trim()
            : emotion || emoji;
          setConnectEmotion(display || '');
          // Also store expression if available
          if (payload.expression) {
            if (payload.expression !== 'none') {
              setConnectExpression(payload.expression);
              console.log(
                '[SingleMessage] ✅ Setting expression:',
                payload.expression,
              );
            } else {
              setConnectExpression(null);
              console.log(
                '[SingleMessage] ℹ️ Expression is "none", clearing display',
              );
            }
          } else {
            setConnectExpression(null);
            console.log(
              '[SingleMessage] ⚠️ No expression in emotion_change event',
            );
          }
          console.log('[SingleMessage] 📥 Received emotion_change event:', {
            emotion: display,
            expression: payload.expression || 'none',
            fullPayload: payload,
          });
          return;
        }
      } catch (_) {}
    };

    on('emotion_change', handleEmotionChange);

    // Handle connect location updates
    const handleConnectLocationUpdate = (data: any) => {
      const { profileId: connectProfileId, location } = data;
      if (connectProfileId && location && connectProfileId === connect?._id) {
        console.log(
          '📍 Connect location update received in SingleMessage:',
          connectProfileId,
          location,
        );
        setConnectLocation({
          latitude: location.latitude,
          longitude: location.longitude,
          timestamp: location.timestamp || Date.now(),
        });
      }
    };
    on('connect_location_update', handleConnectLocationUpdate);

    const handleMessageSeenRest = (data: any) => {
      handleSeenMessage(data);
    };

    on('seenMessage', handleSeenMessage);
    on('messageSeen', handleSeenMessage);
    on('messageReactionUpdated', handleReactionUpdate);

    on('newMessage', handleNewMessage);
    on('newMessageToUser', handleNewMessage);
    on('messageSent', handleNewMessage);
    on('typing', handleReceiveTyping);

    const handleDeleteMessage = (messageId: any) => {
      const deletedId = String(messageId?._id || messageId || '');
      if (!deletedId) return;
      setMessages(prev => prev.filter(msg => String(msg._id) !== deletedId));
    };

    on('deleteMessage', handleDeleteMessage);

    // Either participant edited a message (on any device).
    const handleMessageEdited = (payload: any) => {
      if (!isConversationMessage(payload, myProfile?._id, connect?._id)) return;
      setMessages(prev => applyMessageEdit(prev, payload));
    };
    on('messageEdited', handleMessageEdited);

    // This conversation was cleared or deleted elsewhere (by the other
    // person, or by me on another device or from the message list).
    const handleConversationDeleted = (data: any) => {
      if (
        !connect?._id ||
        !myProfile?._id ||
        String(data?.connectId || '') !== String(connect._id) ||
        String(data?.profileId || '') !== String(myProfile._id)
      )
        return;
      clearPendingMessageSave();
      setMessages([]);
      clearMessagesFromStorage(myProfile._id, connect._id);
    };
    on('conversationDeleted', handleConversationDeleted);

    const handleSecureOpened = (data: any) => {
      if (!isConversationMessage(data, myProfile?._id, connect?._id)) return;
      const openedId = String(data?.messageId || data?._id || '');
      if (!openedId) return;
      setMessages(prev =>
        prev.map(msg =>
          String(msg._id) === openedId
            ? {
                ...msg,
                secure: {
                  ...(msg.secure || {}),
                  state: 'opened',
                  openedAt: data?.openedAt || new Date().toISOString(),
                },
              }
            : msg,
        ),
      );
    };
    on('secureMessageOpened', handleSecureOpened);

    const handleSpeakMessage = (payload: any) => {
      const targetProfileId = payload?.targetProfileId;
      if (
        targetProfileId &&
        String(targetProfileId) !== String(myProfile?._id || '')
      ) {
        return;
      }
      playSocketSpeakPayload(payload).catch(error => {
        console.error('speak_message playback failed:', error);
      });
    };
    on('speak_message', handleSpeakMessage);
    on('speak-message', handleSpeakMessage);

    return () => {
      off('newMessage', handleNewMessage);
      off('newMessageToUser', handleNewMessage);
      off('messageSent', handleNewMessage);
      off('typing', handleReceiveTyping);
      off('seenMessage', handleSeenMessage);
      off('messageSeen', handleSeenMessage);
      off('messageReactionUpdated', handleReactionUpdate);
      off('previousMessages', handlePreviousMessages);
      off('emotion_change', handleEmotionChange);
      off('connect_location_update', handleConnectLocationUpdate);
      off('deleteMessage', handleDeleteMessage);
      off('messageEdited', handleMessageEdited);
      off('conversationDeleted', handleConversationDeleted);
      off('secureMessageOpened', handleSecureOpened);
      off('speak_message', handleSpeakMessage);
      off('speak-message', handleSpeakMessage);
      if (incomingTypingTimeoutRef.current) {
        clearTimeout(incomingTypingTimeoutRef.current);
        incomingTypingTimeoutRef.current = null;
      }
    };
  }, [isConnected, serverConnected, myProfile?._id, connect?._id, on, off]);

  // On-device expression detection (ExpressionDetector: the engine of the
  // Emotion detector screen, reporting the mood that screen would name). Each
  // change goes to the friend at once, straight over the signed-in socket,
  // and is the reaction to a message that just arrived. The face-service
  // pipeline below is the fallback for phones whose WebView cannot run the
  // model.
  const emitRef = useRef(emit);
  emitRef.current = emit;
  const expressionSharer = useMemo(
    () =>
      createExpressionSharer(
        {
          get connected() {
            return isConnectedRef.current;
          },
          emit: (event, data, ack) => emitRef.current(event, data, ack),
        },
        // The detector has already held each mood long enough: a change
        // leaves at once, and one right behind it waits only this long.
        { intervalMs: 60 },
      ),
    [],
  );
  const myProfileId = myProfile?._id as string | undefined;
  const friendId = connect?._id as string | undefined;

  const handleDeviceExpression = useCallback(
    (item: DetectedExpression) => {
      const emoji = item.emoji || emotionEmojiMap[item.label] || '😐';
      setMyEmotion(`${emoji} ${item.text || item.label}`);
      if (!shareFaceModeEnabledRef.current) return;
      expressionSharer.share(
        {
          label: item.label,
          expression: item.expression,
          emoji,
          confidence: item.confidence,
          text: item.text,
        },
        { profileId: myProfileId, connectId: friendId },
      );
      moodReactor.mood(item.reaction);
    },
    [expressionSharer, moodReactor, myProfileId, friendId],
  );

  // Puts the mood on the friend's message as my reaction. A reaction the
  // person chose themself, or took away again, is left alone.
  autoReactRef.current = (messageId, emoji) => {
    const myId = myProfile?._id ? String(myProfile._id) : '';
    if (!myId || !emoji || !shareFaceModeEnabledRef.current) return;
    const message = messagesRef.current.find(
      item => String(item._id) === messageId,
    );
    if (!message || String(message.senderId) === myId) return;
    const previousReacts = normalizeMessageReactions(message.reacts);
    const mine = previousReacts.find(
      reaction => reactionProfileId(reaction) === myId,
    );
    const given = autoReactionsRef.current.get(messageId);
    if (mine ? mine.type !== given : given !== undefined) return;
    if (mine?.type === emoji) return;

    const setReacts = (reacts: MessageReaction[]) => {
      messagesRef.current = messagesRef.current.map(item =>
        String(item._id) === messageId ? { ...item, reacts } : item,
      );
      setMessages(prev =>
        prev.map(item =>
          String(item._id) === messageId ? { ...item, reacts } : item,
        ),
      );
    };
    autoReactionsRef.current.set(messageId, emoji);
    setReacts([
      ...previousReacts.filter(
        reaction => reactionProfileId(reaction) !== myId,
      ),
      { profile: myId, type: emoji },
    ]);
    emit(
      'reactMessage',
      { messageId, profileId: myId, reactType: emoji },
      (result: any) => {
        if (result?.ok) return;
        // Not saved: taken back quietly, as nobody gave it by hand.
        if (autoReactionsRef.current.get(messageId) !== emoji) return;
        autoReactionsRef.current.delete(messageId);
        setReacts(previousReacts);
      },
    );
  };

  // This screen can be reused for another chat: the expression shown belongs
  // to the previous friend, and the new one has not seen mine yet.
  useEffect(() => {
    setConnectEmotion('');
    setConnectExpression(null);
    expressionSharer.moveTo({ profileId: myProfileId, connectId: friendId });
    moodReactor.stop();
    autoReactionsRef.current.clear();
  }, [expressionSharer, moodReactor, myProfileId, friendId]);

  // Catch the friend up on the current expression after a reconnect.
  useEffect(() => {
    if (isConnected) expressionSharer.reconnected();
  }, [isConnected, expressionSharer]);

  const deviceDetectorWanted =
    expressionDetectorMode === 'device' &&
    shareFaceModeEnabled &&
    !!myProfile?._id &&
    !!connect?._id;

  // The WebView needs the app's camera permission before getUserMedia works.
  const deviceCameraPermissionAskedRef = useRef(false);
  useEffect(() => {
    if (!deviceDetectorWanted || !shouldUseCamera || isCameraPermissionGranted) {
      return;
    }
    if (deviceCameraPermissionAskedRef.current) return;
    deviceCameraPermissionAskedRef.current = true;
    void ensureCameraPermission();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceDetectorWanted, shouldUseCamera, isCameraPermissionGranted]);

  // The camera goes off (a call, another screen, the background, the setting):
  // the friend is told, and gets the current expression again as soon as it
  // restarts.
  useEffect(() => {
    if (!shouldUseCamera) return undefined;
    return () => {
      expressionSharer.stop();
      moodReactor.stop();
    };
  }, [shouldUseCamera, expressionSharer, moodReactor]);

  const handleDeviceDetectorUnavailable = useCallback((reason: string) => {
    console.warn(
      '[SingleMessage] On-device expression detection unavailable; using the face service:',
      reason,
    );
    setExpressionDetectorMode('server');
  }, []);

  // Emotion detection integration with Python server (fallback)
  useEffect(() => {
    let cancelled = false;
    if (expressionDetectorMode === 'device') {
      return;
    }
    console.log('[SingleMessage] 🔍 Emotion detection useEffect triggered');
    console.log('[SingleMessage] 📊 Current state:', {
      isShareEmotion: shareFaceModeEnabled,
      isShareEmotionType: typeof settings.isShareEmotion,
      hasProfileId: !!myProfile?._id,
      profileId: myProfile?._id,
      hasConnectId: !!connect?._id,
      connectId: connect?._id,
      isCallActive,
      hasCameraDevice: !!cameraDevice,
      isCameraPermissionGranted,
      isConnected,
    });

    if (!shareFaceModeEnabled) {
      console.log(
        '[SingleMessage] ⏸️ Emotion detection disabled - face share mode is off',
      );
      return;
    }

    // Guard check: validate IDs before proceeding
    const currentConnectId = connect?._id;
    const currentProfileId = myProfile?._id;

    if (!currentProfileId) {
      console.log(
        '[SingleMessage] ⏸️ Emotion detection disabled - no profileId',
      );
      // Clean up if conditions not met
      setIsCameraActive(prev => (prev ? false : prev));
      if (emotionDetectionIntervalRef.current) {
        clearInterval(emotionDetectionIntervalRef.current);
        emotionDetectionIntervalRef.current = null;
      }
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }
      if (emotionServerSocketRef.current) {
        emotionServerSocketRef.current.disconnect();
        emotionServerSocketRef.current = null;
      }
      // Reset rolling majority buffers
      labelHistoryRef.current = [];
      lastMajorityLabelRef.current = null;
      lastExpressionRef.current = null;
      serverRequestInFlightRef.current = false;
      return;
    }

    if (!currentConnectId) {
      console.log(
        '[SingleMessage] ⏸️ Emotion detection disabled - no connectId',
      );
      // Clean up if conditions not met
      setIsCameraActive(prev => (prev ? false : prev));
      if (emotionDetectionIntervalRef.current) {
        clearInterval(emotionDetectionIntervalRef.current);
        emotionDetectionIntervalRef.current = null;
      }
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }
      if (emotionServerSocketRef.current) {
        emotionServerSocketRef.current.disconnect();
        emotionServerSocketRef.current = null;
      }
      // Reset rolling majority buffers
      labelHistoryRef.current = [];
      lastMajorityLabelRef.current = null;
      lastExpressionRef.current = null;
      serverRequestInFlightRef.current = false;
      return;
    }

    if (isCallActive) {
      console.log(
        '[SingleMessage] ⏸️ Emotion detection disabled - call is active',
      );
      // Note: Don't deactivate camera during call, just pause detection
      // Camera will be paused via isActive prop
      if (emotionDetectionIntervalRef.current) {
        clearInterval(emotionDetectionIntervalRef.current);
        emotionDetectionIntervalRef.current = null;
      }
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }
      if (emotionServerSocketRef.current) {
        emotionServerSocketRef.current.disconnect();
        emotionServerSocketRef.current = null;
      }
      // Reset rolling majority buffers
      labelHistoryRef.current = [];
      lastMajorityLabelRef.current = null;
      lastExpressionRef.current = null;
      serverRequestInFlightRef.current = false;
      return;
    }

    console.log(
      '[SingleMessage] ✅ All conditions met, proceeding with emotion detection setup',
    );

    // Additional validation: ensure IDs are valid strings
    if (
      typeof currentProfileId !== 'string' ||
      currentProfileId.length === 0 ||
      typeof currentConnectId !== 'string' ||
      currentConnectId.length === 0
    ) {
      console.warn('[SingleMessage] ⚠️ Invalid IDs for emotion detection:', {
        profileId: currentProfileId || 'missing',
        profileIdType: typeof currentProfileId,
        connectId: currentConnectId || 'missing',
        connectIdType: typeof currentConnectId,
      });
      return;
    }

    console.log(
      '[SingleMessage] ✅ IDs validated, starting emotion detection initialization',
    );
    console.log(
      '[SingleMessage] 📋 ProfileId:',
      currentProfileId,
      'ConnectId:',
      currentConnectId,
    );

    const initializeEmotionServerSocket = async () => {
      if (emotionServerSocketRef.current?.connected) {
        return; // Already connected
      }

      try {
        // Face login is proxied through the app server. Resolve the same
        // active Python service URL before opening its Socket.IO namespace.
        // Only an explicit development override may bypass that source of truth.
        let pythonServerUrl = '';
        let faceServiceSocketToken =
          process.env.EXPO_PUBLIC_FACE_SERVICE_KEY || '';
        try {
          const faceServiceResponse = await api.get('/face-service-config', {
            timeout: 10000,
          });
          // Match the web client: the app server is the source of truth for
          // the currently active face-login service, including LAN/tunnel
          // changes made after the bundle was built.
          pythonServerUrl = String(faceServiceResponse.data?.url || '').trim();
          faceServiceSocketToken = String(
            faceServiceResponse.data?.socketToken || faceServiceSocketToken,
          ).trim();
        } catch (error: any) {
          console.warn(
            '[SingleMessage] ⚠️ Could not resolve live face service URL:',
            error?.message || error,
          );
        }
        if (!pythonServerUrl && __DEV__) {
          pythonServerUrl = getExplicitFaceServiceUrl();
          if (pythonServerUrl) {
            console.warn(
              '[SingleMessage] ⚠️ Using explicit development face service URL override',
            );
          }
        }
        if (!pythonServerUrl) {
          console.warn(
            '[SingleMessage] ⚠️ Face service URL is unavailable from the face-login server',
          );
          return;
        }
        // Remove trailing slash if present
        pythonServerUrl = pythonServerUrl.replace(/\/+$/, '');

        console.log(
          '[SingleMessage] 🔌 Connecting to Python emotion detection server:',
          pythonServerUrl,
        );
        logDetectionProgress('socket_connecting', {
          url: pythonServerUrl,
          hasSocketToken: Boolean(faceServiceSocketToken),
        });

        if (emotionServerSocketRef.current) {
          emotionServerSocketRef.current.removeAllListeners();
          emotionServerSocketRef.current.disconnect();
          emotionServerSocketRef.current = null;
        }

        emotionServerSocketRef.current = io(`${pythonServerUrl}/expressions`, {
          // Use the same transport fallback as the working web client.
          // Socket.IO will use WebSocket when available and fall back to
          // polling on networks that block upgrades.
          transports: ['websocket', 'polling'],
          path: '/socket.io',
          reconnection: true,
          reconnectionDelay: 3000,
          reconnectionAttempts: 15,
          timeout: 60000, // Increased timeout to 60s for Render.com cold starts
          forceNew: true,
          // Add additional options for better connection handling
          autoConnect: true,
          // Handle Render.com's potential slow cold starts
          withCredentials: false,
          auth: {
            token: faceServiceSocketToken,
          },
        });

        emotionServerSocketRef.current.on('connect', () => {
          console.log('[SingleMessage] ✅ Python expression server connected', {
            url: pythonServerUrl,
            namespace: '/expressions',
            socketId: emotionServerSocketRef.current?.id,
          });
          logDetectionProgress('python_server_connected', {
            url: pythonServerUrl,
            namespace: '/expressions',
            socketId: emotionServerSocketRef.current?.id,
          });
        });

        emotionServerSocketRef.current.on('disconnect', reason => {
          console.warn(
            '[SingleMessage] ⚠️ Disconnected from Python emotion detection server:',
            reason,
          );
          serverRequestInFlightRef.current = false;
          logDetectionProgress('socket_disconnected', { reason });
        });

        emotionServerSocketRef.current.on('connect_error', error => {
          const connectionDescription = (
            error as Error & { description?: unknown }
          ).description;
          console.warn(
            '[SingleMessage] ❌ Failed to connect to Python emotion detection server:',
            {
              url: pythonServerUrl,
              message: error.message,
              description: connectionDescription,
            },
          );
          logDetectionProgress('socket_connect_error', {
            message: error.message,
            hasSocketToken: Boolean(faceServiceSocketToken),
          });
          // Log additional error details for debugging
          if (error.message === 'timeout') {
            console.warn(
              '[SingleMessage] ⏱️ Connection timeout - Render.com server may be cold starting. Will retry...',
            );
          }
        });

        // Remove any existing listeners to prevent duplicates
        emotionServerSocketRef.current.off('expression_update');

        // Listen for emotion detection results using ref to get latest handler
        emotionServerSocketRef.current.on('expression_update', data => {
          detectionStatsRef.current.updatesReceived += 1;
          const responseLatencyMs = lastFrameSentAtRef.current
            ? Date.now() - lastFrameSentAtRef.current
            : null;
          console.log(
            '[SingleMessage] 📥 Response received from Python expression server',
            {
              event: 'expression_update',
              socketId: emotionServerSocketRef.current?.id,
              label: data?.label,
              confidence: data?.confidence,
              baseEmotion: data?.base_emotion,
              responseLatencyMs,
              data,
            },
          );
          logDetectionProgress('expression_update', {
            label: data?.label,
            confidence: data?.confidence,
            responseLatencyMs,
          });
          if (handleEmotionServerResponseRef.current) {
            handleEmotionServerResponseRef.current(data);
          }
        });
        emotionServerSocketRef.current.onAny((event, data) => {
          if (
            event !== 'expression_update' &&
            event !== 'expression_error' &&
            event !== 'expression_skipped'
          ) {
            console.log('[SingleMessage] 📥 Python expression socket event:', {
              event,
              data,
            });
          }
        });
        emotionServerSocketRef.current.on('expression_error', data => {
          console.warn('[SingleMessage] ❌ Python expression_error:', data);
          serverRequestInFlightRef.current = false;
          logDetectionProgress('expression_error', { error: data });
        });
        // The server was still busy with the previous frame and dropped this
        // one; capture the next frame right away instead of waiting for the
        // request timeout.
        emotionServerSocketRef.current.on('expression_skipped', () => {
          if (serverRequestTimeoutRef.current) {
            clearTimeout(serverRequestTimeoutRef.current);
            serverRequestTimeoutRef.current = null;
          }
          serverRequestInFlightRef.current = false;
        });
      } catch (error) {
        console.error(
          '[SingleMessage] Error initializing emotion server socket:',
          error,
        );
      }
    };

    /**
     * Handle response from Python emotion detection server
     * Matches web version logic with fast emission on emotion change
     */
    const sendRealtimeEmotion = async (
      payload: Record<string, unknown>,
      context: Record<string, unknown>,
    ) => {
      if (payload.connectRelayed === true) {
        console.log(
          '[SingleMessage] ⏭️ Expression was already relayed by face-login server',
          context,
        );
        return;
      }
      const profileId = String(payload.profileId || '');
      if (!profileId) {
        console.warn(
          '[SingleMessage] ⚠️ Cannot send detection: missing profileId',
          context,
        );
        return;
      }

      try {
        let applicationSocket = getSocket();
        if (!applicationSocket?.connected) {
          console.warn(
            '[SingleMessage] 🔌 Main socket disconnected; reconnecting before detection emit',
            {
              profileId,
              ...context,
            },
          );
          await socketConnect(profileId);
          applicationSocket = getSocket();
        }

        if (!applicationSocket?.connected) {
          throw new Error(
            'Application socket is not connected after reconnect attempt',
          );
        }

        console.log(
          '[SingleMessage] 📡 Sending detection to application server',
          {
            connected: applicationSocket.connected,
            socketId: applicationSocket.id,
            ...payload,
            ...context,
          },
        );
        expressionSharer.sentElsewhere(String(payload.connectId));
        applicationSocket.emit('emotion_change', payload, (result: any) => {
          console.log(
            '[SingleMessage] 📡 Application server detection acknowledgement:',
            {
              result,
              ...context,
            },
          );
        });
      } catch (error) {
        console.error(
          '[SingleMessage] ❌ Failed to send detection to application server:',
          {
            error,
            ...payload,
            ...context,
          },
        );
      }
    };

    const handleEmotionServerResponse = (data: any) => {
      // Clear timeout if response arrives
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }

      serverRequestInFlightRef.current = false;

      console.log('[SingleMessage] 🔄 Processing emotion response:', {
        hasData: !!data,
        success: data?.success,
        hasEmotions: !!data?.emotions,
        dominantEmotion: data?.dominant_emotion,
        error: data?.error,
      });

      // Use connect?._id directly (same as web version uses connectProfile?._id)
      const currentConnectId = connect?._id;
      if (!currentConnectId) {
        console.warn(
          '[SingleMessage] ⚠️ No connectId available, skipping emotion response',
        );
        return;
      }

      // Accept responses even if success is false, as long as we have emotion data
      if (!data) {
        console.warn('[SingleMessage] ⚠️ Received null/undefined data');
        return;
      }

      // Nobody in view is not a "Neutral" face: keep the last real emotion
      // and send the friend nothing.
      if (data.label === 'no_face') {
        return;
      }

      if (typeof data.label === 'string') {
        const actionLabels: Record<string, string> = {
          laughing: 'Laughing',
          speaking: 'Speaking',
          eating: 'Eating',
          'sad (possible crying)': 'Sad',
          neutral: 'Neutral',
          happy: 'Smiling',
          sad: 'Sad',
          surprised: 'Surprised',
          angry: 'Angry',
          fearful: 'Surprised',
          disgusted: 'Neutral',
        };
        const action = data.label;
        const label = actionLabels[action] || 'Neutral';
        const emoji = emotionEmojiMap[label] || '😐';
        const confidence = Number(data.confidence) || 0;
        if (
          label !== lastMajorityLabelRef.current ||
          action !== lastExpressionRef.current
        ) {
          lastMajorityLabelRef.current = label;
          lastExpressionRef.current = action;
          setMyEmotion(`${emoji} ${label}`);
          console.log('[SingleMessage] ✅ Applied expression update:', {
            action,
            label,
            confidence,
          });
          const profileId = myProfile?._id;
          if (
            shareFaceModeEnabledRef.current &&
            profileId &&
            currentConnectId
          ) {
            console.log('[SingleMessage] 📤 Forwarding expression to connect', {
              profileId,
              connectId: currentConnectId,
              emotion: `${emoji} ${label}`,
              expression: action,
              confidence,
              appSocketConnected: isConnectedRef.current,
            });
            void sendRealtimeEmotion(
              {
                profileId,
                emotion: `${emoji} ${label}`,
                emotionText: label,
                emoji,
                connectId: currentConnectId,
                confidence,
                quality: confidence,
                expression: action,
                connectRelayed: data.connect_relayed === true,
              },
              {
                connectId: currentConnectId,
                expression: action,
              },
            );
          } else {
            console.warn(
              '[SingleMessage] ⏭️ Detection not sent to application server:',
              {
                reason: !shareFaceModeEnabledRef.current
                  ? 'emotion sharing disabled'
                  : !profileId
                  ? 'missing profileId'
                  : 'missing connectId',
                label,
              },
            );
          }
        }
        return;
      }

      // If we have dominant_emotion or emotions, process it even if success is false
      const hasEmotionData = data.emotions || data.dominant_emotion;
      if (!hasEmotionData) {
        // No face detected or error - this is normal, just skip
        if (data?.error || data?.message) {
          console.log(
            `[SingleMessage] No face detected: ${data.error || data.message}`,
          );
        }
        return;
      }

      // Safely extract emotion data with fallbacks
      const emotions = data.emotions || {};
      const dominant = emotions.dominant || data.dominant_emotion || 'neutral';
      const confidence = emotions.confidence || 0.5;
      const allEmotions = emotions.all || {};

      // Map Python server emotion format to display format
      const emotionLabelMap: Record<string, string> = {
        happy: 'Smiling',
        neutral: 'Neutral',
        sad: 'Sad',
        surprise: 'Surprised',
        angry: 'Angry',
        fear: 'Surprised',
        disgust: 'Neutral',
      };

      // Extract expression data
      const dominantExpression = data.dominant_expression || 'none';
      const dominantExpressionData = data.dominant_expression_data || {};
      const expressions = data.expressions || {};
      const features = data.features || {};

      // Check if there's a dominant expression that might override emotion
      let finalEmotion = dominant;
      if (dominantExpression && dominantExpression !== 'none') {
        const expressionToEmotionMap: Record<string, string> = {
          Laughing: 'happy',
          Crying: 'sad',
          'Silent Crying': 'sad',
          Yawning: 'neutral',
          Sleepy: 'neutral',
        };
        const mappedEmotion = expressionToEmotionMap[dominantExpression];
        if (mappedEmotion) {
          finalEmotion = mappedEmotion;
        }
      }

      // Map emotion to label
      let label = emotionLabelMap[finalEmotion] || 'Neutral';

      // Ensure label matches emotionEmojiMap keys
      if (label && !emotionEmojiMap[label]) {
        const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
        if (emotionEmojiMap[capitalized]) {
          label = capitalized;
        } else {
          label = 'Neutral';
        }
      }

      // Log detected emotion and expression
      const emoji = emotionEmojiMap[label] || '😐';
      console.log(
        `[SingleMessage] 🎭 Emotion Detected: ${emoji} ${label} | Category: ${finalEmotion} | Confidence: ${(
          confidence * 100
        ).toFixed(1)}% | Expression: ${dominantExpression || 'none'}`,
      );

      // Store expression data in ref for later emission
      expressionDataRef.current = {
        dominantExpression: dominantExpression,
        expressionIntensity: dominantExpressionData.intensity || 0,
        expressionScore: dominantExpressionData.score || 0,
        allExpressions: expressions,
        detectedExpressions: data.detected_expressions || [],
        allEmotions: allEmotions,
        features: features,
      };

      // FAST EMISSION: Emit immediately if emotion changed (before majority window)
      // This ensures super fast response when emotions change
      if (
        label !== lastMajorityLabelRef.current ||
        dominantExpression !== lastExpressionRef.current
      ) {
        // New emotion detected - emit immediately for fast response
        const previousLabel = lastMajorityLabelRef.current;
        lastMajorityLabelRef.current = label;
        lastExpressionRef.current = dominantExpression;
        setMyEmotion(`${emoji} ${label}`);
        console.log('[SingleMessage] ✅ Applied emotion update:', {
          label,
          confidence,
          previousLabel,
        });

        // Use myProfile?._id directly (same as web version uses profileId)
        const currentProfileId = myProfile?._id;
        if (
          shareFaceModeEnabledRef.current &&
          currentProfileId &&
          currentConnectId
        ) {
          console.log('[SingleMessage] 📤 Forwarding emotion to connect', {
            profileId: currentProfileId,
            connectId: currentConnectId,
            emotion: `${emoji} ${label}`,
            expression: dominantExpression,
            confidence,
            appSocketConnected: isConnectedRef.current,
          });
          try {
            // Get the latest expression data from the most recent response
            const latestExpressionData = expressionDataRef.current || {};

            console.log(
              `[SingleMessage] ⚡ FAST Emotion Change Detected: ${
                previousLabel || 'none'
              } → ${emoji} ${label} | Emitting immediately`,
            );

            // The face service names no mood for a relaxed or speaking face.
            moodReactor.mood(/neutral|speaking/i.test(label) ? '' : emoji);
            void sendRealtimeEmotion(
              {
                profileId: currentProfileId,
                emotion: `${emoji} ${label}`,
                emotionText: label,
                emoji,
                connectId: currentConnectId,
                confidence: Math.round(confidence * 100) / 100, // Use current frame confidence for immediate emission
                quality: Math.round(confidence * 100) / 100,
                // Include expression data
                expression: latestExpressionData.dominantExpression || 'none',
                expressionData: {
                  dominant: latestExpressionData.dominantExpression || 'none',
                  intensity: latestExpressionData.expressionIntensity || 0,
                  score: latestExpressionData.expressionScore || 0,
                  allExpressions: latestExpressionData.allExpressions || {},
                },
                // Include all detected expressions
                detectedExpressions:
                  latestExpressionData.detectedExpressions || [],
                // Include all emotion scores
                emotionScores: latestExpressionData.allEmotions || {},
                connectRelayed: data.connect_relayed === true,
              },
              {
                connectId: currentConnectId,
                expression: latestExpressionData.dominantExpression || 'none',
              },
            );
            console.log(
              `[SingleMessage] 📤 ⚡ FAST Emotion & Expression emitted immediately to connectId: ${currentConnectId}`,
              {
                emotion: `${emoji} ${label}`,
                expression: latestExpressionData.dominantExpression || 'none',
                detectedExpressions:
                  latestExpressionData.detectedExpressions || [],
                previousEmotion: previousLabel || 'none',
              },
            );
          } catch (err) {
            console.error(
              '[SingleMessage] ❌ Error emitting emotion_change:',
              err,
            );
          }
        } else {
          console.warn(
            '[SingleMessage] ⏭️ Detection not sent to application server:',
            {
              reason: !shareFaceModeEnabledRef.current
                ? 'emotion sharing disabled'
                : !currentProfileId
                ? 'missing profileId'
                : 'missing connectId',
              label,
            },
          );
        }

        lastEmotionTimestampRef.current = Date.now();
      }

      // Update rolling window for stability tracking (but don't wait for it)
      const now = Date.now();
      labelHistoryRef.current.push({ t: now, label });
      const cutoff = now - MAJORITY_WINDOW_MS;
      while (
        labelHistoryRef.current.length &&
        labelHistoryRef.current[0].t < cutoff
      ) {
        labelHistoryRef.current.shift();
      }

      // Compute majority in window for logging/stability (but emission already happened above)
      const counts: Record<string, number> = {};
      for (const item of labelHistoryRef.current) {
        counts[item.label] = (counts[item.label] || 0) + 1;
      }
      let majorityLabel: string | null = null;
      let majorityCount = 0;
      for (const k in counts) {
        const c = counts[k];
        if (c > majorityCount) {
          majorityCount = c;
          majorityLabel = k;
        }
      }

      // Log majority for debugging (but emission already happened if changed)
      if (majorityLabel && majorityLabel === label) {
        const windowSize = labelHistoryRef.current.length || 1;
        const confidenceApprox = Math.max(
          0,
          Math.min(1, majorityCount / windowSize),
        );
        // Only log if this confirms the immediate emission (not a separate emission)
        if (majorityLabel === lastMajorityLabelRef.current) {
          const majorityEmoji = emotionEmojiMap[majorityLabel] || '😐';
          console.log(
            `[SingleMessage] ✅ Majority confirmed: ${majorityEmoji} ${majorityLabel} | Window Confidence: ${(
              confidenceApprox * 100
            ).toFixed(1)}% | Window Size: ${windowSize}`,
          );
        }
      }
    };

    // Update ref whenever handler changes
    handleEmotionServerResponseRef.current = handleEmotionServerResponse;

    /**
     * Send frame to Python server for emotion detection
     */
    const detectEmotionFromServer = async (base64Image: string) => {
      if (serverRequestInFlightRef.current) {
        return; // Skip if request already in flight
      }

      // Use connect?._id directly (same as web version)
      const currentConnectId = connect?._id;
      if (!currentConnectId) {
        console.warn(
          '[SingleMessage] Cannot detect emotion - connectId not available',
        );
        return;
      }

      // Ensure socket is connected
      if (!emotionServerSocketRef.current?.connected) {
        // Await initialization so the first frame cannot race the socket
        // creation. This is especially important on mobile after a cold start.
        await initializeEmotionServerSocket();
        if (!emotionServerSocketRef.current?.connected) {
          console.warn(
            '[SingleMessage] Emotion server not connected, skipping frame',
          );
          return;
        }
      }

      const reqId = ++serverRequestSeqRef.current;
      serverRequestInFlightRef.current = true;
      detectionStatsRef.current.framesSent += 1;
      const t0 = Date.now();

      // Clear any existing timeout
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }

      // Set timeout to reset flag if no response received
      serverRequestTimeoutRef.current = setTimeout(() => {
        console.warn(
          `[SingleMessage] ⏱️ Server request timeout (req ${reqId}) - resetting flag`,
        );
        serverRequestInFlightRef.current = false;
        serverRequestTimeoutRef.current = null;
      }, SERVER_REQUEST_TIMEOUT_MS);

      try {
        // Send frame to Python server via socket.io
        emotionServerSocketRef.current.emit('frame', {
          image: base64Image,
          profileId: String(myProfile?._id || ''),
          connectId: String(connect?._id || ''),
          // Let the face service relay this result to the configured local
          // Connect Socket.IO server immediately after detection.
          relayToConnect: true,
        });
        lastFrameSentAtRef.current = t0;
        console.log(
          `[SingleMessage] 📤 Sent frame to Python server (req ${reqId})`,
        );
        logDetectionProgress('frame_sent', {
          reqId,
          payloadBytes: base64Image.length,
        });
      } catch (error: any) {
        const elapsed = Date.now() - t0;
        console.warn(
          `[SingleMessage] Error sending frame to Python server (req ${reqId}, ${elapsed}ms):`,
          error.message,
        );

        // Clear timeout on error
        if (serverRequestTimeoutRef.current) {
          clearTimeout(serverRequestTimeoutRef.current);
          serverRequestTimeoutRef.current = null;
        }
        serverRequestInFlightRef.current = false;
      }
      // Note: Response will be handled by handleEmotionServerResponse via socket listener
    };

    /**
     * Capture frame and send to server
     */
    const captureFrameAndSend = async () => {
      // Every look at the face uploads a photo here: far apart on mobile data.
      if (
        isSavingData() &&
        lastFrameSentAtRef.current &&
        Date.now() - lastFrameSentAtRef.current < SAVING_FACE_PHOTO_GAP_MS
      ) {
        return;
      }
      // Check all prerequisites
      if (serverRequestInFlightRef.current) {
        console.log('[SingleMessage] ⏸️ Skipping frame - request in flight');
        return;
      }
      if (cameraCaptureInFlightRef.current) {
        console.log(
          '[SingleMessage] ⏸️ Skipping frame - camera capture in flight',
        );
        return;
      }

      if (!cameraRef.current) {
        console.log(
          '[SingleMessage] ⏸️ Skipping frame - camera ref not available',
        );
        return;
      }

      if (!emotionServerSocketRef.current?.connected) {
        console.log(
          '[SingleMessage] ⏸️ Skipping frame - emotion server not connected',
        );
        return;
      }

      // Additional check: ensure camera is ready
      if (!isCameraPermissionGranted) {
        console.log(
          '[SingleMessage] ⏸️ Skipping frame - camera permission not granted',
        );
        return;
      }

      if (!cameraDevice) {
        console.log(
          '[SingleMessage] ⏸️ Skipping frame - camera device not available',
        );
        return;
      }

      // Native capture must wait for Expo's onCameraReady callback.
      if (!isCameraReadyRef.current) {
        console.log('[SingleMessage] ⏸️ Camera is not ready yet');
        return;
      }

      cameraCaptureInFlightRef.current = true;
      try {
        const reqId = ++serverRequestSeqRef.current;
        detectionStatsRef.current.captureAttempts += 1;

        console.log(
          `[SingleMessage] 📸 Attempting to capture frame (req ${reqId})`,
        );

        // Add timeout to prevent hanging (increased to 10 seconds for first capture)
        const photoPromise = cameraRef.current.takePictureAsync({
          // FER and the server detector resize frames before inference;
          // avoid uploading multi-megapixel JPEGs from the phone.
          base64: true,
          quality: 0.4,
          // Avoid Expo's Android image-processing pipeline hanging between
          // capture and delivery when frames are taken repeatedly.
          skipProcessing: true,
          shutterSound: false,
        });

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Camera photo timeout')), 10000),
        );

        const photo = (await Promise.race([
          photoPromise,
          timeoutPromise,
        ])) as any;

        if (!photo || !photo.uri) {
          console.warn(
            `[SingleMessage] ⚠️ No photo path returned (req ${reqId})`,
          );
          return;
        }

        console.log(
          `[SingleMessage] ✅ Photo captured successfully (req ${reqId}), path: ${photo.uri}`,
        );
        detectionStatsRef.current.captureSuccesses += 1;
        logDetectionProgress('capture_success', { reqId });

        // Prefer Expo Camera's native base64 result. Reading the temporary
        // URI separately can fail on Android after the camera closes it.
        const base64 =
          typeof photo.base64 === 'string' && photo.base64.length > 0
            ? photo.base64
            : await FileSystem.readAsStringAsync(photo.uri, {
                encoding: FileSystem.EncodingType.Base64,
              });
        const imageData = `data:image/jpeg;base64,${base64}`;

        console.log(
          `[SingleMessage] 📤 Sending frame to server (req ${reqId}), size: ${imageData.length} bytes`,
        );

        // detectEmotionFromServer will set serverRequestInFlightRef and handle the timeout
        await detectEmotionFromServer(imageData);
      } catch (error: any) {
        console.error(
          `[SingleMessage] ❌ Error capturing/sending frame (req ${serverRequestSeqRef.current}):`,
          error,
        );

        // Clear timeout if it was set
        if (serverRequestTimeoutRef.current) {
          clearTimeout(serverRequestTimeoutRef.current);
          serverRequestTimeoutRef.current = null;
        }
        serverRequestInFlightRef.current = false;

        // Don't stop detection on first error - might be transient
        // Only stop if it's a persistent configuration error
        if (
          error?.message?.includes('configuration') ||
          error?.message?.includes('Session')
        ) {
          console.warn(
            '[SingleMessage] ⚠️ Camera configuration error detected',
          );
          // Reset ready state and let it recover
          isCameraReadyRef.current = false;
        } else if (error?.message?.includes('timeout')) {
          console.warn(
            '[SingleMessage] ⚠️ Camera timeout - will retry next interval',
          );
          // Don't stop, just log
        }
      } finally {
        cameraCaptureInFlightRef.current = false;
      }
    };

    /**
     * Start emotion detection with adaptive frame skipping
     */
    const detectEmotions = () => {
      // Clear any existing interval before starting a new one
      if (emotionDetectionIntervalRef.current) {
        clearInterval(emotionDetectionIntervalRef.current);
        emotionDetectionIntervalRef.current = null;
      }

      // Optimized adaptive detection frequency - faster for quick emotion changes
      // Keep polling responsive; the in-flight guard prevents stale queues.
      const detectionInterval = 120;

      emotionDetectionIntervalRef.current = setInterval(async () => {
        detectionStatsRef.current.intervalTicks += 1;
        logDetectionProgress('interval');
        const currentConnectId = connect?._id;
        const currentProfileId = myProfile?._id;

        // Guard check: stop detection if profileId or connectId become unavailable
        if (
          !currentProfileId ||
          typeof currentProfileId !== 'string' ||
          currentProfileId.length === 0 ||
          !currentConnectId ||
          typeof currentConnectId !== 'string' ||
          currentConnectId.length === 0
        ) {
          console.warn(
            '[SingleMessage] ⚠️ Stopping emotion detection - invalid IDs:',
            {
              profileId: currentProfileId || 'missing',
              profileIdType: typeof currentProfileId,
              connectId: currentConnectId || 'missing',
              connectIdType: typeof currentConnectId,
            },
          );
          if (emotionDetectionIntervalRef.current) {
            clearInterval(emotionDetectionIntervalRef.current);
            emotionDetectionIntervalRef.current = null;
          }
          return;
        }

        // Do not add idle-time skips here: a change can happen at any time and
        // the in-flight guard already provides the required backpressure.
        /*
        const timeSinceLastChange =
          Date.now() - lastEmotionTimestampRef.current;

        // Only skip frames if no emotion change for a while (keep active detection when changing)
        if (timeSinceLastChange > 10000) {
          // No change for 10 seconds
          frameSkipCounter++;
          if (frameSkipCounter % 2 !== 0) return; // Skip every other frame
        } else if (timeSinceLastChange > 5000) {
          // No change for 5 seconds
          frameSkipCounter++;
          if (frameSkipCounter % 3 === 0) return; // Skip every third frame
        } else {
          // Recent change detected - don't skip frames for fast response
          frameSkipCounter = 0; // Reset when active
        }
        */

        // Check camera availability before attempting capture
        if (!cameraRef.current) {
          console.log(
            '[SingleMessage] ⏸️ Camera ref not available in interval',
          );
          // Try to recover - check if camera should be available
          if (cameraDevice && isCameraPermissionGranted) {
            console.log(
              '[SingleMessage] 🔄 Camera ref missing but device/permission available - will retry next interval',
            );
          }
          return;
        }

        // Re-check camera permission if not granted (permissions can change)
        // But only check occasionally to avoid spam (every 10 seconds)
        if (!isCameraPermissionGranted) {
          const now = Date.now();
          const timeSinceLastCheck = now - lastPermissionCheckRef.current;

          if (timeSinceLastCheck >= PERMISSION_CHECK_COOLDOWN_MS) {
            lastPermissionCheckRef.current = now;
            console.log(
              '[SingleMessage] ⏸️ Camera permission not granted, re-checking...',
            );
            const permissionOk = await ensureCameraPermission();
            if (!permissionOk) {
              console.log(
                '[SingleMessage] ⏸️ Camera permission still not granted after re-check',
              );
              return;
            }
            // Permission granted, continue with detection
            console.log(
              '[SingleMessage] ✅ Camera permission granted after re-check',
            );
          } else {
            // Still waiting for cooldown, skip this frame
            return;
          }
        }

        if (!cameraDevice) {
          console.log(
            '[SingleMessage] ⏸️ Camera device not available in interval',
          );
          return;
        }

        // Never force this flag: native capture throws CameraNotReadyException
        // until Expo invokes onCameraReady.
        if (!isCameraReadyRef.current) {
          console.log('[SingleMessage] ⏸️ Camera not ready in interval');
          return;
        }

        try {
          await captureFrameAndSend();
        } catch (error) {
          console.error(
            '[SingleMessage] ❌ Error in emotion detection interval:',
            error,
          );
        }
      }, detectionInterval);
    };

    /**
     * Start emotion detection
     */
    const startEmotionDetection = async () => {
      if (cancelled) return;
      // Don't start emotion detection if screen is not focused or app is in background
      if (!shouldUseCamera) {
        console.log(
          '[SingleMessage] ⏸️ Skipping emotion detection - screen not focused or app in background',
        );
        return;
      }

      const currentConnectId = connect?._id;
      const currentProfileId = myProfile?._id;

      // Don't start detection if we don't have required IDs
      if (
        !currentProfileId ||
        typeof currentProfileId !== 'string' ||
        currentProfileId.length === 0 ||
        !currentConnectId ||
        typeof currentConnectId !== 'string' ||
        currentConnectId.length === 0
      ) {
        console.warn(
          '[SingleMessage] ⚠️ Not starting emotion detection - invalid IDs:',
          {
            profileId: currentProfileId || 'missing',
            profileIdType: typeof currentProfileId,
            connectId: currentConnectId || 'missing',
            connectIdType: typeof currentConnectId,
          },
        );
        return;
      }

      const cameraOk = await ensureCameraPermission();
      if (cancelled) return;
      if (!cameraOk) {
        console.warn('[SingleMessage] ⚠️ Camera permission not granted');
        setIsCameraActive(prev => (prev ? false : prev));
        return;
      }

      if (!cameraDevice) {
        console.warn('[SingleMessage] ⚠️ Camera device not available');
        setIsCameraActive(prev => (prev ? false : prev));
        return;
      }

      console.log(
        '[SingleMessage] 📷 Camera permission granted, device available:',
        cameraDevice?.id,
      );
      logDetectionProgress('camera_prerequisites_ok');

      // Activate camera and keep it active while on this page
      setIsCameraActive(true);

      // Wait for camera component to be rendered and ready
      console.log('[SingleMessage] ⏳ Waiting for camera to be ready...');
      logDetectionProgress('camera_wait_started');
      let cameraReady = false;
      const maxWaitTime = 10000; // 10 seconds max wait
      const checkInterval = 500; // Check every 500ms
      const maxChecks = maxWaitTime / checkInterval;

      for (let i = 0; i < maxChecks; i++) {
        await new Promise<void>(resolve =>
          setTimeout(() => resolve(), checkInterval),
        );
        if (cancelled) return;

        // Check if camera is ready
        if (cameraRef.current && isCameraReadyRef.current) {
          cameraReady = true;
          console.log(
            '[SingleMessage] ✅ Camera is ready after',
            (i + 1) * checkInterval,
            'ms',
          );
          break;
        }

        // Log progress every 2 seconds
        if (i > 0 && i % 4 === 0) {
          console.log(
            `[SingleMessage] ⏳ Still waiting for camera... (${
              (i + 1) * checkInterval
            }ms)`,
            {
              hasRef: !!cameraRef.current,
              isReady: isCameraReadyRef.current,
              hasDevice: !!cameraDevice,
              hasPermission: isCameraPermissionGranted,
            },
          );
        }
      }

      if (!cameraReady) {
        console.warn(
          '[SingleMessage] ⚠️ Camera not ready after waiting, but continuing anyway',
        );
        console.warn('[SingleMessage] Camera state:', {
          hasRef: !!cameraRef.current,
          isReady: isCameraReadyRef.current,
          hasDevice: !!cameraDevice,
          hasPermission: isCameraPermissionGranted,
        });
        logDetectionProgress('camera_wait_timeout');
        // Try to mark as ready anyway if ref exists (might work)
        if (cameraRef.current) {
          console.log(
            '[SingleMessage] 🔄 Attempting to force camera ready state',
          );
          isCameraReadyRef.current = true;
        }
      }

      // Initialize Python server socket connection
      console.log('[SingleMessage] 🔌 Initializing emotion server socket...');
      initializeEmotionServerSocket();

      // Wait for connection with retries (Render.com can take time to cold start)
      let connectionAttempts = 0;
      const maxConnectionAttempts = 20; // Wait up to 20 seconds (20 * 1000ms)
      while (
        !emotionServerSocketRef.current?.connected &&
        connectionAttempts < maxConnectionAttempts
      ) {
        await new Promise<void>(resolve => setTimeout(() => resolve(), 1000));
        if (cancelled) return;
        connectionAttempts++;
        if (connectionAttempts % 5 === 0) {
          console.log(
            `[SingleMessage] ⏳ Waiting for emotion server connection... (${connectionAttempts}s)`,
          );
        }
      }

      if (!emotionServerSocketRef.current?.connected) {
        console.warn(
          '[SingleMessage] ⚠️ Emotion server not connected after initialization. Connection may still be establishing in background.',
        );
        // Don't return - allow the connection to establish in background and retry later
      } else {
        console.log('[SingleMessage] ✅ Emotion server connected successfully');
      }

      console.log(
        '[SingleMessage] ✅ Starting server-side emotion detection with profileId:',
        currentProfileId,
        'connectId:',
        currentConnectId,
      );
      console.log(
        '[SingleMessage] 📊 Detection will poll every 250ms with capture backpressure',
      );

      // Give camera a bit more time to initialize before starting detection
      // This ensures the camera ref is properly attached
      setTimeout(() => {
        if (cancelled) return;
        if (cameraRef.current && cameraDevice && isCameraPermissionGranted) {
          if (!isCameraReadyRef.current) {
            console.log(
              '[SingleMessage] 🔄 Camera ref exists but not marked ready - marking now',
            );
            isCameraReadyRef.current = true;
          }
          console.log('[SingleMessage] ✅ Starting emotion detection interval');
          detectEmotions();
        } else {
          console.warn(
            '[SingleMessage] ⚠️ Camera not ready after delay, starting detection anyway',
          );
          logDetectionProgress('detection_started_without_camera_ready');
          detectEmotions();
        }
      }, 1000); // Wait 1 second after initialization before starting detection
    };

    startEmotionDetection();

    return () => {
      cancelled = true;
      if (emotionDetectionIntervalRef.current) {
        clearInterval(emotionDetectionIntervalRef.current);
        emotionDetectionIntervalRef.current = null;
      }

      // Clear camera setup timeout
      if (cameraSetupTimeoutRef.current) {
        clearTimeout(cameraSetupTimeoutRef.current);
        cameraSetupTimeoutRef.current = null;
      }

      // Deactivate camera when leaving the page
      setIsCameraActive(prev => (prev ? false : prev));

      // Reset rolling majority buffers
      labelHistoryRef.current = [];
      lastMajorityLabelRef.current = null;

      // Clear server request timeout
      if (serverRequestTimeoutRef.current) {
        clearTimeout(serverRequestTimeoutRef.current);
        serverRequestTimeoutRef.current = null;
      }

      // Reset server request tracking
      serverRequestInFlightRef.current = false;
      cameraCaptureInFlightRef.current = false;
      // Reset camera ready state
      isCameraReadyRef.current = false;

      if (emotionServerSocketRef.current) {
        emotionServerSocketRef.current.off('expression_update');
        emotionServerSocketRef.current.off('expression_skipped');
        emotionServerSocketRef.current.offAny();
        emotionServerSocketRef.current.disconnect();
        emotionServerSocketRef.current = null;
      }
    };
  }, [
    shareFaceModeEnabled,
    myProfile?._id,
    connect?._id,
    isCallActive,
    shouldUseCamera,
    isCameraPermissionGranted,
    expressionDetectorMode,
  ]);

  // Stable camera ref callback to prevent repeated attach/detach
  const handleCameraRef = React.useCallback(
    (ref: CameraView | null) => {
      // Only process if the ref actually changed
      if (ref === previousCameraRef.current) {
        return;
      }

      // Clear any pending setup timeout
      if (cameraSetupTimeoutRef.current) {
        clearTimeout(cameraSetupTimeoutRef.current);
        cameraSetupTimeoutRef.current = null;
      }

      // Update refs
      previousCameraRef.current = ref;
      cameraRef.current = ref;

      if (ref) {
        console.log('[SingleMessage] 📷 Camera ref attached successfully');
        logDetectionProgress('camera_ref_attached');
        // Mark camera as ready after a delay to allow initialization
        // Use a longer delay to ensure camera is fully initialized
        cameraSetupTimeoutRef.current = setTimeout(() => {
          // Double-check that ref is still valid
          if (cameraRef.current && cameraDevice) {
            isCameraReadyRef.current = true;
            console.log('[SingleMessage] ✅ Camera marked as ready');
            logDetectionProgress('camera_marked_ready');
          } else {
            console.warn(
              '[SingleMessage] ⚠️ Camera ref or device lost during initialization',
            );
            isCameraReadyRef.current = false;
          }
          cameraSetupTimeoutRef.current = null;
        }, 2000); // Increased to 2 seconds for better reliability
      } else {
        console.log('[SingleMessage] 📷 Camera ref detached');
        logDetectionProgress('camera_ref_detached');
        isCameraReadyRef.current = false;
      }
    },
    [cameraDevice],
  );

  // Monitor camera state and ensure it's marked ready when conditions are met
  useEffect(() => {
    if (isCallActive || !cameraDevice || !isCameraPermissionGranted) {
      return;
    }

    // Periodically check if camera should be ready but isn't marked as such
    const checkInterval = setInterval(() => {
      if (
        cameraRef.current &&
        cameraDevice &&
        isCameraPermissionGranted &&
        !isCameraReadyRef.current
      ) {
        console.log(
          '[SingleMessage] 🔄 Camera conditions met but not marked ready - marking now',
        );
        isCameraReadyRef.current = true;
      }
    }, 3000); // Check every 3 seconds

    return () => clearInterval(checkInterval);
  }, [isCallActive, cameraDevice, isCameraPermissionGranted]);

  // Realtime block/unblock listeners and blocked message notice
  useEffect(() => {
    if (!connect?._id || !myProfile?._id) return;

    const myId = String(myProfile._id);
    const connectId = String(connect._id);

    const handleUserBlocked = ({
      by,
      target,
    }: {
      by: string;
      target: string;
    }) => {
      if (String(by) === myId && target) {
        patchMyBlockedUsers(true, target);
      }
    };
    const handleBlockedByUser = ({
      by,
      target,
    }: {
      by: string;
      target: string;
    }) => {
      if (String(by) === connectId && String(target) === myId) {
        setIsBlockedByConnect(true);
      }
    };
    const handleUserUnblocked = ({
      by,
      target,
    }: {
      by: string;
      target: string;
    }) => {
      if (String(by) === myId && target) {
        patchMyBlockedUsers(false, target);
      }
    };
    const handleUnblockedByUser = ({
      by,
      target,
    }: {
      by: string;
      target: string;
    }) => {
      if (String(by) === connectId && String(target) === myId) {
        setIsBlockedByConnect(false);
      }
    };
    const handleMessageBlocked = ({
      receiverId,
      reason,
    }: {
      receiverId: string;
      reason: string;
    }) => {
      if (String(receiverId) === connectId) {
        try {
          Alert.alert(
            'Message not sent',
            reason || 'You cannot message this user.',
          );
        } catch (_) {}
      }
    };

    on('userBlocked', handleUserBlocked);
    on('blockedByUser', handleBlockedByUser);
    on('userUnblocked', handleUserUnblocked);
    on('unblockedByUser', handleUnblockedByUser);
    on('message_blocked', handleMessageBlocked);

    return () => {
      off('userBlocked', handleUserBlocked);
      off('blockedByUser', handleBlockedByUser);
      off('userUnblocked', handleUserUnblocked);
      off('unblockedByUser', handleUnblockedByUser);
      off('message_blocked', handleMessageBlocked);
    };
  }, [connect?._id, myProfile?._id, on, off, patchMyBlockedUsers]);

  // Tab bar hiding is now handled at the app level in App.tsx

  useFocusEffect(
    React.useCallback(() => {
      let isActive = true;
      const loadBackground = async () => {
        try {
          const saved = await AsyncStorage.getItem(CHAT_BG_STORAGE_KEY);
          if (isActive) setChatBackground(saved);
        } catch (e) {
          // noop
        }
      };
      loadBackground();
      refreshBlockStatus(() => isActive);

      // Mark messages as read when screen is focused
      if (connect?._id && myProfile?._id) {
        dispatch(
          markMessagesAsRead({
            chatId: connect._id,
            currentUserId: myProfile._id,
          }),
        );
      }

      // Re-check camera permission when screen comes into focus (especially if emotion detection is enabled)
      if (shareFaceModeEnabled) {
        ensureCameraPermission().catch(err => {
          console.warn(
            '[SingleMessage] Error checking camera permission on focus:',
            err,
          );
        });
      }

      pendingFollowLatestRef.current = true;
      isNearBottomRef.current = true;
      const jumpToLatest = () => {
        if (!isActive) return;
        if (isInitialLoading) return;
        try {
          flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
        } catch (_) {}
      };
      const t1 = setTimeout(jumpToLatest, 50);
      const t2 = setTimeout(jumpToLatest, 300);

      return () => {
        isActive = false;
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }, [
      connect?._id,
      myProfile?._id,
      dispatch,
      shareFaceModeEnabled,
      isInitialLoading,
      refreshBlockStatus,
    ]),
  );

  const scrollToBottom = useCallback((animated = false) => {
    const list = flatListRef.current;
    if (!list) return;
    const doScroll = () => {
      try {
        list.scrollToOffset({ offset: 0, animated });
      } catch (_) {}
    };
    requestAnimationFrame(() => {
      doScroll();
      requestAnimationFrame(doScroll);
    });
  }, []);

  const dismissKeyboard = useCallback(() => {
    Keyboard.dismiss();
    inputRef.current?.blur();
    setEmojiPanelOpen(false);
    setShowAttachTray(false);
    setShowMicMenu(false);
  }, []);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (event: KeyboardEvent) => {
      const height = event.endCoordinates?.height ?? 0;
      setKeyboardHeight(height);
    };
    const onHide = () => setKeyboardHeight(0);

    const showSub = Keyboard.addListener(showEvent, onShow);
    const hideSub = Keyboard.addListener(hideEvent, onHide);
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (keyboardHeight <= 0) return;
    if (!isNearBottomRef.current && !pendingFollowLatestRef.current) return;
    const timeoutId = setTimeout(() => scrollToBottom(false), 40);
    return () => clearTimeout(timeoutId);
  }, [keyboardHeight, scrollToBottom]);

  const markInitialScrolled = useCallback(() => {
    if (hasInitialScrolledRef.current) return;
    hasInitialScrolledRef.current = true;
    isNearBottomRef.current = true;
    setLockVisibleOnPrepend(true);
  }, []);

  // Inverted list already opens on the latest message; only unlock pagination after layout.
  useEffect(() => {
    if (hasInitialScrolledRef.current) return;
    if (!connect?._id || messages.length === 0 || isInitialLoading) return;
    scrollToBottom(false);
    const t = setTimeout(() => markInitialScrolled(), 300);
    return () => clearTimeout(t);
  }, [
    connect?._id,
    messages.length,
    isInitialLoading,
    scrollToBottom,
    markInitialScrolled,
  ]);

  // After a realtime / optimistic message is painted, jump to it.
  useEffect(() => {
    if (pendingScrollRestoreRef.current) return;
    if (!pendingFollowLatestRef.current) return;
    pendingFollowLatestRef.current = false;
    scrollToBottom(true);
  }, [messages, scrollToBottom]);

  // Keep typing indicator visible while the other person is typing.
  useEffect(() => {
    if (!isTyping) return;
    scrollToBottom(true);
  }, [isTyping, typingMessage, scrollToBottom]);

  // Track which messages we've already emitted seen for (avoid duplicate emits)
  const seenEmittedRef = useRef<Set<string>>(new Set());
  const pendingSeenIdsRef = useRef<Set<string>>(new Set());
  const seenFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushSeen = () => {
    const ids = Array.from(pendingSeenIdsRef.current);
    pendingSeenIdsRef.current.clear();
    seenFlushTimerRef.current = null;
    if (ids.length === 0) return;
    // Without the server the event itself is passed on, or kept for it (lib/lan).
    const forServer = ids.filter(isServerId);
    if (forServer.length > 0) {
      api.post('/message/seen', { messageIds: forServer }).catch(() => {
        if (!socketService.isSocketConnected()) return;
        forServer.forEach(id => seenEmittedRef.current.delete(id));
      });
    }
    try {
      dispatch(
        markMessagesAsRead({
          chatId: connect?._id,
          currentUserId: myProfile?._id,
        }),
      );
    } catch (_) {}
  };

  const emitSeenFor = (msg: Message | undefined | null) => {
    try {
      if (!msg || !msg._id) return;
      if (!isConnected) return;
      if (msg.senderId === myProfile?._id) return;
      if (seenEmittedRef.current.has(msg._id)) return;
      emit('seenMessage', msg);
      seenEmittedRef.current.add(msg._id);
      pendingSeenIdsRef.current.add(String(msg._id));
      if (!seenFlushTimerRef.current) {
        seenFlushTimerRef.current = setTimeout(flushSeen, 250);
      }
    } catch (_) {}
  };

  // Mirror web: after messages update, if the last message is from connect, emit seen after a delay
  useEffect(() => {
    if (!connect?._id || !myProfile?._id) return;
    if (!messages || messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (!last) return;
    if (last.senderId === connect._id && !last.isSeen) {
      const t = setTimeout(() => emitSeenFor(last), 2000);
      return () => clearTimeout(t);
    }
    return;
  }, [messages, connect?._id, myProfile?._id, isConnected]);

  // Emit seen when received messages become visible on screen
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: Message }> }) => {
      try {
        // Track the first visible message for scroll position maintenance
        if (viewableItems.length > 0) {
          const firstVisible = viewableItems[0]?.item;
          if (firstVisible?._id) {
            visibleMessageIdRef.current = firstVisible._id;
          }
        }

        viewableItems.forEach(v => {
          const item = v?.item;
          if (!item) return;
          if (item.senderId === connect?._id && !item.isSeen) {
            emitSeenFor(item);
          }
        });
      } catch (_) {}
    },
  ).current;
  const viewabilityConfigRef = useRef({
    itemVisiblePercentThreshold: 70,
    minimumViewTime: 400,
  });

  const triggerLoveRain = (text?: string | null) => {
    if (!chatTheme?.loveRain) return;
    if (!isRomanticMessage(text)) return;
    const now = Date.now();
    if (now - lastLoveRainRef.current < 450) return;
    lastLoveRainRef.current = now;
    setLoveRainBurst(n => n + 1);
  };

  const sendMessage = (overrides?: {
    message?: string;
    attachment?: string | null;
    messageType?: 'text' | 'audio';
    duration?: number;
  }) => {
    const messageContent = (overrides?.message ?? inputTextRef.current ?? inputText).trim();
    const attachment =
      overrides?.attachment !== undefined
        ? overrides.attachment
        : pendingAttachment;
    const messageType = overrides?.messageType || 'text';
    // Only composer sends (text / photo) can be secure; voice notes and the
    // quick-reaction emoji always go out as normal messages.
    const isSecure = !overrides && secureModeRef.current;
    if (isSecure && driveChatFile(attachment)) {
      Alert.alert('Drive attachment', 'Turn off secure message mode to send a personal Drive attachment.');
      return;
    }
    // Picked for a friend on this Wi-Fi: only on this phone, and the server
    // passes on secure messages.
    if (isSecure && attachment && !/^https?:/i.test(attachment)) {
      Alert.alert('Secure photo', 'A secure photo needs the internet. Turn off secure message mode to send this one, or pick it again when you are online.');
      return;
    }
    if ((!messageContent && !attachment) || isUploading) return;
    if (isSendingRef.current) return;
    if (!connect?._id || !myProfile?._id) return;

    stopTranscriptionRef.current?.({ discard: true });

    const roomId = room || [myProfile._id, connect._id].sort().join('_');
    isSendingRef.current = true;
    const tempId = `temp-${Date.now()}-${Math.random()}`;
    // A secure message's content only travels in the socket payload; the
    // list, Redux and AsyncStorage only ever hold the placeholder.
    const pendingMessage: Message = {
      _id: tempId,
      message: isSecure ? SECURE_PLACEHOLDER : messageContent,
      receiverId: connect._id,
      senderId: myProfile._id,
      room: roomId,
      attachment: isSecure ? undefined : attachment || undefined,
      timestamp: new Date(),
      isSeen: false,
      tempId,
      parent: replyingTo || undefined,
      isOptimistic: true,
      sendFailed: false,
      messageType: isSecure ? SECURE_MESSAGE_TYPE : messageType,
      ...(isSecure ? { secure: { state: 'sealed' as SecureState } } : {}),
      duration: overrides?.duration,
    };

    setMessages(prev => [...prev, pendingMessage]);
    if (messageType !== 'audio') {
      setInputText('');
      transcribeBaseRef.current = '';
      inputTextRef.current = '';
      setTranscribeInterim('');
    }
    setEmojiPanelOpen(false);
    setShowAttachTray(false);
    setShowMicMenu(false);
    stopTyping();
    isNearBottomRef.current = true;
    pendingFollowLatestRef.current = true;
    scrollToBottom(true);

    const payload = {
      room: roomId,
      senderId: myProfile._id,
      receiverId: connect._id,
      message: messageContent,
      attachment: attachment || false,
      parent: replyingTo?._id || false,
      messageType,
      duration: overrides?.duration,
      tempId,
      timestamp: new Date().toISOString(),
      ...(isSecure ? { secure: true } : {}),
    };

    const failTimer = setTimeout(() => {
      setMessages(prev =>
        prev.map(msg =>
          (msg._id === tempId || msg.tempId === tempId) && msg.isOptimistic
            ? { ...msg, sendFailed: true }
            : msg,
        ),
      );
    }, 10000);

    emit('sendMessage', payload, (response: any) => {
      clearTimeout(failTimer);
      if (!response) return;
      if (response.ok === false || response.blocked) {
        setMessages(prev =>
          prev.filter(msg => msg._id !== tempId && msg.tempId !== tempId),
        );
        Alert.alert(
          'Message not sent',
          response.reason ||
            response.error ||
            'This message could not be delivered.',
        );
        return;
      }
      if (response.updatedMessage) {
        setMessages(prev =>
          upsertConfirmedMessage(
            prev,
            {
              ...response.updatedMessage,
              timestamp: new Date(
                response.updatedMessage.timestamp || Date.now(),
              ),
              tempId,
            },
            tempId,
          ),
        );
      }
    });

    if (!isSecure) triggerLoveRain(messageContent);
    if (overrides?.attachment === undefined) {
      setPendingAttachment(null);
      setPendingAttachmentLocal(null);
      setUploadProgress(null);
      setIsUploading(false);
    }
    setReplyingTo(null);

    setTimeout(() => {
      isSendingRef.current = false;
    }, 400);
  };

  sendVoiceMessageRef.current = (voiceUrl: string, duration: number) => {
    sendMessage({
      message: '',
      attachment: voiceUrl,
      messageType: 'audio',
      duration,
    });
  };

  const stopTyping = () => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingOutgoingRef.current) {
      const roomId =
        room || [myProfile?._id, connect?._id].filter(Boolean).sort().join('_');
      emit('typing', {
        room: roomId,
        isTyping: false,
        type: '',
        receiverId: connect?._id,
        senderId: myProfile?._id,
      });
      isTypingOutgoingRef.current = false;
    }
  };

  // Notices when the message box text wraps past one line. The smallest
  // height seen is one line (works whether or not the platform includes the
  // padding in contentSize).
  const handleComposerContentSizeChange = (e: any) => {
    const height = Number(e?.nativeEvent?.contentSize?.height);
    if (!Number.isFinite(height) || height <= 0) return;
    const base = composerSingleLineHeightRef.current;
    if (base == null || height < base) {
      composerSingleLineHeightRef.current = height;
    }
    const oneLine = composerSingleLineHeightRef.current as number;
    setIsComposerMultiline(height > oneLine + COMPOSER_LINE_HEIGHT * 0.5);
  };

  // "Suggest replies" lives in the + row; each press asks SmartReplies anew.
  const [smartReplyRequestKey, setSmartReplyRequestKey] = useState(0);
  const canSuggestReply = useMemo(
    () =>
      canSuggestReplies(
        messages.length ? messages[messages.length - 1] : null,
        myProfile?._id,
      ),
    [messages, myProfile?._id],
  );

  // emitTypingForTextRef always points at the latest handleInputChange.
  const handleSmartReplyPick = useCallback((reply: string) => {
    emitTypingForTextRef.current(reply);
    inputRef.current?.focus();
  }, []);

  const handleInputChange = (value: string) => {
    setInputText(value);
    transcribeBaseRef.current = value.trim();
    inputTextRef.current = value;
    const showTyping =
      settings.showIsTyping !== false &&
      settings.showTyping !== false &&
      settings.typingIndicators !== false;
    if (!showTyping) return;

    if (value.trim().length > 0) {
      const now = Date.now();
      const shouldEmit =
        !isTypingOutgoingRef.current || now - lastTypingEmitRef.current > 400;
      if (shouldEmit) {
        const roomId =
          room ||
          [myProfile?._id, connect?._id].filter(Boolean).sort().join('_');
        emit('typing', {
          room: roomId,
          isTyping: true,
          // Never stream the draft of a secure message as a live preview.
          type: secureModeRef.current ? '' : value.trim(),
          receiverId: connect?._id,
          senderId: myProfile?._id,
        });
        lastTypingEmitRef.current = now;
        isTypingOutgoingRef.current = true;
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        stopTyping();
      }, 1200);
    } else {
      stopTyping();
    }
  };

  emitTypingForTextRef.current = handleInputChange;

  const handleEmojiPress = () => {
    sendMessage({ message: chatAppearance?.actionEmoji || '👍' });
  };

  const insertComposerEmoji = (emoji: string) => {
    handleInputChange(`${inputText}${emoji}`);
  };

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  const formatTime = (date: Date) => {
    return moment(date).fromNow();
  };

  // Add function to handle long press
  const handleMessageLongPress = (message: Message, event: any) => {
    setSelectedMessage(message);
    setIsReactedByMe(
      normalizeMessageReactions(message?.reacts).some(
        reaction => reactionProfileId(reaction) === String(myProfile?._id),
      ),
    );
    setContextMenuVisible(true);

    const { pageY } = event.nativeEvent;
    const screenHeight = Dimensions.get('window').height;
    const CONTEXT_MENU_HEIGHT = 520; // approximate tallest menu (own photo with caption)
    const TOP_MARGIN = 20;
    // If opening near bottom, anchor using bottom so it stays fully visible
    if (pageY + 20 + CONTEXT_MENU_HEIGHT > screenHeight) {
      setContextMenuUseBottom(true);
      setContextMenuBottom(20);
      setContextMenuPosition({ x: 20, y: 0 });
    } else {
      const y = Math.max(
        TOP_MARGIN,
        Math.min(pageY - 100, screenHeight - CONTEXT_MENU_HEIGHT - TOP_MARGIN),
      );
      setContextMenuUseBottom(false);
      setContextMenuPosition({ x: 20, y });
    }
  };

  const playSound = () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || isSecureMessage(msg)) return;

    const msgId = msg._id;
    if (!msgId) {
      console.warn('Speak failed: message has no id');
      return;
    }

    const connectId = connect?._id;
    if (!connectId) {
      console.warn('Speak failed: connect has no id');
      return;
    }

    emit('speak_message', {
      msgId: String(msgId),
      connectId: String(connectId),
      senderId: String(myProfile?._id || ''),
      message: msg.message || '',
      attachment: typeof msg.attachment === 'string' ? msg.attachment : '',
      messageType: msg.messageType || '',
    });
  };

  const copyToClipboard = async (value: string, what: string) => {
    try {
      await Clipboard.setStringAsync(value);
      if (Platform.OS === 'android') {
        ToastAndroid.show(`${what} copied`, ToastAndroid.SHORT);
      }
    } catch (error) {
      console.error('Copy failed:', error);
      Alert.alert('Copy failed', `Could not copy this ${what.toLowerCase()}.`);
    }
  };

  const copyMessage = async () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || isSecureMessage(msg)) return;
    const text = messageCopyText(msg);
    if (text) await copyToClipboard(text, 'Message');
  };

  const copyMessageLink = () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || isSecureMessage(msg)) return;
    const links = messageLinks(msg);
    if (links.length === 0) return;
    if (links.length === 1) {
      void copyToClipboard(links[0], 'Link');
      return;
    }
    // Several links: let the user pick one, or copy them all.
    const shortLink = (url: string) =>
      url.length > 48 ? `${url.slice(0, 45)}…` : url;
    Alert.alert('Copy link', undefined, [
      ...links.slice(0, 4).map(url => ({
        text: shortLink(url),
        onPress: () => void copyToClipboard(url, 'Link'),
      })),
      {
        text: `Copy all ${links.length} links`,
        onPress: () => void copyToClipboard(links.join('\n'), 'Links'),
      },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const closeTranslation = () => {
    translationAbortRef.current?.abort();
    translationAbortRef.current = null;
    setTranslation(null);
  };

  const translateMessage = async () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || isSecureMessage(msg)) return;
    const original = String(msg.message || '').trim();
    if (!original) return;

    translationAbortRef.current?.abort();
    const controller = new AbortController();
    translationAbortRef.current = controller;
    setTranslation({ original, text: '', loading: true, error: '' });
    try {
      const text = await translateMessageText(
        original,
        settings?.language === 'bn' ? 'bn' : 'eng',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setTranslation({ original, text, loading: false, error: '' });
    } catch (error: any) {
      if (controller.signal.aborted) return;
      const reason =
        error?.response?.data?.message ||
        error?.message ||
        'Could not translate this message.';
      setTranslation({ original, text: '', loading: false, error: reason });
    } finally {
      if (translationAbortRef.current === controller) {
        translationAbortRef.current = null;
      }
    }
  };

  const copyTranslation = async () => {
    if (!translation?.text) return;
    try {
      await Clipboard.setStringAsync(translation.text);
      closeTranslation();
    } catch (error) {
      console.error('Copy failed:', error);
      Alert.alert('Copy failed', 'Could not copy the translation.');
    }
  };

  // Add function to reply to message
  const replyToMessage = () => {
    if (selectedMessage) {
      setReplyingTo(selectedMessage);
      setContextMenuVisible(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  };

  // Add function to delete message
  const deleteMessage = () => {
    if (selectedMessage) {
      Alert.alert(
        'Delete Message',
        'Are you sure you want to delete this message?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              // Emit delete message event
              emit('deleteMessage', selectedMessage._id);

              // Remove from local state
              setContextMenuVisible(false);
            },
          },
        ],
      );
    }
  };

  const startEditMessage = () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || !canEditMessage(msg, myProfile?._id)) return;
    setEditDraft(String(msg.message || ''));
    setEditingMessage(msg);
  };

  const closeEditModal = () => {
    setEditingMessage(null);
    setEditDraft('');
  };

  const saveEditedMessage = async () => {
    const msg = editingMessage;
    const nextText = editDraft.trim();
    if (!msg?._id || !nextText || isSavingEdit) return;

    const messageId = String(msg._id);
    // The message as it is now (another device may have edited it meanwhile).
    const current =
      messagesRef.current.find(m => String(m._id) === messageId) || msg;
    if (nextText === String(current.message || '').trim()) {
      closeEditModal();
      return;
    }
    const previous = {
      messageId,
      message: current.message,
      isEdited: Boolean(current.isEdited),
      editedAt: current.editedAt ?? null,
    };
    setIsSavingEdit(true);
    closeEditModal();
    // Show the new text right away; the server copy follows.
    setMessages(prev =>
      applyMessageEdit(prev, {
        messageId,
        message: nextText,
        isEdited: true,
        editedAt: new Date().toISOString(),
      }),
    );

    try {
      const response = await api.post('/message/edit', {
        messageId,
        message: nextText,
      });
      const saved = response?.data?.data;
      if (saved?._id) {
        setMessages(prev =>
          applyMessageEdit(prev, {
            messageId: String(saved._id),
            message: saved.message,
            isEdited: Boolean(saved.isEdited),
            editedAt: saved.editedAt ?? null,
          }),
        );
      }
    } catch (error: any) {
      setMessages(prev => applyMessageEdit(prev, previous));
      const status = error?.response?.status;
      if (!status || status >= 500) {
        // Network or server trouble: reopen the editor instead of losing the text.
        setEditDraft(nextText);
        setEditingMessage(current);
      }
      Alert.alert(
        'Message not edited',
        error?.response?.data?.message ||
          'Could not edit this message. Please try again.',
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const performDeleteConversation = async () => {
    if (!connect?._id || !myProfile?._id) return;
    try {
      await api.post('/message/deleteConversation', {
        profileId: myProfile._id,
        connectId: connect._id,
      });

      dispatch(
        removeConversation({
          connectId: connect._id,
          currentUserId: myProfile._id,
        }),
      );

      clearPendingMessageSave();
      await clearMessagesFromStorage(myProfile._id, connect._id);
      setMessages([]);
      setInputText('');
      setContextMenuVisible(false);
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('Message', { screen: 'MessageList' });
      }
    } catch (error: any) {
      console.error('Failed to delete conversation:', error);
      const errorMessage =
        error?.response?.data?.message || 'Unable to delete this conversation.';
      if (Platform.OS === 'web') {
        window.alert(errorMessage);
      } else {
        Alert.alert('Error', errorMessage);
      }
    }
  };

  const deleteConversation = () => {
    if (!connect?._id || !myProfile?._id) return;

    const prompt = `Delete this conversation with ${connect?.fullName || 'this connect'}?`;

    // Alert.alert with buttons is a no-op on react-native-web, so the web
    // build needs the browser's own confirm dialog.
    if (Platform.OS === 'web') {
      if (window.confirm(prompt)) {
        performDeleteConversation();
      }
      return;
    }

    Alert.alert('Delete conversation', prompt, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: performDeleteConversation,
      },
    ]);
  };

  const handleEditConnection = async (nextRelationshipTypes: string[]) => {
    if (!connect?._id || editConnectionLoading) return;
    setEditConnectionLoading(true);
    try {
      await connectAPI.updateRelationships(String(connect._id), nextRelationshipTypes);
      setRelationshipTypes(nextRelationshipTypes);
      setEditConnectionOpen(false);
    } catch (error: any) {
      console.error('Error updating connection relationship:', error);
      Alert.alert(
        'Unable to update connection',
        error?.response?.data?.message || 'Please try again.',
      );
    } finally {
      setEditConnectionLoading(false);
    }
  };

  const likeOrUnlikeMessage = (reactionType = '👍') => {
    if (!selectedMessage) return;
    const messageId = selectedMessage._id;
    const myId = myProfile?._id;
    if (!messageId || !myId) return;

    const previousReacts = normalizeMessageReactions(selectedMessage.reacts);
    const currentReaction = previousReacts.find(
      reaction => reactionProfileId(reaction) === String(myId),
    );
    const shouldRemove = Boolean(
      currentReaction && currentReaction.type === reactionType,
    );
    const nextReacts = shouldRemove
      ? previousReacts.filter(
          reaction => reactionProfileId(reaction) !== String(myId),
        )
      : [
          ...previousReacts.filter(
            reaction => reactionProfileId(reaction) !== String(myId),
          ),
          { profile: myId, type: reactionType },
        ];
    setMessages(prev =>
      prev.map(m => (m._id === messageId ? { ...m, reacts: nextReacts } : m)),
    );
    setSelectedMessage(message =>
      message ? { ...message, reacts: nextReacts } : message,
    );

    const rollback = () => {
      setMessages(prev =>
        prev.map(m =>
          m._id === messageId ? { ...m, reacts: previousReacts } : m,
        ),
      );
      setSelectedMessage(message =>
        message ? { ...message, reacts: previousReacts } : message,
      );
      setIsReactedByMe(Boolean(currentReaction));
      Alert.alert(
        'Reaction failed',
        'Your reaction could not be saved. Please try again.',
      );
    };
    const handleAck = (result: any) => {
      if (!result?.ok) rollback();
    };

    if (shouldRemove) {
      emit('removeReactMessage', { messageId, profileId: myId }, handleAck);
      setIsReactedByMe(false);
    } else {
      emit(
        'reactMessage',
        { messageId, profileId: myId, reactType: reactionType },
        handleAck,
      );
      setIsReactedByMe(true);
    }
    setContextMenuVisible(false);
  };

  const viewImage = () => {
    if (
      selectedMessage?.attachment &&
      isValidImageUrl(selectedMessage.attachment)
    ) {
      openImageModal(selectedMessage.attachment);
    }
    setContextMenuVisible(false);
  };

  // Image modal functions
  const openImageModal = (imageUrl: string) => {
    setSelectedImage(imageUrl);
    setImageModalVisible(true);
    setImageScale(1);
  };

  const closeImageModal = () => {
    setImageModalVisible(false);
    setSelectedImage('');
    setImageScale(1);
  };

  const zoomIn = () => {
    setImageScale(prev => Math.min(prev + 0.5, 3));
  };

  const zoomOut = () => {
    setImageScale(prev => Math.max(prev - 0.5, 0.5));
  };

  const resetZoom = () => {
    setImageScale(1);
  };

  const saveAttachment = (attachment?: string | null, messageType?: unknown, id?: string) => {
    if (!attachment) return;
    const kind = chatSaveKind(attachment, messageType);
    if (!kind) return;
    const what = kind === 'file' ? 'file' : kind === 'audio' ? 'voice message' : kind;
    if (Platform.OS === 'android') {
      ToastAndroid.show(`Saving the ${what}…`, ToastAndroid.SHORT);
    }
    saveChatAttachment(attachment, messageType, id)
      .then(result => {
        if (result !== 'gallery') return;
        const done = `Saved to your gallery (Connect album)`;
        if (Platform.OS === 'android') ToastAndroid.show(done, ToastAndroid.SHORT);
        else Alert.alert('Saved', done);
      })
      .catch(error => {
        if (String(error?.message || '').includes('cancel')) return;
        Alert.alert(
          'Could not save',
          `Connect could not save this ${what}. Check your connection and try again.`,
        );
      });
  };

  const saveSelectedAttachment = () => {
    const msg = selectedMessage;
    setContextMenuVisible(false);
    if (!msg || isSecureMessage(msg)) return;
    saveAttachment(msg.attachment, msg.messageType, String(msg._id || msg.tempId || ''));
  };

  const downloadImage = () => {
    saveAttachment(selectedImage, 'image');
  };

  const removePendingAttachment = () => {
    setPendingAttachment(null);
    setPendingAttachmentLocal(null);
    setUploadProgress(null);
    setIsUploading(false);
  };

  // Handle video call
  const handleVideoCall = () => {
    if (!connect?._id || !myProfile?._id) {
      Alert.alert('Error', 'Unable to start call. Please try again.');
      return;
    }

    const channelName = newCallChannelName(String(myProfile._id), String(connect._id));
    // Release the emotion-detection camera while the call rings, not only
    // once it is answered, so it never competes with the call's capture.
    setIsCallActive(true);
    emitStartVideoCall({
      to: String(connect._id),
      channelName,
      callerName: connect.fullName,
      callerProfilePic: connect.profilePic,
    });
    // The VideoCall overlay places the call (emits "video-call").
  };

  const handleAudioCall = () => {
    if (!connect?._id || !myProfile?._id) {
      Alert.alert('Error', 'Unable to start call. Please try again.');
      return;
    }

    const channelName = newCallChannelName(String(myProfile._id), String(connect._id));
    // Release the emotion-detection camera while the call rings, not only
    // once it is answered, so it never competes with the call's capture.
    setIsCallActive(true);
    emitStartAudioCall({
      to: String(connect._id),
      channelName,
      callerName: connect.fullName,
      callerProfilePic: connect.profilePic,
    });
    // The AudioCall overlay places the call (emits "audio-call").
  };

  // Block/Unblock functionality
  const handleBlockUser = useCallback(async () => {
    if (!connect?._id || !myProfile?._id || isBlocking) return;

    try {
      setIsBlocking(true);
      const response = await connectAPI.blockUser(connect._id);

      if (response.status === 200) {
        patchMyBlockedUsers(true, connect._id);
        setOptionMenuVisible(false);
      } else {
        Alert.alert('Error', 'Failed to block user. Please try again.');
      }
    } catch (error) {
      console.error('Error blocking user:', error);
      Alert.alert('Error', 'Failed to block user. Please try again.');
    } finally {
      setIsBlocking(false);
    }
  }, [connect?._id, myProfile?._id, isBlocking, patchMyBlockedUsers]);

  const handleUnblockUser = useCallback(async () => {
    if (!connect?._id || !myProfile?._id || isBlocking) return;

    try {
      setIsBlocking(true);
      const response = await connectAPI.unblockUser(connect._id);

      if (response.status === 200) {
        patchMyBlockedUsers(false, connect._id);
        setOptionMenuVisible(false);
      } else {
        Alert.alert('Error', 'Failed to unblock user. Please try again.');
      }
    } catch (error) {
      console.error('Error unblocking user:', error);
      Alert.alert('Error', 'Failed to unblock user. Please try again.');
    } finally {
      setIsBlocking(false);
    }
  }, [connect?._id, myProfile?._id, isBlocking, patchMyBlockedUsers]);

  const report = useReport({
    onBlocked: (profileId) => patchMyBlockedUsers(true, profileId),
  });
  const reportMessage = () => {
    setContextMenuVisible(false);
    if (!selectedMessage) return;
    report.open({
      kind: 'message',
      contentId: selectedMessage._id,
      profileId: connect?._id,
      name: connect?.fullName,
      // A secure message stays between the two people.
      text: isSecureMessage(selectedMessage)
        ? undefined
        : selectedMessage.message || selectedMessage.attachment,
    });
  };

  const openUserInfo = useCallback(async () => {
    if (!connect?._id) return;
    setOptionMenuVisible(false);
    setInfoMenuVisible(true);
    setLoadingUserInfo(true);
    try {
      const res = await api.get(`/profile?profileId=${connect._id}`);
      if (res.status === 200) {
        setUserInfoData(res.data);
        if (
          res.data?.lastLocation?.latitude &&
          res.data?.lastLocation?.longitude
        ) {
          setConnectLocation({
            latitude: res.data.lastLocation.latitude,
            longitude: res.data.lastLocation.longitude,
            timestamp: res.data.lastLocation.timestamp || Date.now(),
          });
        } else {
          setConnectLocation(null);
        }
      }
    } catch (error) {
      console.error('Error fetching user info:', error);
      setUserInfoData(connect);
      if (connect?.lastLocation?.latitude && connect?.lastLocation?.longitude) {
        setConnectLocation({
          latitude: connect.lastLocation.latitude,
          longitude: connect.lastLocation.longitude,
          timestamp: connect.lastLocation.timestamp || Date.now(),
        });
      } else {
        setConnectLocation(null);
      }
    } finally {
      setLoadingUserInfo(false);
    }
  }, [connect]);

  const uploadImageAsset = async (asset: {
    uri: string;
    fileName?: string | null;
    mimeType?: string | null;
    type?: string | null;
  }) => {
    const normalizedAsset = normalizeImageAsset(asset);
    setIsUploading(true);
    setUploadProgress(0);
    setPendingAttachmentLocal(normalizedAsset.uri);

    try {
      if (viaLan && !secureModeRef.current) {
        const kept = await keepForNearby(normalizedAsset.uri, normalizedAsset.fileName);
        setPendingAttachment(kept);
        setPendingAttachmentLocal(kept);
        return;
      }
      const secureUrl = await uploadChatFile(
        'image',
        {
          uri: normalizedAsset.uri,
          name: normalizedAsset.fileName,
          mimeType: normalizedAsset.mimeType,
        },
        String(connect?._id || ''),
        {
          onProgress: fraction =>
            updateUploadProgressState({ loaded: fraction, total: 1 }, setUploadProgress),
        },
      );

      setUploadProgress(100);
      setPendingAttachment(secureUrl);
      setPendingAttachmentLocal(normalizedAsset.uri);
    } catch (err: any) {
      console.error('Attachment upload error:', err?.message || err);
      Alert.alert('Upload failed', err?.response?.data?.error || 'Could not upload the image.');
      setPendingAttachment(null);
      setPendingAttachmentLocal(null);
    } finally {
      setIsUploading(false);
      setTimeout(() => {
        setUploadProgress(prev => (prev === 100 ? null : prev));
      }, 250);
    }
  };

  const pasteImageFromClipboard = async () => {
    if (isUploading || !isConnected) return;

    try {
      const clipboardImage = await Clipboard.getImageAsync({ format: 'png' });
      if (!clipboardImage?.data) {
        Alert.alert('No image found', 'Copy an image first, then try again.');
        return;
      }

      const base64 = clipboardImage.data.replace(
        /^data:image\/png;base64,/,
        '',
      );
      const cacheDirectory =
        FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!cacheDirectory)
        throw new Error('No writable cache directory available');

      const uri = `${cacheDirectory}clipboard-${Date.now()}.png`;
      await FileSystem.writeAsStringAsync(uri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      setShowAttachTray(false);
      await uploadImageAsset({
        uri,
        fileName: 'clipboard-image.png',
        mimeType: 'image/png',
      });
    } catch (err: any) {
      console.error('Clipboard image error:', err?.message || err);
      Alert.alert(
        'Paste failed',
        'Could not paste an image from the clipboard.',
      );
    }
  };

  const pickAndUploadImage = async (fromCamera: boolean) => {
    try {
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          return Alert.alert(
            'Camera permission',
            'Please allow camera access to take a photo.',
          );
        }
      }
      const result: any = fromCamera
        ? await ImagePicker.launchCameraAsync({
            ...compatibleImagePickerOptions,
            quality: 0.85,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            ...compatibleImagePickerOptions,
            selectionLimit: 1,
          });

      if (result.canceled) return;
      const asset =
        result.assets && result.assets[0]
          ? normalizeImageAsset(result.assets[0])
          : undefined;
      if (!asset?.uri) return;
      await uploadImageAsset(asset);
    } catch (err: any) {
      console.error('Image picker error:', err?.message || err);
      setPendingAttachment(null);
      setPendingAttachmentLocal(null);
    }
  };

  const uploadFileAsset = async (asset: {
    uri: string;
    name?: string | null;
    mimeType?: string | null;
    file?: globalThis.File;
  }) => {
    try {
      setIsUploading(true);
      setUploadProgress(0);
      const image = asset.mimeType?.startsWith('image/');
      setPendingAttachmentLocal(image ? asset.uri : null);

      if (viaLan && !secureModeRef.current) {
        const kept = await keepForNearby(asset.uri, asset.name);
        setPendingAttachment(kept);
        setPendingAttachmentLocal(image ? kept : null);
        setShowAttachTray(false);
        return;
      }
      const secureUrl = await uploadChatFile('file', asset, String(connect?._id || ''), {
        onProgress: fraction => setUploadProgress(Math.floor(fraction * 100)),
      });
      setUploadProgress(100);
      setPendingAttachment(secureUrl);
      setPendingAttachmentLocal(image ? asset.uri : null);
      setShowAttachTray(false);
    } catch (err: any) {
      console.error('File upload error:', err?.message || err);
      Alert.alert('Upload failed', err?.response?.data?.error || 'Could not upload the file.');
      setPendingAttachment(null);
      setPendingAttachmentLocal(null);
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const pickAndUploadFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync();
      if (!result.canceled) await uploadFileAsset(result.assets[0]);
    } catch {
      Alert.alert('File picker unavailable', 'Could not select a file.');
    }
  };

  const pickAndUploadVideo = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        ...compatibleImagePickerOptions,
        mediaTypes: ['videos'],
        selectionLimit: 1,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      await uploadFileAsset({
        uri: asset.uri,
        name: asset.fileName,
        mimeType: asset.mimeType,
        file: asset.file,
      });
    } catch {
      Alert.alert('Video picker unavailable', 'Could not select a video.');
    }
  };

  const toggleAttachTray = () => {
    if (isUploading || !isConnected) return;
    setShowMicMenu(false);
    setEmojiPanelOpen(false);
    setEditReactionOpen(false);
    setShowAttachTray(prev => !prev);
  };

  const handleMicButtonClick = () => {
    if (isUploadingAudio) return;
    if (isRecording) {
      stopRecording(true);
      return;
    }
    if (isTranscribing) {
      stopTranscription();
      return;
    }
    setShowAttachTray(false);
    setEmojiPanelOpen(false);
    setMicMenuView('main');
    setShowMicMenu(prev => !prev);
  };

  const startLiveTranscribe = async (langCode: string) => {
    setShowMicMenu(false);
    setMicMenuView('main');
    setShowAttachTray(false);
    await stopVoicePlaybackRef.current?.();
    if (isRecording) {
      await stopRecording(false);
    }
    if (!isTranscribeSupported) {
      Alert.alert(
        'Live transcription',
        'Live transcription is not available right now. Check your connection and try again.',
      );
      return;
    }
    setTranscribeLang(langCode);
    setTranscribeInterim('');
    transcribeBaseRef.current = String(inputTextRef.current || '').trim();
    const started = await startTranscription(langCode);
    if (started) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      Alert.alert(
        'Live transcription',
        'Could not start live transcription. Please allow microphone access and try again.',
      );
    }
  };

  const startVoiceMessage = () => {
    setShowMicMenu(false);
    setMicMenuView('main');
    setShowAttachTray(false);
    startRecording();
  };

  const composerIconBtn = (active?: boolean) => ({
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: active
      ? `${chatTheme.colors.accent}33`
      : chatTheme.colors.recvBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: active ? chatTheme.colors.accent : chatTheme.colors.recvBorder,
    ...(COMPOSER_RIM ? { boxShadow: COMPOSER_RIM } : null),
  });

  const startReply = (message: Message) => {
    setSelectedMessage(message);
    setReplyingTo(message);
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const scrollToMessage = (messageId: string) => {
    const chronologicalIndex = messages.findIndex(m => m._id === messageId);
    if (chronologicalIndex !== -1) {
      const index = messages.length - 1 - chronologicalIndex;
      setHighlightedMessageId(messageId);
      try {
        flatListRef.current?.scrollToIndex({
          index,
          animated: true,
          viewPosition: 0.5,
        });
      } catch (e) {
        // Fallback handled by onScrollToIndexFailed
      }
      setTimeout(() => setHighlightedMessageId(null), 2000);
    } else {
      Alert.alert('Not found', 'Original message is not loaded.');
    }
  };

  const findConversationSearchMatches = useCallback(
    (rawQuery: string) => {
      const normalizedQuery = rawQuery.trim().toLowerCase();
      if (!normalizedQuery) {
        return [] as string[];
      }

      return messages
        .filter(message => {
          const searchableChunks = [
            message.message,
            message.attachment,
            message.parent?.message,
            message.parent?.attachment,
            message.senderId,
          ]
            .filter(Boolean)
            .map(value => String(value).toLowerCase());

          return searchableChunks.some(chunk =>
            chunk.includes(normalizedQuery),
          );
        })
        .map(message => String(message._id));
    },
    [messages],
  );

  const runConversationSearch = useCallback(
    (nextQuery?: string, shouldFocusFirst = true) => {
      const trimmedQuery = (nextQuery ?? searchQuery).trim();
      if (!trimmedQuery) {
        setSearchResultIds([]);
        setSearchResultIndex(0);
        return;
      }

      const matches = findConversationSearchMatches(trimmedQuery);
      setSearchResultIds(matches);
      if (!matches.length) {
        setSearchResultIndex(0);
        Alert.alert('No matches', `No messages match “${trimmedQuery}”.`);
        return;
      }

      const targetIndex = shouldFocusFirst ? 0 : searchResultIndex;
      const safeIndex = Math.min(targetIndex, matches.length - 1);
      setSearchResultIndex(safeIndex);
      scrollToMessage(matches[safeIndex]);
    },
    [findConversationSearchMatches, searchQuery, searchResultIndex],
  );

  const moveToNextSearchResult = useCallback(
    (direction: 1 | -1) => {
      if (!searchResultIds.length) return;
      const nextIndex =
        (searchResultIndex + direction + searchResultIds.length) %
        searchResultIds.length;
      setSearchResultIndex(nextIndex);
      scrollToMessage(searchResultIds[nextIndex]);
    },
    [searchResultIds, searchResultIndex],
  );

  const loadOldMessages = useCallback(async () => {
    if (!connect?._id || !myProfile?._id) return;
    if (!hasMoreMessagesRef.current) return;
    if (!hasInitialScrolledRef.current) return;
    if (loadingOlderRef.current || isInitialLoadingRef.current) return;

    const oldestMessage = messagesRef.current[0];
    const beforeTimestamp = toTimestampIso(
      oldestMessage?.timestamp || (oldestMessage as any)?.createdAt,
    );
    if (!beforeTimestamp) return;

    const requestConnect = String(connect._id);
    const isStale = () => activeConnectIdRef.current !== requestConnect;
    loadingOlderRef.current = true;
    setIsLoadingOldMessages(true);

    try {
      const response = await fetchOldMessages(
        myProfile._id,
        requestConnect,
        beforeTimestamp,
        MESSAGES_PER_PAGE,
      );
      // Another chat was opened meanwhile: these belong to the old one.
      if (isStale()) return;
      const older = (response.messages || []).filter(msg =>
        isConversationMessage(msg, myProfile._id, requestConnect),
      );
      if (older.length === 0) {
        setHasMoreMessages(false);
        hasMoreMessagesRef.current = false;
        loadingOlderRef.current = false;
        return;
      }

      const existingIds = new Set(
        messagesRef.current.map(msg => String(msg._id)),
      );
      const uniqueOlder = older.filter(
        msg => !existingIds.has(String(msg._id)),
      );
      if (uniqueOlder.length === 0) {
        setHasMoreMessages(response.hasMore);
        hasMoreMessagesRef.current = response.hasMore;
        loadingOlderRef.current = false;
        return;
      }

      setMessages(prev =>
        [...uniqueOlder, ...prev].sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
        ),
      );
      setHasMoreMessages(response.hasMore);
      hasMoreMessagesRef.current = response.hasMore;
    } catch (error) {
      loadingOlderRef.current = false;
      console.error('Error loading older messages:', error);
    } finally {
      if (!isStale()) {
        loadingOlderRef.current = false;
        setIsLoadingOldMessages(false);
      }
    }
  }, [connect?._id, myProfile?._id, fetchOldMessages]);

  const handleScroll = useCallback(
    (event: any) => {
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      const maxScroll = Math.max(
        0,
        contentSize.height - layoutMeasurement.height,
      );
      // Inverted list: offset 0 is the latest messages (visual bottom).
      isNearBottomRef.current = contentOffset.y <= NEAR_BOTTOM_PX;
      scrollOffsetRef.current = contentOffset.y;
      contentSizeRef.current = contentSize.height;
      viewportHeightRef.current = layoutMeasurement.height;

      if (!hasInitialScrolledRef.current) {
        if (isNearBottomRef.current) {
          markInitialScrolled();
        }
        return;
      }

      if (loadingOlderRef.current || maxScroll <= 0) return;
      if (
        contentOffset.y >=
        maxScroll * (1 - LOAD_OLDER_SCROLL_PERCENT / 100)
      ) {
        loadOldMessages();
      }
    },
    [loadOldMessages, markInitialScrolled],
  );

  const handleContentSizeChange = useCallback(
    (_w: number, h: number) => {
      contentSizeRef.current = h;
      if (
        !hasInitialScrolledRef.current &&
        messagesRef.current.length > 0 &&
        !isInitialLoadingRef.current
      ) {
        scrollToBottom(false);
        return;
      }
      if (pendingFollowLatestRef.current || isNearBottomRef.current) {
        if (loadingOlderRef.current) return;
        const animated = pendingFollowLatestRef.current;
        pendingFollowLatestRef.current = false;
        scrollToBottom(animated);
      }
    },
    [scrollToBottom],
  );

  const renderLeftReplyAction = () => (
    <View style={{ width: 64, justifyContent: 'center', alignItems: 'center' }}>
      <View
        style={{
          backgroundColor: themeColors.gray[200],
          borderRadius: 20,
          padding: 8,
        }}
      >
        <Icon name="reply" size={20} color={themeColors.primary} />
      </View>
    </View>
  );

  const renderPendingMessage = ({ item }: { item: Message }) => {
    const isMyMessage = item.senderId === myProfile?._id;
    const bgColor = themeColors.surface.secondary;

    return (
      <View
        style={{
          marginBottom: 8,
          marginHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'flex-end',
          justifyContent: isMyMessage ? 'flex-end' : 'flex-start',
        }}
      >
        {!isMyMessage && (
          <View style={{ marginRight: 8, marginBottom: 2 }}>
            <SkeletonBlock width={36} height={36} borderRadius={18} />
          </View>
        )}

        <View
          style={{
            flex: 1,
            maxWidth: isMyMessage ? '75%' : '78%',
            alignItems: isMyMessage ? 'flex-end' : 'flex-start',
          }}
        >
          <View
            style={{
              backgroundColor: bgColor,
              borderRadius: 18,
              borderBottomLeftRadius: isMyMessage ? 18 : 4,
              borderBottomRightRadius: isMyMessage ? 4 : 18,
              paddingHorizontal: 12,
              paddingVertical: 8,
              minWidth: Math.max(120, (item.message?.length || 100) * 10),
              maxWidth: isMyMessage ? '75%' : '78%',
            }}
          >
            <View style={{ height: 20, justifyContent: 'center' }}>
              <SkeletonBlock width="70%" height={11} borderRadius={6} />
            </View>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'flex-end',
                alignItems: 'center',
                marginTop: 4,
              }}
            >
              <SkeletonBlock width={35} height={7} borderRadius={4} />
              {isMyMessage && (
                <SkeletonBlock
                  width={10}
                  height={10}
                  borderRadius={5}
                  style={{ marginLeft: 6 }}
                />
              )}
            </View>
          </View>
        </View>

        {isMyMessage && (
          <View style={{ marginLeft: 8, marginBottom: 2 }}>
            <SkeletonBlock width={36} height={36} borderRadius={18} />
          </View>
        )}
      </View>
    );
  };

  // Only the state of a secure message is kept in the list, never its content.
  const handleSecureStateChange = useCallback(
    (messageId: string, state: SecureState, openedAt?: string | null) => {
      setMessages(prev =>
        prev.map(msg =>
          String(msg._id) === String(messageId)
            ? {
                ...msg,
                secure: {
                  ...(msg.secure || {}),
                  state,
                  openedAt: openedAt || msg.secure?.openedAt || null,
                },
              }
            : msg,
        ),
      );
    },
    [],
  );

  const renderMessage = ({ item, index }: { item: Message; index: number }) => {
    const isMyMessage = item.senderId === myProfile?._id;
    // What came while the chat is open moves once (see lib/motion isFresh).
    const motionId = String(item.tempId || item._id);
    const shownFor = Date.now() - firstSeenAt(`msg:${motionId}`);
    const isNewMessage = isFresh(
      `new:${motionId}`,
      Boolean(item.isOptimistic) ||
        Date.now() - new Date(item.timestamp || 0).getTime() < 15000,
    );
    const hasLongText =
      typeof item.message === 'string' && item.message.trim().length > 200;
    const isExpanded = Boolean(expandedMessageIds[item._id]);
    const group = groupInfo(listData, index);
    const sentAt = messageTime(item);
    const hasReacts = normalizeMessageReactions(item.reacts).length > 0;
    const gameInvite = gameOfMessage(item);
    const isHighlighted = highlightedMessageId === item._id;
    // Text that is only the photo's file name is not shown.
    const captionText = isFileNameCaption(item.message, item.attachment)
      ? ''
      : String(item.message || '');
    const hasPhoto =
      typeof item.attachment === 'string' &&
      !isSecureMessage(item) &&
      item.messageType !== 'audio' &&
      (driveChatFile(item.attachment)?.[2] === 'image' ||
        (!driveChatFile(item.attachment) && isValidImageUrl(item.attachment)));
    // A photo alone: the card is the picture itself, no frame around it.
    const isPhotoOnly = hasPhoto && !captionText.trim() && !item.parent;
    // A photo with a caption: the card stays as wide as the picture.
    const PHOTO_WIDTH = 220;
    const showMeta =
      group.last || isPhotoOnly || Boolean(item.isEdited) || Boolean(item.sendFailed);
    const metaColor = isPhotoOnly
      ? '#ffffff'
      : isMyMessage
      ? 'rgba(255,255,255,0.78)'
      : chatTheme.colors.meta;
    // Joined corners inside a group, round ends at its top and bottom.
    const BIG = 20;
    const SMALL = 6;
    const bubbleShape = isMyMessage
      ? {
          borderTopLeftRadius: BIG,
          borderBottomLeftRadius: BIG,
          borderTopRightRadius: group.first ? BIG : SMALL,
          borderBottomRightRadius: group.last ? BIG : SMALL,
        }
      : {
          borderTopRightRadius: BIG,
          borderBottomRightRadius: BIG,
          borderTopLeftRadius: group.first ? BIG : SMALL,
          borderBottomLeftRadius: group.last ? BIG : SMALL,
        };
    const dayChip = group.newDay ? (
      <DayChip label={dayLabel(sentAt)} textColor={chatTheme.colors.meta} />
    ) : null;

    // Call notes sit in the middle as a small glass pill.
    if (item.messageType === 'call' && !isSecureMessage(item)) {
      const missed = item.callEvent === 'missed';
      const video = item.callType === 'video';
      const label =
        item.message ||
        (missed
          ? video
            ? 'Missed video call'
            : 'Missed audio call'
          : video
          ? 'Video call ended'
          : 'Audio call ended');
      return (
        <MessageAppear
          ids={[item._id, item.tempId]}
          time={sentAt}
          fromRight={isMyMessage}
        >
          {dayChip}
          <Pressable
            onLongPress={event => handleMessageLongPress(item, event)}
            delayLongPress={250}
            accessibilityLabel={`${label}, ${shortTime(sentAt)}`}
            style={{ alignItems: 'center', marginVertical: 8 }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingLeft: 6,
                paddingRight: 14,
                paddingVertical: 6,
                borderRadius: 20,
                backgroundColor: 'rgba(255,255,255,0.08)',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: 'rgba(255,255,255,0.16)',
                borderTopColor: 'rgba(255,255,255,0.26)',
              }}
            >
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: missed
                    ? 'rgba(248,113,113,0.18)'
                    : `${chatTheme.colors.accent}26`,
                }}
              >
                <Icon
                  name={
                    missed
                      ? video
                        ? 'missed-video-call'
                        : 'phone-missed'
                      : video
                      ? 'videocam'
                      : 'call'
                  }
                  size={16}
                  color={missed ? '#f87171' : chatTheme.colors.accent}
                />
              </View>
              <Text
                style={{
                  color: chatTheme.colors.recvText,
                  fontSize: 13.5,
                  fontWeight: '600',
                }}
              >
                {label}
              </Text>
              <Text style={{ color: chatTheme.colors.meta, fontSize: 11.5 }}>
                {shortTime(sentAt)}
              </Text>
            </View>
          </Pressable>
        </MessageAppear>
      );
    }

    return (
      <MessageAppear
        ids={[item._id, item.tempId]}
        time={sentAt}
        fromRight={isMyMessage}
      >
        {dayChip}
        <SwipeToReply
          onReply={() => startReply(item)}
          accent={chatTheme.colors.accent}
        >
        <Pressable
          onLongPress={event => handleMessageLongPress(item, event)}
          delayLongPress={250}
          style={({ pressed }) => ({
            overflow: 'visible',
            transform: [{ scale: pressed ? 0.985 : 1 }],
          })}
        >
          <View
            style={{
              marginTop: group.first ? 8 : 2,
              marginBottom: hasReacts ? 16 : 0,
              marginHorizontal: 10,
              flexDirection: 'row',
              alignItems: 'flex-end',
              justifyContent: isMyMessage ? 'flex-end' : 'flex-start',
              overflow: 'visible',
              zIndex: hasReacts ? 10 : 0,
              elevation: hasReacts ? 10 : 0,
            }}
          >
            {!isMyMessage && (
              <View style={{ width: 28, marginRight: 6, marginBottom: 1 }}>
                {group.last ? (
                  <UserPP
                    image={connect?.profilePic}
                    isActive={false}
                    size={28}
                  />
                ) : null}
              </View>
            )}

            <View
              style={{
                maxWidth: '80%',
                alignItems: isMyMessage ? 'flex-end' : 'flex-start',
              }}
            >
              <View
                style={{
                  backgroundColor: isPhotoOnly
                    ? 'transparent'
                    : isMyMessage
                    ? chatTheme.colors.sentBg
                    : chatTheme.colors.recvBg,
                  paddingHorizontal: isPhotoOnly ? 0 : hasPhoto ? 4 : 13,
                  paddingVertical: isPhotoOnly ? 0 : hasPhoto ? 4 : 8,
                  ...bubbleShape,
                  borderWidth: isHighlighted
                    ? 1.5
                    : isPhotoOnly
                    ? 0
                    : StyleSheet.hairlineWidth,
                  borderColor: isHighlighted
                    ? chatTheme.colors.accent
                    : isMyMessage
                    ? chatTheme.colors.sentBorder
                    : chatTheme.colors.recvBorder,
                  ...(BUBBLE_RIM && !isPhotoOnly ? { boxShadow: BUBBLE_RIM } : null),
                  ...(isMyMessage && !isPhotoOnly
                    ? { backgroundImage: BUBBLE_SHEEN }
                    : null),
                  position: 'relative',
                  overflow: 'visible',
                  zIndex: hasReacts ? 11 : 0,
                  elevation: hasReacts ? 11 : 0,
                }}
              >
                {item.parent ? (
                  <TouchableOpacity
                    onPress={() =>
                      item.parent?._id && scrollToMessage(item.parent._id)
                    }
                    activeOpacity={0.7}
                    style={{
                      marginBottom: 8,
                      paddingVertical: 8,
                      paddingHorizontal: 10,
                      borderLeftWidth: 3,
                      borderLeftColor: chatTheme.colors.accent,
                      backgroundColor: 'rgba(0,0,0,0.18)',
                      borderRadius: 8,
                      flexDirection: 'row',
                      alignItems: 'center',
                    }}
                  >
                    {typeof item.parent.attachment === 'string' &&
                    isValidImageUrl(item.parent.attachment) ? (
                      <Image
                        source={{ uri: sizedImage(item.parent.attachment, 48) }}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 6,
                          marginRight: 8,
                        }}
                      />
                    ) : null}
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 11,
                          fontWeight: '700',
                          marginBottom: 2,
                        }}
                      >
                        {String(item.parent.senderId) === String(myProfile?._id)
                          ? 'You'
                          : connect?.fullName || 'Reply'}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: 'rgba(255,255,255,0.82)',
                          fontSize: 12,
                        }}
                      >
                        {getMessageSnippet(item.parent)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null}

                {/* Secure (vanishing) messages */}
                {isSecureMessage(item) ? (
                  <SecureMessageBubble
                    msg={item}
                    isMine={isMyMessage}
                    senderName={connect?.fullName || ''}
                    senderPic={connect?.profilePic}
                    textColor={
                      isMyMessage
                        ? chatTheme.colors.sentText
                        : chatTheme.colors.recvText
                    }
                    metaColor={
                      isMyMessage
                        ? 'rgba(255,255,255,0.72)'
                        : chatTheme.colors.meta
                    }
                    accentColor={chatTheme.colors.accent}
                    onStateChange={handleSecureStateChange}
                  />
                ) : gameInvite ? (
                  <GameInviteCard
                    game={gameInvite.game}
                    isMine={isMyMessage}
                    textColor={isMyMessage ? chatTheme.colors.sentText : chatTheme.colors.recvText}
                    metaColor={isMyMessage ? 'rgba(255,255,255,0.78)' : chatTheme.colors.meta}
                    accentColor={chatTheme.colors.accent}
                    // Whoever was invited takes the seat; the host is in the game already.
                    onOpen={() => (navigation as any).navigate(...gameRoute(gameInvite.game, gameInvite.gameId, !isMyMessage))}
                  />
                ) : item.messageType === 'audio' ||
                  isAudioUrl(item.attachment || '') ? (
                  /* Audio messages */
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      minWidth: 200,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => togglePlay(item)}
                      accessibilityLabel={
                        playingId === item._id
                          ? 'Pause voice message'
                          : 'Play voice message'
                      }
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        borderWidth: 2,
                        borderColor: isMyMessage
                          ? themeColors.border.muted
                          : themeColors.border.subtle,
                        backgroundColor: isMyMessage
                          ? 'rgba(255,255,255,0.15)'
                          : isDarkMode
                          ? 'rgba(255,255,255,0.1)'
                          : 'rgba(0,0,0,0.05)',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 10,
                      }}
                    >
                      <Icon
                        name={playingId === item._id ? 'pause' : 'play-arrow'}
                        size={22}
                        color={
                          isMyMessage
                            ? chatTheme.colors.sentText
                            : chatTheme.colors.recvText
                        }
                      />
                    </TouchableOpacity>
                    <Slider
                      style={{ flex: 1, height: 30, marginHorizontal: 8 }}
                      minimumValue={0}
                      maximumValue={Math.max(
                        1,
                        Math.floor(
                          playingProgress[item._id]?.duration ||
                            item.duration ||
                            0,
                        ),
                      )}
                      value={Math.floor(
                        playingProgress[item._id]?.current || 0,
                      )}
                      minimumTrackTintColor={
                        isMyMessage
                          ? chatTheme.colors.sentText
                          : chatTheme.colors.accent
                      }
                      maximumTrackTintColor={
                        isMyMessage
                          ? `${chatTheme.colors.sentText}59`
                          : `${chatTheme.colors.recvText}59`
                      }
                      thumbTintColor={
                        isMyMessage
                          ? chatTheme.colors.sentText
                          : chatTheme.colors.accent
                      }
                      onSlidingComplete={val => seekTo(item, Number(val))}
                    />
                    <Text
                      style={{
                        color: isMyMessage
                          ? chatTheme.colors.sentText
                          : chatTheme.colors.recvText,
                        fontSize: 11,
                        marginLeft: 6,
                        fontWeight: '600',
                        fontVariant: ['tabular-nums'],
                        minWidth: 78,
                        textAlign: 'right',
                      }}
                    >
                      {formatSecs(playingProgress[item._id]?.current || 0)} /{' '}
                      {formatSecs(
                        playingProgress[item._id]?.duration ||
                          item.duration ||
                          0,
                      )}
                    </Text>
                  </View>
                ) : !captionText.trim() ? null : (
                  /* Text messages */
                  <View
                    style={
                      hasPhoto
                        ? {
                            maxWidth: PHOTO_WIDTH,
                            paddingHorizontal: 8,
                            paddingTop: 4,
                            paddingBottom: 6,
                          }
                        : undefined
                    }
                  >
                    <MessageText
                      style={{
                        color: isMyMessage
                          ? chatTheme.colors.sentText
                          : chatTheme.colors.recvText,
                        fontSize: 15,
                        lineHeight: 20,
                      }}
                      numberOfLines={hasLongText && !isExpanded ? 5 : undefined}
                      popKey={isNewMessage ? `text:${motionId}` : undefined}
                    >
                      {captionText}
                    </MessageText>
                    {hasLongText ? (
                      <TouchableOpacity
                        onPress={() =>
                          setExpandedMessageIds(prev => ({
                            ...prev,
                            [item._id]: !Boolean(prev[item._id]),
                          }))
                        }
                        activeOpacity={0.8}
                        style={{ marginTop: 6, alignSelf: 'flex-start' }}
                      >
                        <Text
                          style={{
                            color: isMyMessage
                              ? 'rgba(255,255,255,0.82)'
                              : chatTheme.colors.accent,
                            fontSize: 12,
                            fontWeight: '600',
                          }}
                        >
                          {isExpanded ? 'Show less' : 'Show more'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                )}

                {!isSecureMessage(item) && item.messageType !== 'audio' &&
                  typeof item.attachment === 'string' && driveChatFile(item.attachment) && (
                    <DriveChatAttachment key={item.attachment} reference={item.attachment}
                      color={isMyMessage ? chatTheme.colors.sentText : chatTheme.colors.recvText}
                      onViewPhoto={openImageModal}
                      onLongPress={event => handleMessageLongPress(item, event)} />
                  )}

                {/* Images */}
                {item.attachment && !driveChatFile(item.attachment) &&
                  !isSecureMessage(item) &&
                  isValidImageUrl(item.attachment) &&
                  item.messageType !== 'audio' && (
                    <MessageImage
                      uri={item.attachment}
                      onPress={() => openImageModal(item.attachment)}
                      onLongPress={event => handleMessageLongPress(item, event)}
                    />
                  )}
                {!isSecureMessage(item) && item.messageType !== 'audio' &&
                  typeof item.attachment === 'string' &&
                  /^(https?|file):\/\//i.test(item.attachment) &&
                  !isValidImageUrl(item.attachment) && !isAudioUrl(item.attachment) && (
                    <TouchableOpacity
                      accessibilityRole="link"
                      onLongPress={event => handleMessageLongPress(item, event)}
                      delayLongPress={250}
                      onPress={() => (/^file:/i.test(String(item.attachment))
                        ? saveChatAttachment(String(item.attachment), item.messageType, String(item._id))
                        : Linking.openURL(String(item.attachment))).catch(() => {
                        Alert.alert('Attachment unavailable', 'Connect could not open this attachment.');
                      })}
                    >
                      <Text style={{ color: isMyMessage ? chatTheme.colors.sentText : chatTheme.colors.recvText }}>
                        Open attachment
                      </Text>
                    </TouchableOpacity>
                  )}

                {showMeta ? (
                <View
                  style={
                    isPhotoOnly
                      ? {
                          position: 'absolute',
                          right: 8,
                          bottom: 8,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 10,
                          backgroundColor: 'rgba(0,0,0,0.45)',
                        }
                      : {
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          marginTop: 3,
                          gap: 4,
                          paddingHorizontal: hasPhoto ? 8 : 0,
                          paddingBottom: hasPhoto ? 4 : 0,
                        }
                  }
                >
                  <Text
                    style={{
                      color: metaColor,
                      fontSize: 10.5,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {shortTime(sentAt) || getMessageTime(item.timestamp)}
                  </Text>
                  {item.isEdited && !isSecureMessage(item) ? (
                    <Text
                      accessibilityLabel="Edited"
                      style={{
                        color: metaColor,
                        fontSize: 10.5,
                        fontStyle: 'italic',
                      }}
                    >
                      edited
                    </Text>
                  ) : null}
                  {isMyMessage && item.sendFailed ? (
                    <TouchableOpacity
                      onPress={() => {
                        setMessages(prev =>
                          prev.filter(
                            m => m._id !== item._id && m.tempId !== item.tempId,
                          ),
                        );
                        sendMessage({ message: item.message });
                      }}
                    >
                      <Icon name="error-outline" size={14} color="#fecaca" />
                    </TouchableOpacity>
                  ) : isMyMessage ? (
                    <Icon
                      name={item.isSeen ? 'done-all' : 'done'}
                      size={14}
                      color={
                        item.isSeen
                          ? chatTheme.colors.accent
                          : 'rgba(255,255,255,0.75)'
                      }
                    />
                  ) : null}
                </View>
                ) : null}
                {hasReacts ? (
                  <View
                    style={{
                      position: 'absolute',
                      bottom: -15,
                      right: isMyMessage ? 10 : undefined,
                      left: isMyMessage ? undefined : 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: glassFill(themeColors.surface.primary),
                      borderRadius: 14,
                      paddingHorizontal: 6,
                      paddingVertical: 3,
                      borderWidth: 1,
                      borderColor: glassHairline(themeColors),
                      shadowColor: '#000',
                      shadowOpacity: 0.18,
                      shadowRadius: 4,
                      overflow: 'visible',
                      zIndex: 20,
                      elevation: 20,
                    }}
                  >
                    {Object.entries(
                      normalizeMessageReactions(item.reacts).reduce<
                        Record<string, number>
                      >((counts, reaction) => {
                        counts[reaction.type] =
                          (counts[reaction.type] || 0) + 1;
                        return counts;
                      }, {}),
                    )
                      .slice(0, 4)
                      .map(([emoji, count]) => (
                        <View
                          key={emoji}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            marginHorizontal: 2,
                          }}
                        >
                          <EmojiReact
                            emoji={emoji}
                            size={18}
                            fresh={isFresh(`react:${motionId}:${emoji}`, shownFor > 600)}
                            freshKey={`react:${motionId}:${emoji}`}
                          />
                          {count > 1 ? (
                            <Text
                              style={{
                                fontSize: 10,
                                marginLeft: 3,
                                color: themeColors.text.secondary,
                              }}
                            >
                              {count}
                            </Text>
                          ) : null}
                        </View>
                      ))}
                  </View>
                ) : null}
              </View>
            </View>

          </View>
        </Pressable>
        </SwipeToReply>
      </MessageAppear>
    );
  };

  const renderTypingIndicator = () => {
    if (!isTyping) return null;

    return (
      <View
        style={{
          marginHorizontal: 10,
          marginTop: 4,
          marginBottom: 8,
          flexDirection: 'row',
          alignItems: 'flex-end',
          zIndex: 3,
        }}
      >
        <UserPP image={connect?.profilePic} isActive={false} size={28} />
        <View
          style={{
            marginLeft: 6,
            backgroundColor: chatTheme.colors.recvBg,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: 20,
            maxWidth: '78%',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: chatTheme.colors.recvBorder,
          }}
        >
          {typingMessage ? (
            <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 20 }}>
              {typingMessage}
            </Text>
          ) : (
            <TypingDots color={chatTheme.colors.accent || '#ffffff'} />
          )}
        </View>
      </View>
    );
  };

  const renderEmptyConversation = () => (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 28,
        transform: [{ scaleY: -1 }],
      }}
    >
      <UserPP
        image={connect?.profilePic}
        isActive={isConnectOnline}
        size={88}
      />
      <Text
        style={{
          color: '#FFFFFF',
          fontSize: 20,
          fontWeight: '700',
          marginTop: 16,
          textAlign: 'center',
        }}
      >
        {connect?.fullName || 'This user'}
      </Text>
      <Text
        style={{
          color: chatTheme.colors.meta,
          fontSize: 14,
          marginTop: 6,
          textAlign: 'center',
        }}
      >
        No messages yet. Say hello to start the conversation!
      </Text>
    </View>
  );

  const renderLoadingOldMessages = () => {
    if (!isLoadingOldMessages) return null;

    return (
      <View
        style={{
          paddingVertical: 10,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator
          size="small"
          color={chatTheme.colors.accent || '#ffffff'}
        />
      </View>
    );
  };

  const renderBlockedMessage = () => {
    if (!isBlockedByConnect) return null;

    return (
      <View
        style={{
          backgroundColor: glassFill(themeColors.surface.header),
          borderTopWidth: 1,
          borderTopColor: glassHairline(themeColors),
          paddingHorizontal: 16,
          paddingVertical: 20,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: themeColors.status.error + '15',
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 25,
            borderWidth: 1,
            borderColor: themeColors.status.error + '30',
          }}
        >
          <Icon name="block" size={24} color={themeColors.status.error} />
          <Text
            style={{
              color: themeColors.status.error,
              fontSize: 16,
              fontWeight: '600',
              marginLeft: 8,
            }}
          >
            {connect?.fullName || 'This user'} blocked you
          </Text>
        </View>
        <Text
          style={{
            color: themeColors.text.secondary,
            fontSize: 12,
            marginTop: 8,
            textAlign: 'center',
          }}
        >
          You can't send messages to this person
        </Text>
      </View>
    );
  };

  const renderSelfBlockedMessage = () => {
    if (!isBlocked) return null;
    return (
      <View
        style={{
          backgroundColor: glassFill(themeColors.surface.header),
          borderTopWidth: 1,
          borderTopColor: glassHairline(themeColors),
          paddingHorizontal: 16,
          paddingVertical: 20,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: themeColors.status.error + '15',
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 25,
            borderWidth: 1,
            borderColor: themeColors.status.error + '30',
          }}
        >
          <Icon name="block" size={24} color={themeColors.status.error} />
          <Text
            style={{
              color: themeColors.status.error,
              fontSize: 16,
              fontWeight: '600',
              marginLeft: 8,
            }}
          >
            You blocked {connect?.fullName || 'this user'}
          </Text>
        </View>
        <Text
          style={{
            color: themeColors.text.secondary,
            fontSize: 12,
            marginTop: 8,
            textAlign: 'center',
          }}
        >
          Unblock to send messages
        </Text>
      </View>
    );
  };

  // Show full skeletons if no connect or profile data
  if (!connect?._id || !myProfile?._id) {
    return (
      <View
        style={{ flex: 1, backgroundColor: themeColors.background.primary }}
      >
        <ChatPageSkeleton count={14} />
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        width: '100%',
        backgroundColor: chatTheme.colors.headerBg,
      }}
    >
      {/* The chat is dark in both app themes, so the clock and icons stay white. */}
      {isFocused ? <StatusBar barStyle="light-content" /> : null}
      {/* The wallpaper runs behind the glass header and the message box. */}
            {wallpaper.type === 'image' ? (
              <ImageBackground
                source={{ uri: screenImage(wallpaper.value) }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                }}
                resizeMode="cover"
              />
            ) : (
              <ChatWallpaperFill wallpaper={wallpaper} />
            )}
            {chatAppearance.showBackgroundOverlay !== false ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: chatTheme.colors.overlay,
                  zIndex: 0,
                }}
              />
            ) : null}
      <Pressable
        onPress={dismissKeyboard}
        onLayout={e => {
          const next = e.nativeEvent.layout.height;
          if (next > 0 && Math.abs(next - headerHeight) > 1) setHeaderHeight(next);
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 16,
          paddingVertical: 8,
          paddingTop:
            minimizedCalls.length > 0
              ? insets.top +
                MINIMIZED_CALL_BAR_TOP_GAP +
                MINIMIZED_CALL_BAR_HEIGHT +
                8
              : Math.max(insets.top, 8) + 10,
          paddingBottom: 10,
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 80,
          // Nearly solid: nothing blurs what is behind, so a see-through
          // header let the messages show through the name and the clock.
          backgroundColor: withAlpha(chatTheme.colors.headerBg, 0.96),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: 'rgba(255,255,255,0.12)',
        }}
      >
        <TouchableOpacity
          onPress={() =>
            navigation.navigate('Message', { screen: 'MessageList' })
          }
          style={{
            alignItems: 'flex-start',
            justifyContent: 'center',
            marginRight: 5,
          }}
        >
          <Icon name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Open ${connect?.fullName || 'Connect'} profile`}
            onPress={() =>
              navigation.navigate('ConnectProfile', {
                connectId: String(connect?._id),
                connectData: connect,
              })
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <UserPP
              image={connect?.profilePic}
              isActive={isConnectOnline}
              size={35}
            />

            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: '600',
                  color: '#FFFFFF',
                }}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {connect?.fullName || 'Connect'}
              </Text>
              <View style={{ marginTop: 1 }}>
                {isTyping ? (
                  <Text
                    style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}
                    numberOfLines={1}
                  >
                    {typingMessage && typingMessage.length > 0
                      ? typingMessage
                      : 'typing...'}
                  </Text>
                ) : connectEmotion ? (
                  <Text
                    style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}
                    numberOfLines={1}
                  >
                    <Text style={{ fontSize: 18 }}>
                      {connectEmotion.split(' ')[0]}
                    </Text>{' '}
                    {connectEmotion.split(' ').slice(1).join(' ')}
                    {connectExpression && connectExpression !== 'none'
                      ? `  •  ${connectExpression}`
                      : ''}
                    {isConnectOnline
                      ? '  |  Active now'
                      : formatHeaderLastSeen(connectLastSeenIso)
                      ? `  |  Last Seen: ${formatHeaderLastSeen(
                          connectLastSeenIso,
                        )}`
                      : ''}
                  </Text>
                ) : viaLan ? (
                  <Text
                    style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}
                    numberOfLines={1}
                  >
                    On this Wi-Fi, no internet needed
                  </Text>
                ) : isConnectOnline ? (
                  <Text
                    style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}
                  >
                    Active now
                  </Text>
                ) : formatHeaderLastSeen(connectLastSeenIso) ? (
                  <Text
                    style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)' }}
                    numberOfLines={1}
                  >
                    Last Seen: {formatHeaderLastSeen(connectLastSeenIso)}
                  </Text>
                ) : null}
              </View>
            </View>
          </TouchableOpacity>
        </View>

        <View style={{ position: 'relative', marginLeft: 5 }}>
          <TouchableOpacity
            onPress={() => setCallMenuVisible(!callMenuVisible)}
            style={{
              width: 35,
              height: 35,
              borderRadius: 20,
              backgroundColor: chatTheme.colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1001,
            }}
          >
            <Icon name="phone" size={20} color="#041018" />
          </TouchableOpacity>

          {callMenuVisible && (
            <Modal
              visible={callMenuVisible}
              transparent={true}
              animationType="fade"
              onRequestClose={() => setCallMenuVisible(false)}
              statusBarTranslucent={true}
            >
              <Pressable
                style={{
                  flex: 1,
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                }}
                onPress={() => setCallMenuVisible(false)}
              >
                {/* Dropdown Menu positioned above backdrop */}
                <View
                  style={{
                    position: 'absolute',
                    top: Platform.OS === 'ios' ? 100 : 80,
                    right: 16,
                    backgroundColor:
                      Platform.OS === 'ios'
                        ? isDarkMode
                          ? 'rgba(30, 40, 44, 0.98)'
                          : 'rgba(255, 255, 255, 0.98)'
                        : themeColors.surface.header ||
                          themeColors.background.primary ||
                          (isDarkMode ? '#1e282c' : '#FFFFFF'),
                    borderRadius: 16,
                    paddingVertical: 8,
                    minWidth: 200,
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 6 },
                    shadowOpacity: 0.35,
                    shadowRadius: 12,
                    elevation: 15,
                    borderWidth: 1.5,
                    borderColor:
                      themeColors.border.primary ||
                      (isDarkMode
                        ? 'rgba(255, 255, 255, 0.15)'
                        : 'rgba(0, 0, 0, 0.1)'),
                    overflow: 'hidden',
                    // Add subtle background overlay effect
                    ...(Platform.OS === 'android' && {
                      backgroundColor: isDarkMode
                        ? 'rgba(30, 40, 44, 0.98)'
                        : 'rgba(255, 255, 255, 0.98)',
                    }),
                  }}
                  onStartShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                >
                  <TouchableOpacity
                    onPress={() => {
                      setCallMenuVisible(false);
                      handleAudioCall();
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                      borderBottomWidth: 1,
                      borderBottomColor:
                        themeColors.border.primary ||
                        'rgba(255, 255, 255, 0.1)',
                    }}
                    activeOpacity={0.7}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: themeColors.status.success + '25',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 14,
                      }}
                    >
                      <Icon
                        name="call"
                        size={22}
                        color={themeColors.status.success || '#4CAF50'}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '600',
                          color: themeColors.text.primary,
                        }}
                      >
                        Audio Call
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          color: themeColors.text.secondary,
                          marginTop: 2,
                        }}
                      >
                        Start audio call
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setCallMenuVisible(false);
                      handleVideoCall();
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                    }}
                    activeOpacity={0.7}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: themeColors.primary + '25',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 14,
                      }}
                    >
                      <Icon
                        name="videocam"
                        size={22}
                        color={themeColors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '600',
                          color: themeColors.text.primary,
                        }}
                      >
                        Video Call
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          color: themeColors.text.secondary,
                          marginTop: 2,
                        }}
                      >
                        Start video call
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setCallMenuVisible(false);
                      if (!connect?._id) return;
                      openWalkieTalkie({
                        peerId: String(connect._id),
                        peerName: connect.fullName,
                        peerPic: connect.profilePic,
                      });
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                      borderTopWidth: 1,
                      borderTopColor:
                        themeColors.border.primary ||
                        'rgba(255, 255, 255, 0.1)',
                    }}
                    activeOpacity={0.7}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: `${themeColors.primary}20`,
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 14,
                      }}
                    >
                      <Icon name="settings-voice" size={22} color={themeColors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '600',
                          color: themeColors.text.primary,
                        }}
                      >
                        Walkie-talkie
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          color: themeColors.text.secondary,
                          marginTop: 2,
                        }}
                      >
                        Push to talk · works on local Wi-Fi
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </Pressable>
            </Modal>
          )}
        </View>
        <TouchableOpacity
          onPress={openSharedMedia}
          accessibilityRole="button"
          accessibilityLabel="Shared media"
          style={{
            width: 35,
            height: 35,
            borderRadius: 20,
            backgroundColor: 'rgba(255,255,255,0.10)',
            alignItems: 'center',
            justifyContent: 'center',
            marginLeft: 6,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(255,255,255,0.22)',
          }}
        >
          <Icon name="photo-library" size={19} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setOptionMenuVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="More options"
          style={{
            width: 35,
            height: 35,
            borderRadius: 20,
            backgroundColor: 'rgba(255,255,255,0.10)',
            alignItems: 'center',
            justifyContent: 'center',
            marginLeft: 6,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(255,255,255,0.22)',
          }}
        >
          <Icon name="more-vert" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </Pressable>

      <View
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          backgroundColor: 'transparent',
        }}
      >
        <MoodRainbow friendId={friendId} active={isFocused && isAppActive} />
        {isInitialLoading ? (
          <View
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
              backgroundColor: 'transparent',
              paddingTop: headerHeight,
            }}
          >
            <ChatBubblesSkeleton count={14} theme={chatTheme.colors} />
          </View>
        ) : (
          <View
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
              backgroundColor: 'transparent',
            }}
          >
            {isSearchMode ||
            catchUpMessages.length >= CATCH_UP_MIN_UNREAD ? (
              <View style={{ height: headerHeight }} />
            ) : null}
            {chatTheme.loveRain ? (
              <LoveEmojiRain burstId={loveRainBurst} />
            ) : null}
            {isSearchMode ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 10,
                  paddingTop: 10,
                  paddingBottom: 8,
                  backgroundColor: glassFill(themeColors.surface.primary),
                  borderBottomWidth: 1,
                  borderBottomColor: glassHairline(themeColors),
                  zIndex: 4,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: isDarkMode
                      ? 'rgba(255,255,255,0.05)'
                      : 'rgba(0,0,0,0.04)',
                    borderRadius: 12,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                  }}
                >
                  <Icon
                    name="search"
                    size={18}
                    color={themeColors.text.secondary}
                  />
                  <TextInput
                    ref={searchInputRef}
                    value={searchQuery}
                    onChangeText={value => setSearchQuery(value)}
                    onSubmitEditing={() => runConversationSearch(searchQuery)}
                    placeholder="Search messages"
                    placeholderTextColor={themeColors.text.secondary}
                    style={{
                      flex: 1,
                      marginLeft: 8,
                      color: themeColors.text.primary,
                      fontSize: 15,
                      paddingVertical: 0,
                    }}
                    returnKeyType="search"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {searchQuery ? (
                    <TouchableOpacity
                      onPress={() => {
                        setSearchQuery('');
                        setSearchResultIds([]);
                        setSearchResultIndex(0);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Icon
                        name="close"
                        size={18}
                        color={themeColors.text.secondary}
                      />
                    </TouchableOpacity>
                  ) : null}
                </View>

                <TouchableOpacity
                  onPress={() => runConversationSearch(searchQuery)}
                  style={{
                    marginLeft: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: chatTheme.colors.accent,
                  }}
                >
                  <Text
                    style={{
                      color: '#041018',
                      fontWeight: '700',
                      fontSize: 12,
                    }}
                  >
                    Search
                  </Text>
                </TouchableOpacity>

                {searchResultIds.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => moveToNextSearchResult(1)}
                    style={{
                      marginLeft: 6,
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: isDarkMode
                        ? 'rgba(255,255,255,0.06)'
                        : 'rgba(0,0,0,0.04)',
                    }}
                  >
                    <Icon
                      name="keyboard-arrow-down"
                      size={22}
                      color={themeColors.text.primary}
                    />
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  onPress={() => {
                    setIsSearchMode(false);
                    setSearchQuery('');
                    setSearchResultIds([]);
                    setSearchResultIndex(0);
                    setHighlightedMessageId(null);
                  }}
                  style={{
                    marginLeft: 6,
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isDarkMode
                      ? 'rgba(255,255,255,0.06)'
                      : 'rgba(0,0,0,0.04)',
                  }}
                >
                  <Icon
                    name="close"
                    size={20}
                    color={themeColors.text.primary}
                  />
                </TouchableOpacity>
              </View>
            ) : null}
            {!isSearchMode && catchUpMessages.length >= CATCH_UP_MIN_UNREAD ? (
              <CatchUpBanner
                messages={catchUpMessages}
                connectName={connect?.fullName || 'Your connect'}
                isDarkMode={isDarkMode}
                colors={themeColors}
                onDismiss={dismissCatchUp}
              />
            ) : null}
            <ChatListGate version={chatListVersionRef.current}>
              {() => (
            <FlatList
              ref={flatListRef}
              data={listData}
              renderItem={renderMessage}
              keyExtractor={item =>
                item._id || item.tempId || item.timestamp?.toString()
              }
              extraData={`${messages.length}-${isLoadingOldMessages}-${highlightedMessageId}`}
              style={{ flex: 1, zIndex: 2 }}
              contentContainerStyle={{
                flexGrow: 1,
                paddingTop: 10,
                paddingBottom:
                  8 +
                  (isSearchMode ||
                  catchUpMessages.length >= CATCH_UP_MIN_UNREAD
                    ? 0
                    : headerHeight),
              }}
              contentInsetAdjustmentBehavior="never"
              automaticallyAdjustContentInsets={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="never"
              keyboardDismissMode={
                Platform.OS === 'ios' ? 'interactive' : 'on-drag'
              }
              onScrollBeginDrag={dismissKeyboard}
              onTouchStart={() => {
                if (emojiPanelOpen || showAttachTray || showMicMenu) {
                  setEmojiPanelOpen(false);
                  setShowAttachTray(false);
                  setShowMicMenu(false);
                }
              }}
              ListEmptyComponent={renderEmptyConversation}
              ListFooterComponent={renderLoadingOldMessages}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={viewabilityConfigRef.current as any}
              onContentSizeChange={handleContentSizeChange}
              onLayout={() => {
                if (
                  !hasInitialScrolledRef.current &&
                  messages.length > 0 &&
                  !isInitialLoading
                ) {
                  scrollToBottom(false);
                }
              }}
              onEndReached={() => {
                if (skipNextEndReachedRef.current) {
                  skipNextEndReachedRef.current = false;
                  return;
                }
                if (!hasInitialScrolledRef.current) return;
                loadOldMessages();
              }}
              onEndReachedThreshold={0.3}
              onScrollToIndexFailed={info => {
                const wait = new Promise<void>(resolve =>
                  setTimeout(() => resolve(), 200),
                );
                wait.then(() => {
                  flatListRef.current?.scrollToIndex({
                    index: info.index,
                    animated: true,
                  });
                });
              }}
              inverted
              initialNumToRender={14}
              maxToRenderPerBatch={10}
              windowSize={9}
              removeClippedSubviews={false}
            />
              )}
            </ChatListGate>
            {renderTypingIndicator()}
          </View>
        )}

        <Modal
          visible={contextMenuVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setContextMenuVisible(false)}
        >
          <Pressable
            style={{
              flex: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
            }}
            onPress={() => setContextMenuVisible(false)}
          >
            <View
              style={{
                position: 'absolute',
                left: contextMenuPosition.x,
                top: contextMenuUseBottom ? undefined : contextMenuPosition.y,
                bottom: contextMenuUseBottom ? contextMenuBottom : undefined,
                backgroundColor: glassFill(themeColors.surface.primary),
                borderRadius: 12,
                paddingVertical: 8,
                paddingHorizontal: 4,
                shadowColor: '#000',
                shadowOffset: {
                  width: 0,
                  height: 2,
                },
                shadowOpacity: 0.25,
                shadowRadius: 3.84,
                elevation: 5,
                minWidth: 160,
                maxHeight: Dimensions.get('window').height - 80,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 10,
                  paddingBottom: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: glassHairline(themeColors),
                }}
              >
                {QUICK_REACTION_PRESETS.slice(0, 8).map((emoji, index) => {
                  const selected = normalizeMessageReactions(
                    selectedMessage?.reacts,
                  ).some(
                    reaction =>
                      reactionProfileId(reaction) === String(myProfile?._id) &&
                      reaction.type === emoji,
                  );
                  return (
                    <TouchableOpacity
                      key={emoji}
                      onPress={() => likeOrUnlikeMessage(emoji)}
                      accessibilityRole="button"
                      accessibilityLabel={`${
                        selected ? 'Remove' : 'Add'
                      } ${emoji} reaction`}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginHorizontal: 2,
                        backgroundColor: selected
                          ? `${chatTheme.colors.accent}55`
                          : themeColors.surface.secondary,
                        borderWidth: selected ? 1 : 0,
                        borderColor: chatTheme.colors.accent,
                      }}
                    >
                      <PopIn delay={index * 35}>
                        <EmojiReact emoji={emoji} size={26} live />
                      </PopIn>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!isSecureMessage(selectedMessage) && (
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
                onPress={playSound}
              >
                <Icon
                  name="speaker"
                  size={20}
                  color={themeColors.text.primary}
                />
                <Text
                  style={{
                    marginLeft: 12,
                    fontSize: 16,
                    color: themeColors.text.primary,
                  }}
                >
                  Speak
                </Text>
              </TouchableOpacity>
              )}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
                onPress={() => likeOrUnlikeMessage()}
              >
                <Icon
                  name={isReactedByMe ? 'thumb-down' : 'thumb-up'}
                  size={20}
                  color={themeColors.text.primary}
                />
                <Text
                  style={{
                    marginLeft: 12,
                    fontSize: 16,
                    color: themeColors.text.primary,
                  }}
                >
                  {isReactedByMe ? 'Unlike' : 'Like'}
                </Text>
              </TouchableOpacity>
              {!isSecureMessage(selectedMessage) &&
                !!messageCopyText(selectedMessage) && (
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
                onPress={copyMessage}
                accessibilityRole="button"
                accessibilityLabel="Copy message text"
              >
                <Icon
                  name="content-copy"
                  size={20}
                  color={themeColors.text.primary}
                />
                <Text
                  style={{
                    marginLeft: 12,
                    fontSize: 16,
                    color: themeColors.text.primary,
                  }}
                >
                  {selectedMessage?.message?.trim() ? 'Copy text' : 'Copy'}
                </Text>
              </TouchableOpacity>
              )}
              {!isSecureMessage(selectedMessage) &&
                messageLinks(selectedMessage).length > 0 && (
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
                onPress={copyMessageLink}
                accessibilityRole="button"
                accessibilityLabel="Copy link"
              >
                <Icon
                  name="link"
                  size={20}
                  color={themeColors.text.primary}
                />
                <Text
                  style={{
                    marginLeft: 12,
                    fontSize: 16,
                    color: themeColors.text.primary,
                  }}
                >
                  {messageLinks(selectedMessage).length > 1
                    ? 'Copy links'
                    : 'Copy link'}
                </Text>
              </TouchableOpacity>
              )}
              {!isSecureMessage(selectedMessage) &&
                !!String(selectedMessage?.message || '').trim() && (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 12,
                      paddingHorizontal: 16,
                    }}
                    onPress={translateMessage}
                    accessibilityRole="button"
                    accessibilityLabel="Translate message"
                  >
                    <Icon
                      name="translate"
                      size={20}
                      color={themeColors.text.primary}
                    />
                    <Text
                      style={{
                        marginLeft: 12,
                        fontSize: 16,
                        color: themeColors.text.primary,
                      }}
                    >
                      Translate
                    </Text>
                  </TouchableOpacity>
                )}
              {selectedMessage?.attachment &&
                isValidImageUrl(selectedMessage.attachment) && (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 12,
                      paddingHorizontal: 16,
                    }}
                    onPress={viewImage}
                  >
                    <Icon
                      name="photo"
                      size={20}
                      color={themeColors.text.primary}
                    />
                    <Text
                      style={{
                        marginLeft: 12,
                        fontSize: 16,
                        color: themeColors.text.primary,
                      }}
                    >
                      View Image
                    </Text>
                  </TouchableOpacity>
                )}
              {!isSecureMessage(selectedMessage) &&
                !!chatSaveKind(selectedMessage?.attachment, selectedMessage?.messageType) && (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 12,
                      paddingHorizontal: 16,
                    }}
                    onPress={saveSelectedAttachment}
                    accessibilityRole="button"
                  >
                    <Icon
                      name={
                        chatSaveKind(selectedMessage?.attachment, selectedMessage?.messageType) === 'file'
                          ? 'file-download'
                          : 'download'
                      }
                      size={20}
                      color={themeColors.text.primary}
                    />
                    <Text
                      style={{
                        marginLeft: 12,
                        fontSize: 16,
                        color: themeColors.text.primary,
                      }}
                    >
                      {chatSaveLabel(
                        chatSaveKind(selectedMessage?.attachment, selectedMessage?.messageType) || 'file',
                      )}
                    </Text>
                  </TouchableOpacity>
                )}

              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
                onPress={replyToMessage}
              >
                <Icon name="reply" size={20} color={themeColors.text.primary} />
                <Text
                  style={{
                    marginLeft: 12,
                    fontSize: 16,
                    color: themeColors.text.primary,
                  }}
                >
                  Reply
                </Text>
              </TouchableOpacity>

              {canEditMessage(selectedMessage, myProfile?._id) && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 12,
                    paddingHorizontal: 16,
                  }}
                  onPress={startEditMessage}
                  accessibilityRole="button"
                  accessibilityLabel="Edit message"
                >
                  <Icon
                    name="edit"
                    size={20}
                    color={themeColors.text.primary}
                  />
                  <Text
                    style={{
                      marginLeft: 12,
                      fontSize: 16,
                      color: themeColors.text.primary,
                    }}
                  >
                    Edit
                  </Text>
                </TouchableOpacity>
              )}

              {selectedMessage && selectedMessage.senderId !== myProfile?._id && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 12,
                    paddingHorizontal: 16,
                    borderTopWidth: 1,
                    borderTopColor: glassHairline(themeColors),
                  }}
                  onPress={reportMessage}
                  accessibilityRole="button"
                  accessibilityLabel="Report message"
                >
                  <Icon name="flag" size={20} color={themeColors.status.error} />
                  <Text
                    style={{
                      marginLeft: 12,
                      fontSize: 16,
                      color: themeColors.status.error,
                    }}
                  >
                    Report
                  </Text>
                </TouchableOpacity>
              )}

              {selectedMessage?.senderId === myProfile?._id && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 12,
                    paddingHorizontal: 16,
                    borderTopWidth: 1,
                    borderTopColor: glassHairline(themeColors),
                  }}
                  onPress={deleteMessage}
                >
                  <Icon
                    name="delete"
                    size={20}
                    color={themeColors.status.error}
                  />
                  <Text
                    style={{
                      marginLeft: 12,
                      fontSize: 16,
                      color: themeColors.status.error,
                    }}
                  >
                    Delete
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </Pressable>
        </Modal>

        {report.sheet}

        <Modal
          visible={Boolean(translation)}
          transparent={true}
          animationType="fade"
          onRequestClose={closeTranslation}
        >
          <Pressable
            style={{
              flex: 1,
              justifyContent: 'center',
              paddingHorizontal: 20,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
            }}
            onPress={closeTranslation}
          >
            <Pressable
              onPress={() => {}}
              style={{
                backgroundColor: themeColors.surface.primary,
                borderRadius: 16,
                padding: 16,
                borderWidth: 1,
                borderColor: themeColors.border.primary,
                maxHeight: Dimensions.get('window').height * 0.7,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <Icon
                  name="translate"
                  size={20}
                  color={chatTheme.colors.accent}
                />
                <Text
                  style={{
                    marginLeft: 8,
                    color: themeColors.text.primary,
                    fontSize: 17,
                    fontWeight: '700',
                  }}
                >
                  Translation
                </Text>
              </View>
              <ScrollView style={{ flexGrow: 0 }}>
                <Text
                  numberOfLines={3}
                  style={{
                    color: themeColors.text.secondary,
                    fontSize: 13,
                    marginBottom: 10,
                  }}
                >
                  {translation?.original}
                </Text>
                {translation?.loading ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 12,
                    }}
                  >
                    <ActivityIndicator
                      size="small"
                      color={chatTheme.colors.accent}
                    />
                    <Text
                      style={{
                        marginLeft: 10,
                        color: themeColors.text.secondary,
                        fontSize: 15,
                      }}
                    >
                      Translating...
                    </Text>
                  </View>
                ) : translation?.error ? (
                  <Text
                    style={{ color: themeColors.status.error, fontSize: 15 }}
                  >
                    {translation.error}
                  </Text>
                ) : (
                  <Text
                    selectable
                    style={{
                      color: themeColors.text.primary,
                      fontSize: 16,
                      lineHeight: 22,
                    }}
                  >
                    {translation?.text}
                  </Text>
                )}
              </ScrollView>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'flex-end',
                  marginTop: 14,
                }}
              >
                <TouchableOpacity
                  onPress={closeTranslation}
                  accessibilityRole="button"
                  style={{
                    paddingVertical: 9,
                    paddingHorizontal: 18,
                    borderRadius: 18,
                    marginRight: translation?.text ? 10 : 0,
                    backgroundColor: themeColors.surface.secondary,
                  }}
                >
                  <Text
                    style={{
                      color: themeColors.text.primary,
                      fontSize: 15,
                      fontWeight: '600',
                    }}
                  >
                    Close
                  </Text>
                </TouchableOpacity>
                {!!translation?.text && (
                  <TouchableOpacity
                    onPress={copyTranslation}
                    accessibilityRole="button"
                    accessibilityLabel="Copy translation"
                    style={{
                      paddingVertical: 9,
                      paddingHorizontal: 18,
                      borderRadius: 18,
                      backgroundColor: chatTheme.colors.accent,
                    }}
                  >
                    <Text
                      style={{
                        color: '#041018',
                        fontSize: 15,
                        fontWeight: '700',
                      }}
                    >
                      Copy
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal
          visible={Boolean(editingMessage)}
          transparent={true}
          animationType="fade"
          onRequestClose={closeEditModal}
          onShow={() => {
            setTimeout(() => editInputRef.current?.focus(), 50);
          }}
        >
          <KeyboardSafeView force>
            <Pressable
              style={{
                flex: 1,
                justifyContent: 'center',
                paddingHorizontal: 20,
                backgroundColor: 'rgba(0, 0, 0, 0.5)',
              }}
              onPress={closeEditModal}
            >
              <Pressable
                onPress={() => {}}
                style={{
                  backgroundColor: glassFill(themeColors.surface.primary),
                  borderRadius: 16,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: glassHairline(themeColors),
                }}
              >
                <Text
                  style={{
                    color: themeColors.text.primary,
                    fontSize: 17,
                    fontWeight: '700',
                    marginBottom: 12,
                  }}
                >
                  Edit message
                </Text>
                <TextInput
                  ref={editInputRef}
                  value={editDraft}
                  onChangeText={setEditDraft}
                  multiline
                  autoFocus
                  maxLength={MAX_EDIT_LENGTH}
                  placeholder="Message"
                  placeholderTextColor={themeColors.text.secondary}
                  accessibilityLabel="Edit message"
                  textAlignVertical="top"
                  style={{
                    minHeight: 44,
                    maxHeight: 160,
                    paddingHorizontal: 12,
                    paddingTop: 10,
                    paddingBottom: 10,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: chatTheme.colors.accent,
                    backgroundColor: glassFill(themeColors.surface.secondary),
                    color: themeColors.text.primary,
                    fontSize: 16,
                    lineHeight: 21,
                  }}
                />
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'flex-end',
                    marginTop: 14,
                  }}
                >
                  <TouchableOpacity
                    onPress={closeEditModal}
                    accessibilityRole="button"
                    style={{
                      paddingVertical: 9,
                      paddingHorizontal: 18,
                      borderRadius: 18,
                      marginRight: 10,
                      backgroundColor: glassFill(themeColors.surface.secondary),
                    }}
                  >
                    <Text
                      style={{
                        color: themeColors.text.primary,
                        fontSize: 15,
                        fontWeight: '600',
                      }}
                    >
                      Cancel
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={saveEditedMessage}
                    disabled={!editDraft.trim() || isSavingEdit}
                    accessibilityRole="button"
                    accessibilityLabel="Save edited message"
                    style={{
                      paddingVertical: 9,
                      paddingHorizontal: 18,
                      borderRadius: 18,
                      backgroundColor: editDraft.trim()
                        ? chatTheme.colors.accent
                        : themeColors.surface.secondary,
                    }}
                  >
                    <Text
                      style={{
                        color: editDraft.trim()
                          ? '#041018'
                          : themeColors.text.secondary,
                        fontSize: 15,
                        fontWeight: '700',
                      }}
                    >
                      Save
                    </Text>
                  </TouchableOpacity>
                </View>
              </Pressable>
            </Pressable>
          </KeyboardSafeView>
        </Modal>

        <Modal
          visible={imageModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={closeImageModal}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.9)',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <TouchableOpacity
              onPress={closeImageModal}
              style={{
                position: 'absolute',
                top: 50,
                right: 20,
                zIndex: 1000,
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Icon name="close" size={24} color="white" />
            </TouchableOpacity>

            <ScrollView
              horizontal={true}
              contentContainerStyle={{
                justifyContent: 'center',
                alignItems: 'center',
                minHeight: Dimensions.get('window').height,
              }}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              <Image
                key={selectedImage}
                source={{ uri: viewerImage(selectedImage) }}
                style={{
                  width: Dimensions.get('window').width * imageScale,
                  height: Dimensions.get('window').height * imageScale,
                  resizeMode: 'contain',
                }}
              />
            </ScrollView>

            <View
              style={{
                position: 'absolute',
                bottom: 50,
                flexDirection: 'row',
                backgroundColor: 'rgba(0, 0, 0, 0.7)',
                borderRadius: 25,
                paddingHorizontal: 20,
                paddingVertical: 10,
              }}
            >
              <TouchableOpacity
                onPress={zoomOut}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginRight: 10,
                }}
              >
                <Icon
                  name="zoom-out"
                  size={20}
                  color={themeColors.text.inverse}
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={resetZoom}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginRight: 10,
                }}
              >
                <Icon name="center-focus-strong" size={20} color="white" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={zoomIn}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginRight: 10,
                }}
              >
                <Icon
                  name="zoom-in"
                  size={20}
                  color={themeColors.text.inverse}
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={downloadImage}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Icon
                  name="download"
                  size={20}
                  color={themeColors.text.inverse}
                />
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <Modal
          visible={optionMenuVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setOptionMenuVisible(false)}
        >
          <TouchableOpacity
            style={{
              flex: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              justifyContent: 'flex-end',
            }}
            onPress={() => setOptionMenuVisible(false)}
            activeOpacity={1}
          >
            <View
              style={{
                backgroundColor: glassFill(themeColors.surface.primary),
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                paddingTop: 20,
                paddingHorizontal: 20,
                paddingBottom: insets.bottom,
                height: Dimensions.get('window').height * 0.7,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  width: 40,
                  height: 4,
                  backgroundColor: themeColors.border.primary,
                  borderRadius: 2,
                  marginBottom: 20,
                }}
              />

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 20,
                }}
              >
                <UserPP
                  image={connect?.profilePic}
                  isActive={isConnectOnline}
                  size={50}
                />
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 18,
                      fontWeight: '600',
                      color: themeColors.text.primary,
                    }}
                  >
                    {connect?.fullName || 'Connect'}
                  </Text>
                  <Text
                    style={{
                      fontSize: 14,
                      color: themeColors.text.secondary,
                      marginTop: 2,
                    }}
                  >
                    {isConnectOnline ? 'Online' : 'Away'}
                  </Text>
                </View>
              </View>

              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 40 }}
                showsVerticalScrollIndicator={false}
              >
                <TouchableOpacity
                  key="view-profile"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    navigation.navigate('ConnectProfile', {
                      connectId: connect?._id,
                    });
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon name="person" size={20} color={themeColors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      View Profile
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      See {connect?.fullName?.split(' ')[0]}'s profile
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="view-media"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    openSharedMedia();
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon
                      name="photo-library"
                      size={20}
                      color={themeColors.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Shared media
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      Photos, files and links you both sent
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="edit-connection"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    setEditConnectionOpen(true);
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon name="edit" size={20} color={themeColors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Edit connection
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      Update relationship settings
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="chat-appearance"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    setIsChatSettingsOpen(true);
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: chatTheme.colors.accent + '25',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon
                      name="palette"
                      size={20}
                      color={chatTheme.colors.accent}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Chat appearance
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      Themes, wallpaper, overlay, and quick emoji
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="user-info"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={openUserInfo}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon name="info" size={20} color={themeColors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Info
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      View {connect?.fullName?.split(' ')[0] || 'contact'}{' '}
                      details
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="bump"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    emit('bump', {
                      friendProfile: connect?._id,
                      myProfile: myProfile?._id,
                    });
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon
                      name="notifications"
                      size={20}
                      color={themeColors.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Bump
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      Nudge {connect?.fullName?.split(' ')[0] || 'them'}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="search-conversation"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    setSearchQuery('');
                    setSearchResultIds([]);
                    setSearchResultIndex(0);
                    setIsSearchMode(true);
                    requestAnimationFrame(() =>
                      searchInputRef.current?.focus(),
                    );
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.primary + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon name="search" size={20} color={themeColors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.text.primary,
                      }}
                    >
                      Search in Conversation
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.text.secondary,
                        marginTop: 2,
                      }}
                    >
                      Find messages in this chat
                    </Text>
                  </View>
                </TouchableOpacity>

                {!isBlocked ? (
                  <ScreenShareMenuItems
                    key="screen-share"
                    peerId={connect?._id ? String(connect._id) : null}
                    peerName={connect?.fullName}
                    peerPic={connect?.profilePic}
                    themeColors={themeColors}
                    onClose={() => setOptionMenuVisible(false)}
                  />
                ) : null}

                <TouchableOpacity
                  key="report-user"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    report.open({
                      kind: 'profile',
                      profileId: connect?._id,
                      name: connect?.fullName,
                    });
                  }}
                  accessibilityRole="button"
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.status.error + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon name="flag" size={20} color={themeColors.status.error} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.status.error,
                      }}
                    >
                      Report User
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.status.error + '80',
                        marginTop: 2,
                      }}
                    >
                      Tell us what is wrong
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  key="block-user"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: glassHairline(themeColors),
                  }}
                  onPress={() => {
                    setOptionMenuVisible(false);
                    if (isBlocked) {
                      Alert.alert(
                        'Unblock',
                        `Are you sure you want to unblock ${connect?.fullName}?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Unblock',
                            style: 'default',
                            onPress: handleUnblockUser,
                          },
                        ],
                      );
                    } else {
                      Alert.alert(
                        'Block',
                        `Are you sure you want to block ${connect?.fullName}?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Block',
                            style: 'destructive',
                            onPress: handleBlockUser,
                          },
                        ],
                      );
                    }
                  }}
                  disabled={isBlocking}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: isBlocked
                        ? themeColors.status.success + '15'
                        : themeColors.status.error + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon
                      name={isBlocked ? 'check-circle' : 'block'}
                      size={20}
                      color={
                        isBlocked
                          ? themeColors.status.success
                          : themeColors.status.error
                      }
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: isBlocked
                          ? themeColors.status.success
                          : themeColors.status.error,
                      }}
                    >
                      {isBlocked ? 'Unblock User' : 'Block User'}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color:
                          (isBlocked
                            ? themeColors.status.success
                            : themeColors.status.error) + '80',
                        marginTop: 2,
                      }}
                    >
                      {isBlocked
                        ? 'Unblock this user'
                        : 'Stop their messages and calls'}
                    </Text>
                  </View>
                  {isBlocking && (
                    <View style={{ marginLeft: 10 }}>
                      <ActivityIndicator
                        size="small"
                        color={themeColors.primary}
                      />
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  key="delete-conversation"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 15,
                  }}
                  onPress={() => {
                    setContextMenuVisible(false);
                    deleteConversation();
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: themeColors.status.error + '15',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 15,
                    }}
                  >
                    <Icon
                      name="delete-outline"
                      size={20}
                      color={themeColors.status.error}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: '500',
                        color: themeColors.status.error,
                      }}
                    >
                      Delete Conversation
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: themeColors.status.error + '80',
                        marginTop: 2,
                      }}
                    >
                      Remove this chat history from your inbox
                    </Text>
                  </View>
                </TouchableOpacity>

              </ScrollView>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* User Info Modal */}
        <Modal
          visible={infoMenuVisible}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setInfoMenuVisible(false)}
        >
          <Pressable
            style={{
              flex: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.7)',
              justifyContent: 'flex-end',
            }}
            onPress={() => setInfoMenuVisible(false)}
          >
            <Pressable
              style={{
                backgroundColor: themeColors.background.primary,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                maxHeight: Dimensions.get('window').height * 0.9,
              }}
              onPress={e => e.stopPropagation()}
            >
              <View
                style={{
                  paddingTop: 20,
                  paddingBottom: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: glassHairline(themeColors),
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 20,
                }}
              >
                <Text
                  style={{
                    fontSize: 20,
                    fontWeight: '700',
                    color: themeColors.text.primary,
                  }}
                >
                  User Information
                </Text>
                <TouchableOpacity
                  onPress={() => setInfoMenuVisible(false)}
                  style={{
                    padding: 5,
                  }}
                >
                  <Icon
                    name="close"
                    size={24}
                    color={themeColors.text.primary}
                  />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={{ maxHeight: Dimensions.get('window').height * 0.75 }}
                showsVerticalScrollIndicator={false}
              >
                {loadingUserInfo ? (
                  <View
                    style={{
                      padding: 60,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ActivityIndicator
                      size="large"
                      color={themeColors.primary}
                    />
                    <Text
                      style={{
                        marginTop: 20,
                        color: themeColors.text.secondary,
                        fontSize: 14,
                      }}
                    >
                      Loading user information...
                    </Text>
                  </View>
                ) : (
                  <>
                    {/* Header Section */}
                    <View
                      style={{
                        alignItems: 'center',
                        paddingVertical: 30,
                        paddingHorizontal: 20,
                        backgroundColor: themeColors.primary + '08',
                        borderBottomWidth: 1,
                        borderBottomColor: glassHairline(themeColors),
                      }}
                    >
                      <View style={{ position: 'relative', marginBottom: 15 }}>
                        <ProfileImage
                          uri={
                            userInfoData?.profilePic ||
                            connect?.profilePic ||
                            ''
                          }
                          pixelSize={200}
                          style={{
                            width: 100,
                            height: 100,
                            borderRadius: 50,
                            borderWidth: 4,
                            borderColor: themeColors.primary + '50',
                          }}
                        />
                        {isConnectOnline && (
                          <View
                            style={{
                              position: 'absolute',
                              bottom: 5,
                              right: 5,
                              width: 20,
                              height: 20,
                              borderRadius: 10,
                              backgroundColor: '#4CAF50',
                              borderWidth: 3,
                              borderColor: themeColors.background.primary,
                            }}
                          />
                        )}
                      </View>
                      <Text
                        style={{
                          fontSize: 24,
                          fontWeight: '600',
                          color: themeColors.text.primary,
                          marginBottom: 8,
                        }}
                      >
                        {userInfoData?.fullName ||
                          connect?.fullName ||
                          (connect?.user?.firstName && connect?.user?.surname
                            ? `${connect.user.firstName} ${connect.user.surname}`
                            : 'Unknown User')}
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 16,
                          paddingVertical: 6,
                          borderRadius: 20,
                          backgroundColor: isConnectOnline
                            ? '#4CAF5020'
                            : themeColors.gray[100],
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '500',
                            color: isConnectOnline
                              ? '#4CAF50'
                              : themeColors.text.secondary,
                          }}
                        >
                          {isConnectOnline ? 'Online' : 'Offline'}
                        </Text>
                      </View>
                    </View>

                    {/* Info Cards Section */}
                    <View style={{ padding: 20 }}>
                      {/* Last Location Card */}
                      <View
                        style={{
                          backgroundColor: glassFill(themeColors.surface.secondary),
                          borderRadius: 12,
                          marginBottom: 16,
                          borderWidth: 1,
                          borderColor: glassHairline(themeColors),
                          overflow: 'hidden',
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            padding: 18,
                          }}
                        >
                          <View
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: 12,
                              backgroundColor: '#057a9720',
                              alignItems: 'center',
                              justifyContent: 'center',
                              marginRight: 16,
                            }}
                          >
                            <Icon
                              name="location-on"
                              size={24}
                              color="#06ACCE"
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '600',
                                textTransform: 'uppercase',
                                letterSpacing: 0.5,
                                color: themeColors.text.secondary,
                                marginBottom: 6,
                              }}
                            >
                              {connectLocation
                                ? 'Current Location'
                                : 'Last Location'}
                            </Text>
                            {connectLocation ? (
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: '500',
                                  color: themeColors.text.primary,
                                  marginBottom: 4,
                                }}
                              >
                                {connectLocation.latitude.toFixed(6)},{' '}
                                {connectLocation.longitude.toFixed(6)}
                              </Text>
                            ) : (
                              <Text
                                style={{
                                  fontSize: 16,
                                  fontWeight: '500',
                                  color: themeColors.text.primary,
                                }}
                              >
                                {userInfoData?.presentAddress ||
                                  userInfoData?.permanentAddress ||
                                  connect?.presentAddress ||
                                  connect?.permanentAddress ||
                                  'Not available'}
                              </Text>
                            )}
                            {connectLocation && (
                              <TouchableOpacity
                                onPress={() => {
                                  const url = `https://www.google.com/maps?q=${connectLocation.latitude},${connectLocation.longitude}`;
                                  Linking.openURL(url).catch(err =>
                                    console.error('Error opening maps:', err),
                                  );
                                }}
                                style={{
                                  marginTop: 8,
                                  paddingVertical: 6,
                                  paddingHorizontal: 12,
                                  backgroundColor: '#057a97',
                                  borderRadius: 6,
                                  alignSelf: 'flex-start',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '600',
                                    color: '#FFFFFF',
                                  }}
                                >
                                  Open in Maps
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                        {connectLocation && (
                          <View
                            style={{
                              height: 200,
                              width: '100%',
                              backgroundColor: glassFill(themeColors.surface.primary),
                            }}
                          >
                            <WebView
                              source={{
                                html: `
                                                                <!DOCTYPE html>
                                                                <html>
                                                                <head>
                                                                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                                                                    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
                                                                    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
                                                                    <style>
                                                                        body { margin: 0; padding: 0; }
                                                                        #map { width: 100%; height: 100%; }
                                                                    </style>
                                                                </head>
                                                                <body>
                                                                    <div id="map"></div>
                                                                    <script>
                                                                        var map = L.map('map').setView([${connectLocation.latitude}, ${connectLocation.longitude}], 15);
                                                                        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                                                                            attribution: '© OpenStreetMap contributors',
                                                                            maxZoom: 19
                                                                        }).addTo(map);
                                                                        L.marker([${connectLocation.latitude}, ${connectLocation.longitude}]).addTo(map)
                                                                            .bindPopup('Connect Location').openPopup();
                                                                    </script>
                                                                </body>
                                                                </html>
                                                            `,
                              }}
                              style={{ flex: 1 }}
                              javaScriptEnabled={true}
                              domStorageEnabled={true}
                              startInLoadingState={true}
                              renderLoading={() => (
                                <View
                                  style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                    backgroundColor:
                                      themeColors.surface.primary,
                                  }}
                                >
                                  <ActivityIndicator
                                    size="large"
                                    color={themeColors.primary}
                                  />
                                </View>
                              )}
                            />
                          </View>
                        )}
                      </View>

                      {/* Last Active Card */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          padding: 18,
                          backgroundColor: glassFill(themeColors.surface.secondary),
                          borderRadius: 12,
                          marginBottom: 16,
                          borderWidth: 1,
                          borderColor: glassHairline(themeColors),
                        }}
                      >
                        <View
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 12,
                            backgroundColor: `${themeColors.primary}20`,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: 16,
                          }}
                        >
                          <Icon name="access-time" size={24} color={themeColors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              textTransform: 'uppercase',
                              letterSpacing: 0.5,
                              color: themeColors.text.secondary,
                              marginBottom: 6,
                            }}
                          >
                            Last Active
                          </Text>
                          <Text
                            style={{
                              fontSize: 16,
                              fontWeight: '500',
                              color: themeColors.text.primary,
                            }}
                          >
                            {(() => {
                              const lastSeenValue = connectLastSeenIso;
                              if (!lastSeenValue) return 'Never';
                              if (isConnectOnline) return 'Just now';
                              try {
                                const lastSeenDate = new Date(lastSeenValue);
                                const now = new Date();
                                const diffMs =
                                  now.getTime() - lastSeenDate.getTime();
                                const diffMins = Math.floor(diffMs / 60000);
                                const diffHours = Math.floor(diffMs / 3600000);
                                const diffDays = Math.floor(diffMs / 86400000);

                                if (diffMins < 1) return 'Just now';
                                if (diffMins < 60)
                                  return `${diffMins} ${
                                    diffMins === 1 ? 'minute' : 'minutes'
                                  } ago`;
                                if (diffHours < 24)
                                  return `${diffHours} ${
                                    diffHours === 1 ? 'hour' : 'hours'
                                  } ago`;
                                if (diffDays < 7)
                                  return `${diffDays} ${
                                    diffDays === 1 ? 'day' : 'days'
                                  } ago`;
                                return lastSeenDate.toLocaleDateString();
                              } catch (e) {
                                return 'Unknown';
                              }
                            })()}
                          </Text>
                        </View>
                      </View>

                      {/* Emotion Card */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          padding: 18,
                          backgroundColor: glassFill(themeColors.surface.secondary),
                          borderRadius: 12,
                          marginBottom: 16,
                          borderWidth: 1,
                          borderColor: glassHairline(themeColors),
                        }}
                      >
                        <View
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 12,
                            backgroundColor: `${themeColors.primary}20`,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: 16,
                          }}
                        >
                          <Icon name="mood" size={24} color={themeColors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              textTransform: 'uppercase',
                              letterSpacing: 0.5,
                              color: themeColors.text.secondary,
                              marginBottom: 6,
                            }}
                          >
                            Current Emotion
                          </Text>
                          <Text
                            style={{
                              fontSize: 18,
                              fontWeight: '500',
                              color: themeColors.text.primary,
                            }}
                          >
                            {connectEmotion ||
                              userInfoData?.lastEmotion ||
                              (userInfoData?.lastEmotionEmoji &&
                              userInfoData?.lastEmotionText
                                ? `${userInfoData.lastEmotionEmoji} ${userInfoData.lastEmotionText}`
                                : 'No emotion detected')}
                            {connectExpression &&
                              connectExpression !== 'none' &&
                              ` • ${connectExpression}`}
                          </Text>
                        </View>
                      </View>

                      {/* Last Action Card */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          padding: 18,
                          backgroundColor: glassFill(themeColors.surface.secondary),
                          borderRadius: 12,
                          marginBottom: 16,
                          borderWidth: 1,
                          borderColor: glassHairline(themeColors),
                        }}
                      >
                        <View
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 12,
                            backgroundColor: `${themeColors.primary}20`,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: 16,
                          }}
                        >
                          <Icon name="flash-on" size={24} color={themeColors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              textTransform: 'uppercase',
                              letterSpacing: 0.5,
                              color: themeColors.text.secondary,
                              marginBottom: 6,
                            }}
                          >
                            Last Action
                          </Text>
                          <Text
                            style={{
                              fontSize: 16,
                              fontWeight: '500',
                              color: themeColors.text.primary,
                            }}
                          >
                            {(() => {
                              if (connectEmotion) return 'Sharing emotion';
                              if (isConnectOnline) return 'Currently active';
                              if (connectLastSeenIso) {
                                try {
                                  const lastSeenDate = new Date(
                                    connectLastSeenIso,
                                  );
                                  const now = new Date();
                                  const diffMins = Math.floor(
                                    (now.getTime() - lastSeenDate.getTime()) /
                                      60000,
                                  );
                                  if (diffMins < 60) return 'Recently active';
                                  return 'Last seen recently';
                                } catch (e) {
                                  return 'Unknown';
                                }
                              }
                              return 'Unknown';
                            })()}
                          </Text>
                        </View>
                      </View>

                      {/* Ringtone + message sound for this connection only */}
                      <ConnectSoundSettings
                        connectName={connect?.fullName}
                        settings={chatAppearance}
                        updateSettings={updateChatAppearance}
                      />
                    </View>

                    {/* Footer Actions */}
                    <View
                      style={{
                        padding: 20,
                        borderTopWidth: 1,
                        borderTopColor: glassHairline(themeColors),
                        flexDirection: 'row',
                        gap: 12,
                        justifyContent: 'flex-end',
                      }}
                    >
                      <TouchableOpacity
                        onPress={() => {
                          setInfoMenuVisible(false);
                          navigation.navigate(
                            'ConnectProfile' as never,
                            { connectId: connect?._id } as never,
                          );
                        }}
                        style={{
                          paddingVertical: 10,
                          paddingHorizontal: 24,
                          borderRadius: 8,
                          backgroundColor: themeColors.primary,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: '600',
                            color: themeColors.onPrimary,
                          }}
                        >
                          View Full Profile
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setInfoMenuVisible(false)}
                        style={{
                          paddingVertical: 10,
                          paddingHorizontal: 24,
                          borderRadius: 8,
                          backgroundColor: glassFill(themeColors.surface.secondary),
                          borderWidth: 1,
                          borderColor: glassHairline(themeColors),
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: '600',
                            color: themeColors.text.primary,
                          }}
                        >
                          Close
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        <View
          style={{
            width: '100%',
            marginBottom: composerBottomOffset,
            // Keep the composer above the system navigation bar (3-button or
            // gesture). When the keyboard is open it already covers the nav bar.
            paddingBottom: keyboardHeight > 0 ? 0 : insets.bottom,
            zIndex: 60,
            backgroundColor: withAlpha(chatTheme.colors.footerBg, 0.78),
          }}
          onLayout={e => {
            const next = e.nativeEvent.layout.height;
            if (next > 0 && Math.abs(next - composerHeight) > 1) {
              setComposerHeight(next);
            }
          }}
        >
          {isBlockedByConnect ? (
            <>{renderBlockedMessage()}</>
          ) : isBlocked ? (
            <>{renderSelfBlockedMessage()}</>
          ) : isInitialLoading ? (
            <ChatComposerSkeleton theme={chatTheme.colors} />
          ) : (
            <View
              style={{
                backgroundColor: 'transparent',
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: 'rgba(255,255,255,0.12)',
                paddingHorizontal: 12,
                paddingTop: 8,
                paddingBottom: 10,
              }}
            >
              <SmartReplies
                messages={messages}
                myId={myProfile?._id}
                colors={chatTheme.colors}
                onPick={handleSmartReplyPick}
                hidden={inputText.trim().length > 0 || !!editingMessage}
                showTrigger={false}
                requestKey={smartReplyRequestKey}
              />
              {replyingTo ? (
                <View
                  style={{
                    marginBottom: 8,
                    backgroundColor: chatTheme.colors.recvBg,
                    borderRadius: 14,
                    padding: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderLeftWidth: 3,
                    borderLeftColor: chatTheme.colors.accent,
                  }}
                >
                  <Icon
                    name="reply"
                    size={16}
                    color={chatTheme.colors.accent}
                    style={{ marginRight: 8 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{ color: chatTheme.colors.meta, fontSize: 11 }}
                    >
                      Replying to{' '}
                      {String(replyingTo.senderId) === String(myProfile?._id)
                        ? 'yourself'
                        : connect?.fullName || 'them'}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        marginTop: 4,
                      }}
                    >
                      {typeof replyingTo.attachment === 'string' &&
                        isValidImageUrl(replyingTo.attachment) && (
                          <Image
                            source={{ uri: replyingTo.attachment as string }}
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 4,
                              marginRight: 8,
                            }}
                          />
                        )}
                      <Text
                        numberOfLines={1}
                        style={{ color: '#FFFFFF', fontSize: 13 }}
                      >
                        {getMessageSnippet(replyingTo)}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => setReplyingTo(null)}
                    style={{ marginLeft: 8 }}
                  >
                    <Icon
                      name="close"
                      size={18}
                      color={chatTheme.colors.meta}
                    />
                  </TouchableOpacity>
                </View>
              ) : null}
              {isUploading || pendingAttachmentLocal || pendingAttachment ? (
                <View
                  style={{
                    marginBottom: 8,
                    backgroundColor: chatTheme.colors.recvBg,
                    borderRadius: 12,
                    padding: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: chatTheme.colors.recvBorder,
                  }}
                >
                  {pendingAttachmentLocal || (pendingAttachment && !driveChatFile(pendingAttachment)) ? (
                    <Image
                      source={{
                        uri: pendingAttachmentLocal || pendingAttachment || '',
                      }}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 8,
                        marginRight: 8,
                      }}
                    />
                  ) : null}
                  <View style={{ flex: 1 }}>
                    {isUploading ? (
                      <View
                        style={{
                          height: 6,
                          backgroundColor: chatTheme.colors.recvBorder,
                          borderRadius: 3,
                          overflow: 'hidden',
                        }}
                      >
                        <View
                          style={{
                            width: `${uploadProgress || 0}%`,
                            height: 6,
                            backgroundColor: chatTheme.colors.accent,
                          }}
                        />
                      </View>
                    ) : (
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        Photo attached
                      </Text>
                    )}
                    <Text
                      style={{
                        color: chatTheme.colors.meta,
                        fontSize: 11,
                        marginTop: 2,
                      }}
                    >
                      {isUploading
                        ? 'Almost ready…'
                        : 'Will send with your message'}
                    </Text>
                  </View>
                  {!isUploading ? (
                    <TouchableOpacity
                      onPress={removePendingAttachment}
                      style={{ marginLeft: 8 }}
                    >
                      <Icon
                        name="close"
                        size={18}
                        color={chatTheme.colors.meta}
                      />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
              {isTranscribing ? (
                <View
                  style={{
                    marginBottom: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: chatTheme.colors.recvBg,
                    borderRadius: 14,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderWidth: 1,
                    borderColor: chatTheme.colors.recvBorder,
                  }}
                >
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: chatTheme.colors.accent,
                      marginRight: 8,
                    }}
                  />
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
                      Listening ·{' '}
                      {String(transcribeLang).startsWith('bn')
                        ? 'Bangla'
                        : 'English'}
                    </Text>
                    <Text
                      style={{
                        color: chatTheme.colors.meta,
                        fontSize: 12,
                        marginTop: 2,
                      }}
                      numberOfLines={2}
                    >
                      {transcribeInterim ||
                        'Speak now — text appears in the message box'}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => stopTranscription()}>
                    <Text
                      style={{
                        color: chatTheme.colors.accent,
                        fontWeight: '700',
                      }}
                    >
                      Done
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              {isRecording ? (
                <View
                  style={{
                    marginBottom: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: chatTheme.colors.recvBg,
                    borderRadius: 14,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderWidth: 1,
                    borderColor: chatTheme.colors.recvBorder,
                  }}
                >
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: '#ef4444',
                      marginRight: 8,
                    }}
                  />
                  <Text
                    style={{
                      color: '#FFFFFF',
                      fontWeight: '600',
                      marginRight: 10,
                    }}
                  >
                    Recording
                  </Text>
                  <Text
                    style={{ color: chatTheme.colors.meta, marginRight: 10 }}
                  >
                    {recordTime}
                  </Text>
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      height: 22,
                      marginRight: 12,
                    }}
                  >
                    {[0.45, 0.7, 1, 0.82, 0.55].map((weight, index) => (
                      <View
                        key={`meter-${index}`}
                        style={{
                          width: 3,
                          height: Math.max(4, 20 * recordMeter * weight),
                          borderRadius: 2,
                          marginRight: 3,
                          backgroundColor: chatTheme.colors.accent,
                        }}
                      />
                    ))}
                  </View>
                  <TouchableOpacity
                    onPress={() => stopRecording(true)}
                    style={{ marginRight: 12 }}
                  >
                    <Icon
                      name="send"
                      size={20}
                      color={chatTheme.colors.accent}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={cancelRecording}>
                    <Icon
                      name="delete"
                      size={20}
                      color={themeColors.status.error}
                    />
                  </TouchableOpacity>
                </View>
              ) : null}
              {emojiPanelOpen ? (
                <ScrollView
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 10 }}
                  contentContainerStyle={{
                    alignItems: 'center',
                    paddingRight: 8,
                  }}
                >
                  {COMPOSER_INSERT_EMOJIS.map(emoji => (
                    <TouchableOpacity
                      key={emoji}
                      onPress={() => insertComposerEmoji(emoji)}
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 6,
                        backgroundColor: chatTheme.colors.recvBg,
                      }}
                    >
                      <Text style={{ fontSize: 22 }}>{emoji}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
              {secureMode ? (
                <View
                  accessibilityRole="text"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginBottom: 8,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 12,
                    backgroundColor: 'rgba(18,200,234,0.1)',
                    borderWidth: 1,
                    borderColor: 'rgba(18,200,234,0.22)',
                  }}
                >
                  <Icon name="lock" size={15} color="#9be6f6" />
                  <Text
                    style={{
                      flex: 1,
                      marginLeft: 8,
                      color: '#e9f9fd',
                      fontSize: 12.5,
                      lineHeight: 17,
                    }}
                  >
                    Secure mode: messages are encrypted, hidden from
                    notifications and vanish after they're opened (or in 24h).
                  </Text>
                  <TouchableOpacity
                    onPress={() => setSecureMode(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Turn off secure mode"
                    style={{ paddingLeft: 8, paddingVertical: 2 }}
                  >
                    <Text
                      style={{ color: '#9be6f6', fontWeight: '700', fontSize: 12 }}
                    >
                      Turn off
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: composerMultiline ? 'flex-end' : 'center',
                }}
              >
                <TouchableOpacity
                  onPress={toggleAttachTray}
                  disabled={isUploading}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showAttachTray ? 'Close more options' : 'More options to send'
                  }
                  testID="composer-attach"
                  style={[
                    composerIconBtn(showAttachTray),
                    { marginRight: 8, marginBottom: composerMultiline ? 2 : 0 },
                  ]}
                >
                  <Icon
                    name={showAttachTray ? 'close' : 'add'}
                    size={22}
                    color={chatTheme.colors.meta}
                  />
                </TouchableOpacity>

                <View
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: composerMultiline ? 'flex-end' : 'center',
                    backgroundColor: chatTheme.colors.recvBg,
                    // A capsule while it is one line; rounder corners once it grows.
                    borderRadius: composerMultiline ? 22 : 999,
                    minHeight: 44,
                    paddingHorizontal: 8,
                    marginRight: 8,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor:
                      emojiPanelOpen || secureMode
                        ? chatTheme.colors.accent
                        : chatTheme.colors.recvBorder,
                    ...(COMPOSER_RIM ? { boxShadow: COMPOSER_RIM } : null),
                  }}
                >
                  <TouchableOpacity
                    onPress={() => {
                      const next = !secureModeRef.current;
                      secureModeRef.current = next;
                      setSecureMode(next);
                      // Drop any live-typing preview the other side has.
                      if (next) stopTyping();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: secureMode }}
                    accessibilityLabel={
                      secureMode
                        ? 'Turn off secure mode'
                        : 'Send a secure, vanishing message'
                    }
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 15,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 2,
                      marginBottom: composerMultiline ? 5 : 0,
                      backgroundColor: secureMode
                        ? 'rgba(18,200,234,0.18)'
                        : 'transparent',
                    }}
                  >
                    <Icon
                      name={secureMode ? 'lock' : 'lock-open'}
                      size={18}
                      color={secureMode ? '#9be6f6' : chatTheme.colors.meta}
                    />
                  </TouchableOpacity>
                  <TextInput
                    ref={inputRef}
                    value={inputText}
                    onChangeText={handleInputChange}
                    onSubmitEditing={() => sendMessage()}
                    onFocus={() => {
                      setShowAttachTray(false);
                      setShowMicMenu(false);
                    }}
                    onBlur={stopTyping}
                    placeholder={
                      isTranscribing
                        ? String(transcribeLang).startsWith('bn')
                          ? 'Listening in Bangla…'
                          : 'Listening in English…'
                        : secureMode
                        ? 'Secure message'
                        : 'Message'
                    }
                    placeholderTextColor={chatTheme.colors.meta}
                    underlineColorAndroid="transparent"
                    onContentSizeChange={handleComposerContentSizeChange}
                    style={{
                      flex: 1,
                      fontSize: 16,
                      lineHeight: COMPOSER_LINE_HEIGHT,
                      color: '#FFFFFF',
                      maxHeight: COMPOSER_MAX_HEIGHT,
                      minHeight: 40,
                      paddingTop: COMPOSER_PADDING_VERTICAL,
                      paddingBottom: COMPOSER_PADDING_VERTICAL,
                    }}
                    scrollEnabled
                    multiline
                    blurOnSubmit={false}
                    editable={!isRecording && !isUploadingAudio}
                    textAlignVertical="center"
                  />
                  <TouchableOpacity
                    onPress={() => {
                      setShowAttachTray(false);
                      setShowMicMenu(false);
                      setEmojiPanelOpen(open => !open);
                    }}
                    accessibilityLabel="Emoji"
                    style={{
                      paddingLeft: 4,
                      paddingVertical: 6,
                      marginBottom: composerMultiline ? 2 : 0,
                    }}
                  >
                    <Icon
                      name={emojiPanelOpen ? 'keyboard' : 'emoji-emotions'}
                      size={22}
                      color={
                        emojiPanelOpen
                          ? chatTheme.colors.accent
                          : chatTheme.colors.meta
                      }
                    />
                  </TouchableOpacity>
                </View>

                {inputText.trim() || pendingAttachment || secureMode ? (
                  <TouchableOpacity
                    onPress={() => sendMessage()}
                    disabled={
                      isUploading || !(inputText.trim() || pendingAttachment)
                    }
                    accessibilityLabel={
                      secureMode ? 'Send secure message' : 'Send message'
                    }
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      marginBottom: composerMultiline ? 2 : 0,
                      backgroundColor:
                        isUploading || !(inputText.trim() || pendingAttachment)
                          ? chatTheme.colors.recvBg
                          : chatTheme.colors.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                      // Prominent glass: white top sheen on the accent.
                      ...(isUploading || !(inputText.trim() || pendingAttachment)
                        ? COMPOSER_RIM
                          ? { boxShadow: COMPOSER_RIM }
                          : null
                        : {
                            backgroundImage: glassGradient([
                              'rgba(255, 255, 255, 0.28)',
                              'rgba(255, 255, 255, 0)',
                              'rgba(255, 255, 255, 0)',
                            ]),
                            ...glassShadow(true, 'low'),
                          }),
                    }}
                  >
                    <Icon
                      name={secureMode ? 'lock' : 'send'}
                      style={{ marginRight: secureMode ? 0 : -2 }}
                      size={18}
                      color={
                        isUploading || !(inputText.trim() || pendingAttachment)
                          ? chatTheme.colors.meta
                          : '#041018'
                      }
                    />
                  </TouchableOpacity>
                ) : (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      marginBottom: composerMultiline ? 2 : 0,
                    }}
                  >
                    <View>
                      <TouchableOpacity
                        onPress={handleMicButtonClick}
                        disabled={isUploadingAudio}
                        style={composerIconBtn(
                          isRecording || isTranscribing || showMicMenu,
                        )}
                      >
                        {isUploadingAudio ? (
                          <ActivityIndicator color={chatTheme.colors.meta} />
                        ) : (
                          <Icon
                            name={
                              isRecording || isTranscribing ? 'stop' : 'mic'
                            }
                            size={20}
                            color={
                              isRecording || isTranscribing
                                ? '#ef4444'
                                : chatTheme.colors.meta
                            }
                          />
                        )}
                      </TouchableOpacity>
                      {showMicMenu ? (
                        <View
                          style={{
                            position: 'absolute',
                            bottom: 46,
                            right: -8,
                            width: 240,
                            // Liquid Glass menu: strong glass, radius 22.
                            backgroundColor: '#1a2427',
                            borderRadius: 22,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: 'rgba(255,255,255,0.12)',
                            padding: 6,
                            zIndex: 20,
                            ...glassShadow(true, 'high'),
                          }}
                        >
                          {micMenuView === 'transcribe' ? (
                            <>
                              <TouchableOpacity
                                onPress={() => setMicMenuView('main')}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  padding: 12,
                                }}
                              >
                                <Icon
                                  name="chevron-left"
                                  size={18}
                                  color="#fff"
                                />
                                <Text
                                  style={{
                                    color: '#fff',
                                    marginLeft: 8,
                                    fontWeight: '600',
                                  }}
                                >
                                  Live transcribe
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => startLiveTranscribe('bn-BD')}
                                style={{ padding: 12 }}
                              >
                                <Text
                                  style={{ color: '#fff', fontWeight: '600' }}
                                >
                                  Bangla
                                </Text>
                                <Text
                                  style={{
                                    color: 'rgba(255,255,255,0.6)',
                                    fontSize: 12,
                                  }}
                                >
                                  Recognize speech in Bangla
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => startLiveTranscribe('en-US')}
                                style={{ padding: 12 }}
                              >
                                <Text
                                  style={{ color: '#fff', fontWeight: '600' }}
                                >
                                  English
                                </Text>
                                <Text
                                  style={{
                                    color: 'rgba(255,255,255,0.6)',
                                    fontSize: 12,
                                  }}
                                >
                                  Recognize speech in English
                                </Text>
                              </TouchableOpacity>
                            </>
                          ) : (
                            <>
                              <TouchableOpacity
                                onPress={() => setMicMenuView('transcribe')}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  padding: 12,
                                }}
                              >
                                <Icon
                                  name="closed-caption"
                                  size={20}
                                  color={chatTheme.colors.accent}
                                />
                                <View style={{ marginLeft: 10, flex: 1 }}>
                                  <Text
                                    style={{ color: '#fff', fontWeight: '600' }}
                                  >
                                    Live transcribe
                                  </Text>
                                  <Text
                                    style={{
                                      color: 'rgba(255,255,255,0.6)',
                                      fontSize: 12,
                                    }}
                                  >
                                    Bangla or English speech to text
                                  </Text>
                                </View>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={startVoiceMessage}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  padding: 12,
                                }}
                              >
                                <Icon
                                  name="mic"
                                  size={20}
                                  color={chatTheme.colors.accent}
                                />
                                <View style={{ marginLeft: 10, flex: 1 }}>
                                  <Text
                                    style={{ color: '#fff', fontWeight: '600' }}
                                  >
                                    Voice message
                                  </Text>
                                  <Text
                                    style={{
                                      color: 'rgba(255,255,255,0.6)',
                                      fontSize: 12,
                                    }}
                                  >
                                    Record audio and send it
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            </>
                          )}
                        </View>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      onPress={handleEmojiPress}
                      disabled={!isConnected}
                      accessibilityLabel="Send reaction"
                      style={[composerIconBtn(), { marginLeft: 8 }]}
                    >
                      <Text style={{ fontSize: 18 }}>
                        {chatAppearance.actionEmoji || '👍'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              {showAttachTray ? (
                <View style={{ marginTop: 12 }}>
                  {/* Scrolls sideways when the buttons don't fit (phones);
                      spreads them out when there is room (tablets). */}
                  <ScrollView
                    horizontal
                    keyboardShouldPersistTaps="handled"
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexGrow: 1,
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    {[
                      // Only when there is something of theirs to answer.
                      ...(canSuggestReply &&
                      !inputText.trim() &&
                      !editingMessage
                        ? [
                            {
                              key: 'suggest',
                              label: 'Suggest',
                              icon: 'auto-awesome',
                              onPress: () => {
                                setShowAttachTray(false);
                                setSmartReplyRequestKey(key => key + 1);
                              },
                            },
                          ]
                        : []),
                      {
                        key: 'photo',
                        label: 'Photo',
                        icon: 'image',
                        onPress: () => pickAndUploadImage(false),
                      },
                      {
                        key: 'paste',
                        label: 'Paste',
                        icon: 'content-paste',
                        onPress: pasteImageFromClipboard,
                      },
                      {
                        key: 'video',
                        label: 'Video',
                        icon: 'videocam',
                        onPress: pickAndUploadVideo,
                      },
                      {
                        key: 'file',
                        label: 'File',
                        icon: 'attach-file',
                        onPress: pickAndUploadFile,
                      },
                      {
                        key: 'react',
                        label: 'React',
                        icon: null,
                        onPress: () => {
                          setShowAttachTray(false);
                          handleEmojiPress();
                        },
                      },
                      {
                        key: 'edit',
                        label: 'Edit',
                        icon: 'edit',
                        onPress: () => setEditReactionOpen(v => !v),
                      },
                    ].map(item => (
                      <TouchableOpacity
                        key={item.key}
                        onPress={item.onPress}
                        style={{ alignItems: 'center', width: 60 }}
                        accessibilityRole="button"
                        accessibilityLabel={
                          item.key === 'suggest' ? 'Suggest replies' : item.label
                        }
                        testID={`attach-${item.key}`}
                      >
                        <View
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 16,
                            backgroundColor: chatTheme.colors.recvBg,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginBottom: 6,
                            borderWidth: 1,
                            borderColor: chatTheme.colors.recvBorder,
                          }}
                        >
                          {item.key === 'react' ? (
                            <Text style={{ fontSize: 22 }}>
                              {chatAppearance.actionEmoji || '👍'}
                            </Text>
                          ) : (
                            <Icon
                              name={item.icon as string}
                              size={22}
                              color={
                                item.key === 'suggest'
                                  ? chatTheme.colors.accent
                                  : chatTheme.colors.meta
                              }
                            />
                          )}
                        </View>
                        <Text
                          style={{ color: chatTheme.colors.meta, fontSize: 11 }}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  {editReactionOpen ? (
                    <ScrollView
                      horizontal
                      keyboardShouldPersistTaps="handled"
                      style={{ marginTop: 10 }}
                      showsHorizontalScrollIndicator={false}
                    >
                      {QUICK_REACTION_PRESETS.map(emoji => (
                        <TouchableOpacity
                          key={emoji}
                          onPress={() => {
                            void updateChatAppearance({ actionEmoji: emoji });
                            setEditReactionOpen(false);
                          }}
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 12,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: 6,
                            backgroundColor:
                              chatAppearance.actionEmoji === emoji
                                ? `${chatTheme.colors.accent}33`
                                : chatTheme.colors.recvBg,
                            borderWidth: 1,
                            borderColor:
                              chatAppearance.actionEmoji === emoji
                                ? chatTheme.colors.accent
                                : chatTheme.colors.recvBorder,
                          }}
                        >
                          <Text style={{ fontSize: 20 }}>{emoji}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>

      {/* Video and Audio Call Components */}
      {/* VideoCall and AudioCall components now rendered globally in App.tsx */}

      <ChatSettingsModal
        isOpen={isChatSettingsOpen}
        onRequestClose={() => setIsChatSettingsOpen(false)}
        connectId={connect?._id}
        connectProfile={connect}
      />
      <EditConnectionModal
        visible={editConnectionOpen}
        initialRelationshipTypes={relationshipTypes}
        colors={themeColors}
        loading={editConnectionLoading}
        onCancel={() => setEditConnectionOpen(false)}
        onSave={handleEditConnection}
      />
      <SearchModal
        visible={hashtagSearchQuery !== null}
        initialQuery={hashtagSearchQuery || ''}
        onClose={() => setHashtagSearchQuery(null)}
      />

      {/* On-device expression detection; loaded once per chat, camera only
          while the chat is in front and no call is running. */}
      {deviceDetectorWanted && isCameraPermissionGranted && (
        <ExpressionDetector
          active={shouldUseCamera}
          onExpression={handleDeviceExpression}
          onUnavailable={handleDeviceDetectorUnavailable}
        />
      )}

      {/* Fallback: hidden camera for face-service detection */}
      {expressionDetectorMode === 'server' &&
        cameraDevice &&
        shouldUseCamera &&
        isCameraPermissionGranted && (
        <View
          style={{
            position: 'absolute',
            width: 320,
            height: 240,
            opacity: 0.01,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 0,
            left: 0,
            top: 0,
          }}
        >
          <CameraView
            ref={handleCameraRef}
            facing="front"
            mode="picture"
            mute
            // No flash of any kind for detection frames. On Android each
            // takePictureAsync otherwise paints the whole app window white
            // for a moment (expo-camera's shutter animation), and a "screen"
            // flash would light the display for the front camera.
            animateShutter={false}
            flash="off"
            enableTorch={false}
            // Keep the native camera active for the detector while
            // this screen owns it; the interval already pauses
            // when the app is not focused.
            active={isCameraActive || shouldUseCamera}
            pictureSize={detectionPictureSize}
            onCameraReady={() => {
              isCameraReadyRef.current = true;
              console.log('[SingleMessage] ✅ Expo camera is ready');
              logDetectionProgress('expo_camera_ready');
              if (!detectionPictureSize) {
                cameraRef.current
                  ?.getAvailablePictureSizesAsync()
                  .then(sizes => {
                    const candidates = sizes
                      .map(size => {
                        const [width, height] = size.split('x').map(Number);
                        return { size, short: Math.min(width, height) };
                      })
                      .filter(item => Number.isFinite(item.short))
                      .sort((a, b) => a.short - b.short);
                    const chosen =
                      candidates.find(item => item.short >= 480) ||
                      candidates[candidates.length - 1];
                    if (chosen) {
                      setDetectionPictureSize(chosen.size);
                    }
                  })
                  .catch(error => {
                    console.warn(
                      '[SingleMessage] Could not read camera picture sizes:',
                      error,
                    );
                  });
              }
            }}
            onMountError={error => {
              isCameraReadyRef.current = false;
              console.error(
                '[SingleMessage] ❌ Expo camera mount error:',
                error,
              );
              logDetectionProgress('expo_camera_mount_error', {
                message: error?.message || String(error),
              });
            }}
            style={{ width: 320, height: 240 }}
          />
        </View>
      )}
    </View>
  );
};

export default SingleMessage;
