import React, { useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TextInput,
  Pressable,
  RefreshControl,
  Alert,
  Keyboard,
  Platform,
  ToastAndroid,
  Vibration,
  type TextInputInstance,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSelector, useDispatch } from 'react-redux';
import api, { userAPI, debugAuth } from '../lib/api';
import { setProfile } from '../reducers/profileReducer';
import { RootState, AppDispatch } from '../store';
import UserPP from '../components/UserPP';
import VoiceTextInput from '../components/VoiceTextInput';
import AIAgentModal from '../components/AIAgentModal';
import RequestActions from '../components/RequestActions';
import ChatRowMenu, { type ChatRowMenuTarget } from '../components/ChatRowMenu';
import {
  CHAT_ROW_ACTIONS,
  chatRowError,
  listHasId,
  runChatRowAction,
  type ChatRowAction,
} from '../lib/chatRowActions';
import { contactTime, requestText } from '../lib/requestContacts';
import {
  PEOPLE_ROW_LIMIT,
  lastSeenMs,
  recentlyActiveConnects,
  shortAgo,
  spokenAgo,
} from '../lib/recentlyActive';
import { type AgentSpeechLanguage } from '../services/agentSpeechService';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { hideTabBarForChat } from '../lib/chatScreenChrome';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import { useSocket } from '../contexts/SocketContext';
import {
  fetchChatList,
  updateUnreadMessageCount,
  markMessagesAsRead,
} from '../reducers/chatReducer';
import moment from 'moment';
import ListItemSkeleton from '../components/skeleton/ListItemSkeleton';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { getColorWithOpacity } from '../theme/colors';
import { glassFill, glassHairline } from '../theme/glass';
import GlassBackground from '../components/glass/GlassBackground';

const idsMatch = (a?: string | number | null, b?: string | number | null) =>
  a != null && b != null && String(a) === String(b);

const firstName = (fullName?: string) => {
  const name = (fullName || '').trim();
  if (!name) return 'Connect';
  return name.split(/\s+/)[0];
};

const isAudioAttachment = (url?: string | boolean | null) => {
  if (typeof url !== 'string') return false;
  return /\.(mp3|m4a|aac|ogg|oga|opus|wav|webm)(\?|#|$)/i.test(url);
};

const isImageAttachment = (url?: string | boolean | null) => {
  if (typeof url !== 'string') return false;
  return /\.(jpg|jpeg|png|gif|bmp|webp|svg)(\?|#|$)/i.test(url);
};

type PreviewKind =
  | 'text'
  | 'photo'
  | 'voice'
  | 'video-call'
  | 'audio-call'
  | 'missed-video'
  | 'missed-audio'
  | 'attachment';

function getLastMessagePreview(lastMessage: any): {
  text: string;
  kind: PreviewKind;
} {
  if (
    !lastMessage ||
    (!lastMessage.message &&
      !lastMessage.attachment &&
      !lastMessage.messageType)
  ) {
    return { text: 'Start a conversation', kind: 'text' };
  }

  // The content of a secure message never appears in the chat list.
  if (lastMessage.messageType === 'secure') {
    return { text: '🔒 Secure message', kind: 'text' };
  }

  if (lastMessage.messageType === 'call') {
    const isVideo = lastMessage.callType === 'video';
    const isMissed = lastMessage.callEvent === 'missed';
    if (isMissed) {
      return {
        text: isVideo ? 'Missed video call' : 'Missed audio call',
        kind: isVideo ? 'missed-video' : 'missed-audio',
      };
    }
    return {
      text: lastMessage.message || (isVideo ? 'Video call' : 'Audio call'),
      kind: isVideo ? 'video-call' : 'audio-call',
    };
  }

  if (
    lastMessage.messageType === 'audio' ||
    isAudioAttachment(lastMessage.attachment)
  ) {
    return { text: 'Voice message', kind: 'voice' };
  }

  const messageText = String(
    lastMessage?.message || lastMessage?.text || lastMessage?.content || '',
  ).trim();
  if (messageText) return { text: messageText, kind: 'text' };

  if (isImageAttachment(lastMessage.attachment) || lastMessage.attachment) {
    return {
      text: isImageAttachment(lastMessage.attachment) ? 'Photo' : 'Attachment',
      kind: isImageAttachment(lastMessage.attachment) ? 'photo' : 'attachment',
    };
  }

  return { text: 'Start a conversation', kind: 'text' };
}

const PREVIEW_ICONS: Record<PreviewKind, string | null> = {
  text: null,
  photo: 'photo',
  voice: 'mic',
  'video-call': 'videocam',
  'audio-call': 'call',
  'missed-video': 'missed-video-call',
  'missed-audio': 'phone-missed',
  attachment: 'attach-file',
};

function getShortTimeAgo(timestamp?: string | Date | null) {
  if (!timestamp) return '';
  const time = moment(timestamp);
  if (!time.isValid()) return '';

  const now = moment();
  const seconds = Math.max(0, now.diff(time, 'seconds'));
  if (seconds < 45) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  if (now.year() === time.year()) return time.format('MMM D');
  return time.format('MMM D, YYYY');
}

function countUnread(messages: any[] | undefined, myId?: string) {
  if (!myId || !Array.isArray(messages)) return 0;
  return messages.reduce((count, message) => {
    if (message && idsMatch(message.receiverId, myId) && !message.isSeen)
      return count + 1;
    return count;
  }, 0);
}

const CHAT_LIST_STORAGE_KEY = 'chat_list';

const saveChatListToStorage = async (chatList: any[], userId: string) => {
  try {
    const storageKey = `${CHAT_LIST_STORAGE_KEY}_${userId}`;
    const dataToStore = {
      chatList,
      timestamp: new Date().toISOString(),
      userId,
    };
    await AsyncStorage.setItem(storageKey, JSON.stringify(dataToStore));
  } catch (error) {
    console.error('Error saving chat list to AsyncStorage:', error);
  }
};

const loadChatListFromStorage = async (userId: string) => {
  try {
    const storageKey = `${CHAT_LIST_STORAGE_KEY}_${userId}`;
    const storedData = await AsyncStorage.getItem(storageKey);
    if (storedData) {
      const parsedData = JSON.parse(storedData);
      return parsedData.chatList || [];
    }
    return [];
  } catch (error) {
    console.error('Error loading chat list from AsyncStorage:', error);
    return [];
  }
};

const clearChatListFromStorage = async (userId: string) => {
  try {
    const storageKey = `${CHAT_LIST_STORAGE_KEY}_${userId}`;
    await AsyncStorage.removeItem(storageKey);
  } catch (error) {
    console.error('Error clearing chat list from AsyncStorage:', error);
  }
};

export { clearChatListFromStorage };

/** One empty list for all renders, so memos that depend on it hold. */
const EMPTY_IDS: string[] = [];

const ConversationRow = React.memo(
  ({
    person,
    last,
    unreadCount,
    isOnline,
    showDivider,
    myId,
    colors,
    item,
    onOpen,
    onMenu,
    request,
    blocked,
  }: {
    person: any;
    last?: any;
    /** Here because of a pending connect request. */
    request?: { kind: 'received' | 'sent'; at?: string };
    unreadCount: number;
    isOnline: boolean;
    showDivider: boolean;
    myId?: string;
    colors: any;
    /** The row's chat. Passed back to the handlers, so the list can hand
     *  every row the same two functions and the memo holds. */
    item: any;
    onOpen: (person: any) => void;
    /** Opens the row's menu: clear, delete, block. */
    onMenu?: (item: any) => void;
    /** I have blocked this person. */
    blocked?: boolean;
  }) => {
    const onPress = useCallback(() => onOpen(person), [onOpen, person]);
    const openMenu = useCallback(() => onMenu?.(item), [onMenu, item]);
    const onLongPress = onMenu ? openMenu : undefined;
    const asking = requestText({ request, messages: last ? [last] : [] });
    const preview = asking
      ? { text: asking, kind: 'text' as PreviewKind }
      : getLastMessagePreview(last);
    const time = last?.timestamp || request?.at;
    const isOutgoing = last && idsMatch(last.senderId, myId);
    const isUnread = unreadCount > 0;
    const previewIcon = PREVIEW_ICONS[preview.kind];
    const previewColor = isUnread ? colors.text.primary : colors.text.secondary;
    const nameColor = isUnread ? colors.text.primary : colors.text.primary;
    const missed =
      preview.kind === 'missed-video' || preview.kind === 'missed-audio';

    return (
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        android_ripple={{ color: colors.border.muted }}
        accessibilityRole="button"
        accessibilityHint={
          onLongPress ? 'Hold for clear, delete and block' : undefined
        }
        accessibilityActions={
          onLongPress ? [{ name: 'longpress', label: 'More options' }] : undefined
        }
        onAccessibilityAction={event => {
          if (event.nativeEvent.actionName === 'longpress') onLongPress?.();
        }}
        accessibilityLabel={`${person?.fullName || 'User'}${
          blocked ? ', blocked' : ''
        }${isOnline ? ', online' : ''}. ${isOutgoing ? 'You: ' : ''}${preview.text}. ${getShortTimeAgo(
          time,
        )}${isUnread ? `. ${unreadCount} unread` : ''}`}
        style={({ pressed }) => [
          styles.conversationRow,
          {
            backgroundColor: pressed
              ? colors.surface.secondary
              : isUnread
              ? getColorWithOpacity(colors.primary, 0.08)
              : 'transparent',
          },
        ]}
      >
        <UserPP image={person?.profilePic} isActive={isOnline} size={54} />
        <View
          style={[
            styles.conversationBody,
            showDivider && {
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: glassHairline(colors),
            },
          ]}
        >
          <View style={styles.conversationTop}>
            <Text
              style={[
                styles.conversationName,
                { color: nameColor, fontWeight: isUnread ? '700' : '600' },
              ]}
              numberOfLines={1}
            >
              {person?.fullName || 'User'}
            </Text>
            {blocked ? (
              <Icon
                name="block"
                size={14}
                color={colors.text.tertiary}
                style={styles.blockedMark}
                accessibilityLabel="Blocked"
              />
            ) : null}
            {time ? (
              <Text
                style={[
                  styles.conversationTime,
                  { color: isUnread ? colors.primary : colors.text.tertiary },
                ]}
              >
                {getShortTimeAgo(time)}
              </Text>
            ) : null}
          </View>
          <View style={styles.conversationBottom}>
            <View style={styles.previewRow}>
              {isOutgoing && last ? (
                <Icon
                  name={last.isSeen ? 'done-all' : 'done'}
                  size={15}
                  color={last.isSeen ? colors.primary : colors.text.tertiary}
                  style={styles.previewStatus}
                />
              ) : null}
              {previewIcon ? (
                <Icon
                  name={previewIcon}
                  size={14}
                  color={missed ? colors.status.error : previewColor}
                  style={styles.previewStatus}
                />
              ) : null}
              <Text
                style={[
                  styles.previewText,
                  {
                    color: missed ? colors.status.error : previewColor,
                    fontWeight: isUnread ? '600' : '400',
                  },
                ]}
                numberOfLines={1}
              >
                {isOutgoing ? `You: ${preview.text}` : preview.text}
              </Text>
            </View>
            {request?.kind === 'received' && myId ? (
              <RequestActions
                personId={String(person._id)}
                name={person?.fullName || 'User'}
                myId={myId}
                colors={colors}
              />
            ) : null}
            {isUnread ? (
              <View
                style={[
                  styles.unreadBadge,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  style={[
                    styles.unreadBadgeText,
                    { color: colors.text.inverse },
                  ]}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  },
);

ConversationRow.displayName = 'ConversationRow';

const Message = React.memo(() => {
  const tabBarScroll = useTabBarScroll();
  const dispatch = useDispatch<AppDispatch>();
  const { colors: themeColors } = useTheme();
  const profileData = useSelector((state: RootState) => state.profile);
  const unreadMessageCount = useSelector(
    (state: RootState) => state.chat.unreadMessageCount,
  );
  const [isLoading, setIsLoading] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [refreshing, setRefreshing] = React.useState(false);
  const [aiAgentVisible, setAiAgentVisible] = React.useState(false);
  const [aiAgentRestoreRequest, setAiAgentRestoreRequest] = React.useState(0);
  const [pendingAiVoiceLanguage, setPendingAiVoiceLanguage] = React.useState<AgentSpeechLanguage | null>(null);
  const activeConnectsValue = useSelector(
    (state: RootState) => state.presence.activeConnects,
  );
  const activeConnects = Array.isArray(activeConnectsValue)
    ? activeConnectsValue
    : EMPTY_IDS;
  const onlineIds = useMemo(() => new Set<string>(activeConnects), [activeConnects]);
  const lastSeenMap = useSelector(
    (state: RootState) => state.presence.lastSeen,
  );
  // The "5m" marks in the people row count up while the screen stays open.
  const [minuteTick, setMinuteTick] = React.useState(0);
  useFocusEffect(
    useCallback(() => {
      setMinuteTick(tick => tick + 1);
      const timer = setInterval(() => setMinuteTick(tick => tick + 1), 60000);
      return () => clearInterval(timer);
    }, []),
  );
  const {
    chats: rawChatList,
    loading: chatLoading,
    error: chatError,
  } = useSelector(
    (state: RootState) =>
      state.chat as {
        chats: any[];
        loading: boolean;
        error: string | null;
      },
  );
  const chatList = Array.isArray(rawChatList) ? rawChatList : [];

  const { isConnected, checkUserActive } = useSocket();
  const searchInputRef = useRef<TextInputInstance>(null);
  const navigation = useNavigation();

  const sortedConnects = useMemo(() => {
    const profileConnects = profileData?.connects ?? profileData?.friends;
    const connectsList = Array.isArray(profileConnects)
      ? [...profileConnects]
      : [];
    return connectsList.sort((a: any, b: any) => {
      const aActive = activeConnects.includes(a?._id) ? 1 : 0;
      const bActive = activeConnects.includes(b?._id) ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const aName = (a?.fullName || '').toLowerCase();
      const bName = (b?.fullName || '').toLowerCase();
      return aName.localeCompare(bName);
    });
  }, [profileData?.connects, profileData?.friends, activeConnects]);

  const onlineConnects = useMemo(
    () =>
      (sortedConnects || []).filter((connect: any) =>
        activeConnects.includes(connect?._id),
      ),
    [sortedConnects, activeConnects],
  );

  // After the people who are online: the connects who were online last.
  const recentConnects = useMemo(
    () =>
      recentlyActiveConnects(
        sortedConnects,
        onlineIds,
        lastSeenMap,
        Math.max(0, PEOPLE_ROW_LIMIT - onlineConnects.length),
      ),
    [sortedConnects, onlineIds, lastSeenMap, onlineConnects.length],
  );

  const openChat = useCallback(
    (connect: any) => {
      if (!connect) return;
      Keyboard.dismiss();
      hideTabBarForChat(navigation);
      (navigation as any).navigate('SingleMessage', { connect });
    },
    [navigation],
  );

  useEffect(() => {
    const loadStoredChatList = async () => {
      if (profileData?._id) {
        await loadChatListFromStorage(profileData._id);
      }
    };
    loadStoredChatList();
  }, [profileData?._id]);

  useEffect(() => {
    if (profileData?._id) {
      debugAuth().then(({ user, token }) => {
        console.log('Auth debug result:', {
          hasUser: !!user,
          hasToken: !!token,
        });
      });
      dispatch(fetchChatList(profileData._id)).then(() => {
        dispatch(updateUnreadMessageCount(profileData._id));
      });
    }
  }, [dispatch, profileData?._id]);

  // Every time the list is opened again it is asked anew: what is in memory
  // may be from before someone asked to connect.
  const openedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      const myId = profileData?._id;
      if (!myId) return;
      if (!openedBefore.current) {
        openedBefore.current = true; // the effect above is loading it
        return;
      }
      dispatch(fetchChatList(myId)).then(() => {
        dispatch(updateUnreadMessageCount(myId));
      });
    }, [dispatch, profileData?._id]),
  );

  useEffect(() => {
    if (chatList && chatList.length > 0 && profileData?._id) {
      const timeoutId = setTimeout(() => {
        saveChatListToStorage(chatList, profileData._id);
      }, 500);
      return () => clearTimeout(timeoutId);
    }
  }, [chatList?.length, profileData?._id]);

  // Who is in the list, as one string: the list itself is a new array after
  // every message, and asking the server about each contact again on each of
  // those (one round trip per contact) made the list and the open chat
  // re-render once per answer.
  const contactIdsKey = useMemo(
    () =>
      (chatList || [])
        .map(contact => contact?.person?._id)
        .filter(Boolean)
        .join(','),
    [chatList],
  );

  useEffect(() => {
    if (!isConnected || !contactIdsKey || !profileData?._id) return;
    contactIdsKey.split(',').forEach(id => {
      checkUserActive(id, profileData._id);
    });
  }, [isConnected, contactIdsKey, profileData?._id, checkUserActive]);

  const sortedChatList = useMemo(() => {
    const list = [...(chatList || [])].filter(item => item?.person?._id);
    // By the last message or the connect request.
    return list.sort((a: any, b: any) => contactTime(b) - contactTime(a));
  }, [chatList]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredChatList = useMemo(() => {
    if (!normalizedQuery) return sortedChatList;
    return sortedChatList.filter((item: any) => {
      const person = item?.person || {};
      const name = (person.fullName || '').toLowerCase();
      const username = (person.username || person.nickname || '').toLowerCase();
      const lastText = getLastMessagePreview(
        item?.messages?.[0],
      ).text.toLowerCase();
      return (
        name.includes(normalizedQuery) ||
        username.includes(normalizedQuery) ||
        lastText.includes(normalizedQuery)
      );
    });
  }, [sortedChatList, normalizedQuery]);

  const peopleStrip = useMemo(() => {
    if (normalizedQuery) {
      return (sortedConnects || [])
        .filter((connect: any) =>
          (connect.fullName || '').toLowerCase().includes(normalizedQuery),
        )
        .slice(0, 20);
    }
    if (onlineConnects.length > 0 || recentConnects.length > 0) {
      return [...onlineConnects, ...recentConnects];
    }
    if (!sortedChatList.length) return (sortedConnects || []).slice(0, 16);
    return [];
  }, [
    normalizedQuery,
    sortedConnects,
    onlineConnects,
    recentConnects,
    sortedChatList.length,
  ]);

  const peopleStripTitle = normalizedQuery
    ? 'People'
    : onlineConnects.length > 0
    ? 'Active now'
    : recentConnects.length > 0
    ? 'Recently active'
    : 'Connects';

  const headerSubtitle = useMemo(() => {
    if (unreadMessageCount > 0 && onlineConnects.length > 0) {
      return `${unreadMessageCount} unread · ${onlineConnects.length} online`;
    }
    if (unreadMessageCount > 0) return `${unreadMessageCount} unread`;
    if (onlineConnects.length > 0) return `${onlineConnects.length} online`;
    if (sortedChatList.length > 0) {
      return `${sortedChatList.length} conversation${
        sortedChatList.length === 1 ? '' : 's'
      }`;
    }
    return 'Chats and calls with connects';
  }, [unreadMessageCount, onlineConnects.length, sortedChatList.length]);

  const fetchProfile = useCallback(async () => {
    try {
      if (!profileData?._id) return;
      setIsLoading(true);
      const response = await userAPI.getProfile(profileData._id);
      dispatch(setProfile(response.data));
    } catch (error) {
      console.error('Error fetching profile:', error);
    } finally {
      setIsLoading(false);
    }
  }, [dispatch, profileData?._id]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (profileData?._id) {
      await dispatch(fetchChatList(profileData._id));
      dispatch(updateUnreadMessageCount(profileData._id));
    }
    if (!profileData || typeof profileData !== 'object' || Object.keys(profileData).length === 0) {
      await fetchProfile();
    }
    setRefreshing(false);
  }, [profileData, dispatch, fetchProfile]);

  const markAllAsRead = useCallback(() => {
    const myId = profileData?._id;
    if (!myId) return;
    // Saved on the server too, or the next chat-list load shows them unread
    // again; on failure reload the list so the badges match the server.
    api.post('/message/seen-all').catch(error => {
      console.error('Error marking all messages as read:', error);
      dispatch(fetchChatList(myId)).then(() => {
        dispatch(updateUnreadMessageCount(myId));
      });
    });
    (chatList || []).forEach((chat: any) => {
      if (chat?.person?._id) {
        dispatch(
          markMessagesAsRead({
            chatId: chat.person._id,
            currentUserId: profileData._id,
          }),
        );
      }
    });
  }, [chatList, dispatch, profileData?._id]);

  const openOptions = useCallback(() => {
    const buttons: any[] = [
      unreadMessageCount > 0
        ? { text: 'Mark all as read', onPress: markAllAsRead }
        : null,
      {
        text: 'Message settings',
        onPress: () =>
          (navigation as any).navigate('Menu', {
            screen: 'Settings',
            params: { tab: 'message' },
          }),
      },
      { text: 'Cancel', style: 'cancel' },
    ].filter(Boolean);
    Alert.alert('Messages', undefined, buttons);
  }, [markAllAsRead, navigation, unreadMessageCount]);

  const openAiAgentWithVoice = useCallback((voiceLanguage: AgentSpeechLanguage | null = null) => {
    setPendingAiVoiceLanguage(voiceLanguage);
    setAiAgentRestoreRequest(request => request + 1);
    setAiAgentVisible(true);
  }, []);

  const chooseAiVoiceLanguage = useCallback(() => {
    Alert.alert('Voice input language', 'Choose your voice language', [
      { text: 'Auto', onPress: () => openAiAgentWithVoice('auto') },
      { text: 'বাংলা', onPress: () => openAiAgentWithVoice('bn-BD') },
      { text: 'English', onPress: () => openAiAgentWithVoice('en-US') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [openAiAgentWithVoice]);

  const blockedUsers = (profileData as any)?.blockedUsers;

  // The menu of one row: clear the conversation, delete the chat, block.
  const [rowMenu, setRowMenu] = React.useState<ChatRowMenuTarget | null>(null);
  const [rowBusy, setRowBusy] = React.useState<ChatRowAction | null>(null);
  const [rowError, setRowError] = React.useState<string | null>(null);

  const openRowMenu = useCallback((item: any) => {
    if (!item?.person?._id) return;
    Keyboard.dismiss();
    Vibration.vibrate(8);
    setRowError(null);
    setRowMenu({
      person: item.person,
      hasMessages: Array.isArray(item.messages) && item.messages.length > 0,
    });
  }, []);

  const closeRowMenu = useCallback(() => {
    setRowMenu(null);
    setRowError(null);
  }, []);

  const runRowAction = useCallback(
    async (kind: ChatRowAction) => {
      const person = rowMenu?.person;
      const myId = profileData?._id;
      if (!person?._id || !myId || rowBusy) return;
      setRowBusy(kind);
      setRowError(null);
      try {
        await runChatRowAction({
          kind,
          personId: String(person._id),
          myId: String(myId),
          blockedUsers,
          dispatch,
        });
        setRowMenu(null);
        if (Platform.OS === 'android') {
          ToastAndroid.show(
            CHAT_ROW_ACTIONS[kind].done(person.fullName || 'This person'),
            ToastAndroid.SHORT,
          );
        }
      } catch (error) {
        console.error(`Message list: "${kind}" failed:`, error);
        // Shown in the menu, which stays open (an alert cannot be put over
        // an open modal on iOS).
        setRowError(chatRowError(error, kind));
      } finally {
        setRowBusy(null);
      }
    },
    [blockedUsers, dispatch, profileData?._id, rowBusy, rowMenu?.person],
  );

  const renderMessageItem = useCallback(
    ({ item, index }: { item: any; index: number }) => {
      const last = item?.messages?.[0];
      const unread = countUnread(item?.messages, profileData?._id);
      return (
        <ConversationRow
          person={item?.person}
          last={last}
          unreadCount={unread}
          isOnline={onlineIds.has(item?.person?._id)}
          showDivider={index !== filteredChatList.length - 1}
          myId={profileData?._id}
          colors={themeColors}
          item={item}
          onOpen={openChat}
          onMenu={openRowMenu}
          request={item?.request}
          blocked={listHasId(blockedUsers, item?.person?._id)}
        />
      );
    },
    [
      onlineIds,
      filteredChatList.length,
      blockedUsers,
      openChat,
      openRowMenu,
      profileData?._id,
      themeColors,
    ],
  );

  const keyExtractor = useCallback(
    (item: any, index: number) =>
      String(item?.person?._id || item?.id || `chat-${index}`),
    [],
  );

  const listHeaderComponent = useMemo(
    () => (
      <View>
        {peopleStrip.length > 0 && (
          <View style={styles.peopleSection}>
            <View style={styles.sectionHeading}>
              <Text
                style={[
                  styles.sectionTitle,
                  { color: themeColors.text.primary },
                ]}
              >
                {peopleStripTitle}
              </Text>
              {peopleStripTitle === 'Active now' ? (
                <View style={styles.onlineMeta}>
                  <View
                    style={[
                      styles.onlineDot,
                      { backgroundColor: themeColors.status.success },
                    ]}
                  />
                  <Text
                    style={[
                      styles.sectionCount,
                      { color: themeColors.text.secondary },
                    ]}
                  >
                    {onlineConnects.length}
                  </Text>
                </View>
              ) : peopleStripTitle === 'Recently active' ? null : (
                <Text
                  style={[
                    styles.sectionCount,
                    { color: themeColors.text.secondary },
                  ]}
                >
                  {peopleStrip.length}
                </Text>
              )}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.peopleScroll}
              keyboardShouldPersistTaps="handled"
            >
              {peopleStrip.map((connect: any, index: number) => {
                const connectKey =
                  connect?._id ??
                  connect?.id ??
                  `${connect?.fullName || 'connect'}-${index}`;
                const isOnline = activeConnects.includes(connect?._id);
                // Not online: a small mark says how long ago they were.
                const seenAt =
                  isOnline || normalizedQuery
                    ? 0
                    : lastSeenMs(connect, lastSeenMap);
                const seenMark = seenAt ? shortAgo(seenAt) : '';
                return (
                  <Pressable
                    key={connectKey}
                    style={({ pressed }) => [
                      styles.personItem,
                      pressed && { opacity: 0.72 },
                    ]}
                    onPress={() => openChat(connect)}
                    accessibilityRole="button"
                    accessibilityLabel={`Message ${
                      connect.fullName || 'connect'
                    }${
                      isOnline
                        ? ', online'
                        : seenAt
                        ? `, ${spokenAgo(seenAt)}`
                        : ''
                    }`}
                  >
                    <View>
                      <UserPP
                        image={connect.profilePic}
                        isActive={isOnline}
                        size={58}
                      />
                      {seenMark ? (
                        <View
                          style={[
                            styles.seenMark,
                            {
                              backgroundColor: themeColors.surface.primary,
                              borderColor: themeColors.background.primary,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.seenMarkText,
                              { color: themeColors.status.success },
                            ]}
                            numberOfLines={1}
                          >
                            {seenMark}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.personName,
                        { color: themeColors.text.secondary },
                      ]}
                      numberOfLines={1}
                    >
                      {firstName(connect.fullName)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        <View style={styles.sectionHeading}>
          <Text
            style={[styles.sectionTitle, { color: themeColors.text.primary }]}
          >
            Chats
          </Text>
          <Text
            style={[styles.sectionCount, { color: themeColors.text.secondary }]}
          >
            {normalizedQuery
              ? `${filteredChatList.length}/${sortedChatList.length}`
              : sortedChatList.length}
          </Text>
        </View>
      </View>
    ),
    [
      peopleStrip,
      peopleStripTitle,
      themeColors.text.primary,
      themeColors.text.secondary,
      themeColors.status.success,
      themeColors.surface.primary,
      themeColors.background.primary,
      activeConnects,
      onlineConnects.length,
      lastSeenMap,
      minuteTick,
      openChat,
      normalizedQuery,
      filteredChatList.length,
      sortedChatList.length,
    ],
  );

  const chatListEmptyComponent = useMemo(() => {
    if (chatLoading || isLoading) {
      return <ListItemSkeleton count={8} />;
    }

    if (chatError) {
      return (
        <View style={styles.emptyState}>
          <View
            style={[
              styles.emptyIconWrap,
              {
                backgroundColor: getColorWithOpacity(
                  themeColors.status.error,
                  0.12,
                ),
              },
            ]}
          >
            <Icon
              name="error-outline"
              size={28}
              color={themeColors.status.error}
            />
          </View>
          <Text
            style={[styles.emptyTitle, { color: themeColors.text.primary }]}
          >
            Couldn't load chats
          </Text>
          <Text
            style={[styles.emptyCopy, { color: themeColors.text.secondary }]}
          >
            Pull down to try again.
          </Text>
        </View>
      );
    }

    if (normalizedQuery) {
      return (
        <View style={styles.emptyState}>
          <View
            style={[
              styles.emptyIconWrap,
              { backgroundColor: glassFill(themeColors.surface.secondary) },
            ]}
          >
            <Icon name="search" size={28} color={themeColors.text.tertiary} />
          </View>
          <Text
            style={[styles.emptyTitle, { color: themeColors.text.primary }]}
          >
            No chats match “{searchQuery.trim()}”
          </Text>
          <Text
            style={[styles.emptyCopy, { color: themeColors.text.secondary }]}
          >
            Try a different name, or start a new conversation from People above.
          </Text>
          <Pressable
            onPress={() => setSearchQuery('')}
            style={({ pressed }) => [
              styles.emptyAction,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.emptyActionText,
                { color: themeColors.text.primary },
              ]}
            >
              Clear search
            </Text>
          </Pressable>
        </View>
      );
    }

    return (
      <View style={styles.emptyState}>
        <View
          style={[
            styles.emptyIconWrap,
            { backgroundColor: getColorWithOpacity(themeColors.primary, 0.14) },
          ]}
        >
          <Icon
            name="chat-bubble-outline"
            size={28}
            color={themeColors.primary}
          />
        </View>
        <Text style={[styles.emptyTitle, { color: themeColors.text.primary }]}>
          No conversations yet
        </Text>
        <Text style={[styles.emptyCopy, { color: themeColors.text.secondary }]}>
          Pick a connect above or find people to start chatting.
        </Text>
        <Pressable
          onPress={() => (navigation as any).navigate('Connects')}
          style={({ pressed }) => [
            styles.emptyAction,
            {
              backgroundColor: themeColors.primary,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.emptyActionText,
              { color: themeColors.text.inverse },
            ]}
          >
            Find connects
          </Text>
        </Pressable>
      </View>
    );
  }, [
    chatLoading,
    isLoading,
    chatError,
    normalizedQuery,
    searchQuery,
    themeColors,
    navigation,
  ]);

  return (
    <GlassBackground>
    <View
      style={[
        styles.screen,
        { backgroundColor: 'transparent' },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={[styles.heading, { color: themeColors.text.primary }]}>
            Messages
          </Text>
          <Text
            style={[styles.subtitle, { color: themeColors.text.secondary }]}
          >
            {headerSubtitle}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => (navigation as any).navigate('Connects')}
            accessibilityRole="button"
            accessibilityLabel="New chat"
            hitSlop={8}
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Icon name="edit" size={20} color={themeColors.text.primary} />
          </Pressable>
          <Pressable
            onPress={openOptions}
            accessibilityRole="button"
            accessibilityLabel="Message options"
            hitSlop={8}
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Icon
              name="more-horiz"
              size={22}
              color={themeColors.text.primary}
            />
          </Pressable>
          <Pressable
            onPress={() => openAiAgentWithVoice()}
            onLongPress={chooseAiVoiceLanguage}
            accessibilityRole="button"
            accessibilityLabel="Open AI Agent"
            hitSlop={8}
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: glassFill(themeColors.surface.secondary),
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Icon
              name="psychology"
              size={22}
              color={themeColors.text.primary}
            />
          </Pressable>
        </View>
      </View>

      <View
        style={[
          styles.searchBar,
          {
            backgroundColor: glassFill(themeColors.surface.primary),
            borderColor: glassHairline(themeColors),
          },
        ]}
      >
        <Icon name="search" size={20} color={themeColors.text.tertiary} />
        <VoiceTextInput
          ref={searchInputRef}
          placeholder="Search conversations"
          placeholderTextColor={themeColors.text.tertiary}
          style={[styles.searchInput, { color: themeColors.text.primary }]}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search conversations"
        />
        {searchQuery.length > 0 && (
          <Pressable
            onPress={() => {
              setSearchQuery('');
              searchInputRef.current?.focus();
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Icon name="close" size={18} color={themeColors.text.secondary} />
          </Pressable>
        )}
      </View>

      <FlatList
        {...tabBarScroll}
        data={filteredChatList}
        renderItem={renderMessageItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeaderComponent}
        ListEmptyComponent={chatListEmptyComponent}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        extraData={`${activeConnects.length}-${unreadMessageCount}-${normalizedQuery}-${
          Array.isArray(blockedUsers) ? blockedUsers.length : 0
        }`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={50}
        initialNumToRender={10}
        windowSize={10}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[themeColors.primary]}
            tintColor={themeColors.primary}
          />
        }
      />
      <ChatRowMenu
        target={rowMenu}
        blocked={listHasId(blockedUsers, rowMenu?.person?._id)}
        busy={rowBusy}
        error={rowError}
        onAction={runRowAction}
        onClose={closeRowMenu}
      />
      <AIAgentModal
        visible={aiAgentVisible}
        autoStartVoiceLanguage={pendingAiVoiceLanguage}
        restoreRequest={aiAgentRestoreRequest}
        onClose={() => {
          setAiAgentVisible(false);
          setPendingAiVoiceLanguage(null);
        }}
      />
    </View>
    </GlassBackground>
  );
});

Message.displayName = 'Message';

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 12,
  },
  headerCopy: {
    flex: 1,
  },
  heading: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 100,
    flexGrow: 1,
  },
  peopleSection: {
    paddingBottom: 6,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sectionCount: {
    fontSize: 13,
    fontWeight: '500',
  },
  onlineMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  peopleScroll: {
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  personItem: {
    alignItems: 'center',
    width: 72,
    marginRight: 4,
  },
  seenMark: {
    position: 'absolute',
    right: -4,
    bottom: -2,
    minWidth: 26,
    paddingHorizontal: 5,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seenMarkText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  personName: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '500',
    maxWidth: 70,
    textAlign: 'center',
  },
  conversationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 76,
  },
  conversationBody: {
    flex: 1,
    marginLeft: 12,
    paddingVertical: 12,
    paddingRight: 8,
    minHeight: 76,
    justifyContent: 'center',
  },
  conversationTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  conversationName: {
    flex: 1,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  blockedMark: {
    // conversationTop's gap spaces it from the name and the time.
    marginLeft: -4,
  },
  conversationTime: {
    fontSize: 12,
    fontWeight: '600',
  },
  conversationBottom: {
    marginTop: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  previewStatus: {
    marginRight: 4,
  },
  previewText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingTop: 36,
    paddingBottom: 24,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  emptyCopy: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyAction: {
    marginTop: 16,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  emptyActionText: {
    fontSize: 14,
    fontWeight: '700',
  },
});

export default Message;
