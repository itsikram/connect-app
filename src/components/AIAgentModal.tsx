import { sizedImage } from '../lib/imageUrl';
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Dimensions,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
  DeviceEventEmitter,
  type TextInputInstance,
} from 'react-native';
import Modal, { useRealSafeAreaInsets } from './SystemBarsModal';
import GlassSurface from './glass/GlassSurface';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { useSelector } from 'react-redux';
import { useTheme, ExtendedThemeType } from '../contexts/ThemeContext';
import { useSettings } from '../contexts/SettingsContext';
import { AuthContext } from '../contexts/AuthContext';
import { useLudoGame } from '../contexts/LudoGameContext';
import { useChessGame } from '../contexts/ChessGameContext';
import { useCarromGame } from '../contexts/CarromGameContext';
import { useParlorGame } from '../contexts/ParlorGameContext';
import { useSocket } from '../contexts/SocketContext';
import useComposerLiveTranscribe, {
  mergeTranscriptText,
  restoreChatPlaybackAudioMode,
} from '../hooks/useComposerLiveTranscribe';
import {
  clearAgentChat,
  createAutoReplyGate,
  fetchAIProviderStatus,
  fetchLatestAgentChat,
  mergeRestoredAgentHistory,
  narrateAgentResults,
  sanitizeAgentHistory,
  saveAgentChat,
  streamAgentReply,
  AIProvider,
  AIProviderStatus,
} from '../services/aiAgentService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AgentActionDefinition,
  AgentActionResult,
  createMobileAgentActionAdapter,
  executeAgentActions,
  getAgentActionLabel,
  matchAgentTask,
  parseAgentIntent,
} from '../services/agentActionCatalog';
import {
  AgentPerson,
  createPersonResolver,
  getConnectDisplayName,
  isSamePerson,
  matchSpokenChoice,
  ProfileChoice,
  toAgentPerson,
} from '../services/agentPeople';
import {
  findExactPerson,
  isExactName,
  parseFastCommand,
} from '../services/agentFastCommand';
import {
  extractPlanMessage,
  looksLikePlanJson,
} from '../services/agentPlanJson';
import { AgentMemory } from '../services/agentPromptContext';
import { Audio } from '../lib/avCompat';
import { isCallBusy, newCallChannelName } from '../lib/callSession';
import { isWalkieActive, onWalkieActiveChange } from '../lib/walkieSession';
import { isMicBusyWith } from '../lib/micSession';
import {
  AgentSpeechLanguage,
  createAgentSpeechController,
  detectAgentSpeechLanguage,
  stopAllAgentSpeech,
} from '../services/agentSpeechService';
import { AgentMessage } from '../types/aiAgent';
import type { AssistantRequest } from '../lib/assistantWidget';
import {
  isAgentSpeaking,
  isLikelyAgentEcho,
  onAgentSpeakingChange,
  waitForAgentSilence,
} from '../services/agentEcho';
import {
  applyRelationshipChange,
  findRelation,
  normalizeRelationshipTypes,
  stripHonorifics,
} from '../services/agentRelations';
import {
  HEALTH_COACH_ACTIONS,
  HEALTH_REPORT_ACTIONS,
  isHealthAction,
  planHealthAction,
} from '../services/agentHealth';
import {
  findAgentSetting,
  resolveAgentSetting,
} from '../services/agentSettings';
import {
  AgentActionIntent,
  PERSONAL_ACTIONS,
} from '../services/agentActionCatalog';
import {
  currentSessionMessages,
  decideSessionChange,
  splitNewTopicRequest,
} from '../services/agentSession';
import { RootState } from '../store';
import api, { connectAPI, profileAPI, userAPI } from '../lib/api';
import { emitStartAudioCall, emitStartVideoCall } from '../lib/callEvents';
import { navigate as navigateWithQueue } from '../lib/navigationService';
import { GAMES, type GameId } from '../lib/games';
import { startAgentYoutubeDownload } from '../lib/agentYoutube';
import { glassFill, glassHairline } from '../theme/glass';
import { PLAY_STORE } from '../config/store';
import {
  askedToRemember,
  isAskedFor,
  isOnlyAssistantName,
  memoryLines,
  reminderTime,
  withoutAssistantName,
} from '../assistant/assistantRules';
import {
  clearVoiceNote,
  findMemories,
  forgetMemory,
  getAssistant,
  listMemories,
  refreshAssistant,
  rememberThis,
  setAssistantAccount,
  useAssistant,
  voiceIsGone,
} from '../assistant/assistantState';
import { assistantTexts, problemText } from '../assistant/assistantTexts';
import { useHeardVoice } from '../assistant/serverVoice';
import AssistantSetup from './assistant/AssistantSetup';
import { useReport } from './report/useReport';

interface Props {
  visible: boolean;
  onClose: () => void;
  autoStartVoiceLanguage?: AgentSpeechLanguage | null;
  voiceStartRequest?: number;
  restoreRequest?: number;
  /** From a home screen widget: something to type or ask. */
  request?: AssistantRequest | null;
}
const id = () => `${Date.now()}-${Math.random()}`;
const welcome = (): AgentMessage => ({
  id: id(),
  type: 'agent',
  timestamp: new Date().toISOString(),
  content:
    'Hi! I am Connect AI Agent. Ask me to search, navigate, or help with Connect.',
});
const AI_PROVIDER_STORAGE_KEY = '@connect/ai-provider';
// Hands-free conversation ends after this long without speech.
const VOICE_INACTIVITY_TIMEOUT_MS = 90_000;
const providerLabels: Record<AIProvider, string> = {
  gemini: 'Gemini',
  claude: 'Claude',
  openai: 'OpenAI',
  cursor: 'Cursor',
  grok: 'Grok',
  groq: 'Groq Cloud',
  ollama: 'Ollama (Local)',
};

/** The microphone and speaker belong to a call or the walkie-talkie. */
const isVoiceBusy = () => isCallBusy() || isWalkieActive();

// After these, the phone plays video/audio: hands-free listening pauses so the
// agent does not transcribe the media (or itself) as new commands.
const MEDIA_ACTIONS = new Set([
  'PLAY_VIDEO',
  'SEARCH_VIDEO',
  'SEARCH_YOUTUBE',
  'DOWNLOAD_YOUTUBE',
  'navigate_videos',
  'navigate_media_player',
  'navigate_youtube',
  'navigate_facebook',
  'navigate_video_library',
  'navigate_downloads',
]);

// Phrases that end a hands-free conversation.
const STOP_CONVERSATION =
  /^(stop|stop listening|bye|goodbye|that'?s all|thank you,? that'?s all|nothing else|থামো|থামুন|থাক|বিদায়|আর কিছু না|আর কিছু লাগবে না|আপাতত এটুকুই|bas|thik ache bye|ar kichu na)[.!।\s]*$/i;

const toList = (
  data: unknown,
  keys: string[],
): Array<Record<string, unknown>> => {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  const record = data as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      const nested = toList(value, keys);
      if (nested.length) return nested;
    }
  }
  return [];
};

const bulletList = (items: string[], max = 8) => {
  const shown = items.slice(0, max).map(item => `• ${item}`);
  if (items.length > max) shown.push(`…and ${items.length - max} more`);
  return shown.join('\n');
};

const matchesQuery = (text: string, query?: string) =>
  !query || text.toLowerCase().includes(query.trim().toLowerCase());

/** Loads the user's own data and turns it into a short chat-ready summary. */
const summarizeAppData = async (
  rawType: string,
  query: string | undefined,
  profile: unknown,
  knownConnects: Array<{ name: string; username?: string }>,
): Promise<string> => {
  const type = rawType.trim().toLowerCase().replace(/s$/, '');
  const ownProfile = (profile || {}) as Record<string, unknown>;
  const ownId = String(ownProfile._id || '');

  if (type === 'task' || type === 'todo') {
    const tasks = toList((await api.get('/tasks')).data, ['tasks']).filter(
      task => matchesQuery(String(task.text || ''), query),
    );
    if (!tasks.length) return 'You have no matching tasks.';
    const open = tasks.filter(task => !task.completed);
    return `You have ${open.length} open of ${
      tasks.length
    } tasks:\n${bulletList(
      tasks.map(
        task => `${task.completed ? '✓' : '○'} ${String(task.text || '')}`,
      ),
    )}`;
  }
  if (type === 'note') {
    const notes = toList((await api.get('/notes')).data, ['notes']).filter(
      note => matchesQuery(`${note.title || ''} ${note.content || ''}`, query),
    );
    if (!notes.length) return 'You have no matching notes.';
    return `You have ${notes.length} notes:\n${bulletList(
      notes.map(note => String(note.title || note.content || 'Untitled')),
    )}`;
  }
  if (type === 'notification') {
    const items = toList(
      (
        await api.get('/notification', {
          params: { receverId: ownId, limit: 20 },
        })
      ).data,
      ['notifications', 'data'],
    );
    if (!items.length) return 'You have no notifications.';
    const unseen = items.filter(item => !item.isSeen).length;
    return `${unseen} unread of ${
      items.length
    } recent notifications:\n${bulletList(
      items.map(item => String(item.text || item.message || item.title || '')),
      6,
    )}`;
  }
  if (type === 'request') {
    const requests = toList((await connectAPI.getConnectRequest(ownId)).data, [
      'requests',
      'data',
    ]);
    if (!requests.length) return 'You have no pending connect requests.';
    return `You have ${requests.length} connect requests:\n${bulletList(
      requests.map(request => getConnectDisplayName(request)),
    )}`;
  }
  if (type === 'connect' || type === 'friend') {
    const connects = knownConnects.filter(connect =>
      matchesQuery(`${connect.name} ${connect.username || ''}`, query),
    );
    if (!connects.length) return 'No matching connects found.';
    return `You have ${connects.length} connects${
      query ? ` matching "${query}"` : ''
    }:\n${bulletList(
      connects.map(connect => connect.name),
      10,
    )}`;
  }
  if (type === 'event' || type === 'calendar') {
    const events = toList((await api.get('/calendar')).data, ['events']).filter(
      event => matchesQuery(String(event.title || ''), query),
    );
    if (!events.length) return 'You have no calendar events.';
    return `You have ${events.length} events:\n${bulletList(
      events.map(event => {
        const date = event.date ? new Date(String(event.date)) : null;
        const when =
          date && !Number.isNaN(date.getTime())
            ? date.toLocaleDateString([], { month: 'short', day: 'numeric' })
            : '';
        return `${String(event.title || '')}${when ? ` — ${when}` : ''}${
          event.time ? ` ${String(event.time)}` : ''
        }`;
      }),
    )}`;
  }
  if (type === 'habit') {
    const habits = toList((await api.get('/habits')).data, ['habits']);
    if (!habits.length) return 'You are not tracking any habits yet.';
    return `You are tracking ${habits.length} habits:\n${bulletList(
      habits.map(
        habit =>
          `${String(habit.name || '')}${
            habit.streak ? ` — ${String(habit.streak)} day streak` : ''
          }`,
      ),
    )}`;
  }
  const details = [
    `Name: ${getConnectDisplayName(ownProfile)}`,
    ownProfile.username ? `Username: @${String(ownProfile.username)}` : '',
    ownProfile.bio ? `Bio: ${String(ownProfile.bio)}` : '',
    `Connects: ${knownConnects.length}`,
  ].filter(Boolean);
  return details.join('\n');
};

const getActionSpeechText = (action: AgentActionIntent) => {
  const parameters = action.parameters || {};
  const target = String(
    parameters.userName ||
      action.targetName ||
      parameters.query ||
      action.searchQuery ||
      '',
  ).trim();
  const withTarget = (prefix: string, fallback: string) =>
    target ? `${prefix} ${target}` : fallback;

  switch (action.action) {
    case 'START_AUDIO_CALL':
      return withTarget('Calling', 'Starting an audio call');
    case 'START_VIDEO_CALL':
      return withTarget('Starting a video call with', 'Starting a video call');
    case 'END_CALL':
      return 'Ending the call';
    case 'SEND_MESSAGE':
      return withTarget('Sending a message to', 'Sending the message');
    case 'OPEN_CHAT':
      return withTarget('Opening chat with', 'Opening the chat');
    case 'VIEW_PROFILE':
      return withTarget('Opening the profile of', 'Opening the profile');
    case 'SEARCH_USERS':
      return withTarget('Searching for', 'Searching for users');
    case 'FOLLOW_USER':
      return withTarget('Following', 'Following the user');
    case 'UNFOLLOW_USER':
      return withTarget('Unfollowing', 'Unfollowing the user');
    case 'BLOCK_USER':
      return withTarget('Blocking', 'Blocking the user');
    case 'UNBLOCK_USER':
      return withTarget('Unblocking', 'Unblocking the user');
    case 'INVITE_LUDO_PLAYER':
      return `Inviting ${target || 'the player'} to Ludo`;
    case 'INVITE_CHESS_PLAYER':
      return `Inviting ${target || 'the player'} to chess`;
    case 'INVITE_CARROM_PLAYER':
      return `Inviting ${target || 'the player'} to carrom`;
    case 'INVITE_POLICE_PLAYER':
      return `Inviting ${target || 'the player'} to Chor Police`;
    case 'INVITE_CALLBREAK_PLAYER':
      return `Inviting ${target || 'the player'} to Call Break`;
    case 'INVITE_POOL_PLAYER':
      return `Inviting ${target || 'the player'} to pool`;
    case 'OPEN_LUDO':
    case 'start_ludo':
      return 'Starting Ludo';
    case 'start_chess':
      return 'Starting Chess';
    case 'start_carrom':
      return 'Starting Carrom';
    case 'start_chor_police':
      return 'Starting Chor Police';
    case 'start_call_break':
      return 'Starting Call Break';
    case 'start_pool':
      return 'Starting 8 Ball Pool';
    case 'SEARCH_VIDEO':
    case 'SEARCH_YOUTUBE':
      return withTarget('Searching for', 'Searching for a video');
    case 'PLAY_VIDEO':
      return 'Playing the video';
    case 'DOWNLOAD_YOUTUBE':
      return 'Downloading the video';
    case 'OPEN_SETTINGS':
    case 'navigate_settings':
      return 'Opening settings';
    case 'CREATE_TASK':
      return 'Creating the task';
    case 'VIEW_TASKS':
    case 'navigate_tasks':
      return 'Opening your tasks';
    case 'UPDATE_TASK':
      return 'Updating the task';
    case 'CREATE_AUTO_REPLY_RULE':
      return 'Setting an automatic reply';
    case 'CHANGE_SETTING':
      return `Changing ${String(
        parameters.setting || parameters.name || 'your settings',
      )}`;
    case 'SET_RELATIONSHIP':
      return withTarget(
        'Updating your relationship with',
        'Updating the relationship',
      );
    case 'NAVIGATE':
      return `Opening ${String(
        parameters.route || action.targetRoute || 'the requested page',
      )}`;
    case 'navigate_home':
      return 'Opening Home';
    case 'navigate_connects':
      return 'Opening Connects';
    case 'navigate_videos':
      return 'Opening Videos';
    case 'navigate_message':
      return 'Opening Messages';
    case 'navigate_menu':
      return 'Opening Menu';
    case 'navigate_profile':
      return 'Opening your profile';
    case 'navigate_camera':
      return 'Opening Camera';
    case 'navigate_gallery':
      return 'Opening Gallery';
    case 'navigate_video_library':
      return 'Opening your video library';
    case 'navigate_downloads':
      return 'Opening your downloads';
    case 'navigate_media_player':
      return 'Opening the media player';
    case 'navigate_facebook':
      return 'Opening Facebook';
    case 'navigate_youtube':
      return 'Opening YouTube';
    case 'navigate_vpn_browser':
      return 'Opening the VPN browser';
    case 'navigate_cricbuzz':
      return 'Opening Cricbuzz';
    case 'navigate_maps':
      return 'Opening Maps';
    case 'navigate_contacts':
      return 'Opening Contacts';
    case 'speak_text':
      return '';
    case 'logout':
      return 'Logging you out';
    case 'clear_agent_chat':
      return 'Clearing the chat';
    default:
      return `Opening ${action.action.replace(/_/g, ' ').toLowerCase()}`;
  }
};

const AIAgentModal: React.FC<Props> = ({
  visible,
  onClose,
  autoStartVoiceLanguage,
  voiceStartRequest = 0,
  restoreRequest = 0,
  request = null,
}) => {
  const { colors, setTheme } = useTheme();
  const { logout, user } = React.useContext(AuthContext);
  const profile = useSelector((state: RootState) => state.profile);
  const { settings, updateSettings } = useSettings();
  // The action adapter is memoized; read the latest settings through refs.
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const updateSettingsRef = React.useRef(updateSettings);
  updateSettingsRef.current = updateSettings;
  const setThemeRef = React.useRef(setTheme);
  setThemeRef.current = setTheme;
  const profileContext = React.useMemo(
    () => ({
      ...(user?.profile && typeof user.profile === 'object'
        ? user.profile
        : {}),
      ...(profile && typeof profile === 'object' ? profile : {}),
    }),
    [profile, user?.profile],
  );
  const { requestLudoInvite } = useLudoGame();
  const { requestChessInvite } = useChessGame();
  const { requestCarromInvite } = useCarromGame();
  const { requestParlorInvite } = useParlorGame();
  const {
    sendMessage: socketSendMessage,
    endAudioCall,
    endVideoCall,
    on: socketOn,
    off: socketOff,
  } = useSocket();
  const [messages, setMessages] = React.useState<AgentMessage[]>(() => [
    welcome(),
  ]);
  // The placeholder welcome, replaced when the saved chat is restored.
  const welcomeIdRef = React.useRef(messages[0]?.id || '');
  const [input, setInput] = React.useState('');
  const [language, setLanguage] = React.useState<AgentSpeechLanguage>('auto');
  const defaultSpeechLanguage: Exclude<AgentSpeechLanguage, 'auto'> =
    settings.language === 'bn' ? 'bn-BD' : 'en-US';
  const speechLanguage: Exclude<AgentSpeechLanguage, 'auto'> =
    language === 'auto' ? defaultSpeechLanguage : language;
  // Auto listens for Bangla and English together (the server's Gemini pass
  // detects the language), so it is passed through instead of being pinned.
  const listenLanguage: AgentSpeechLanguage = language;
  const [loading, setLoading] = React.useState(false);
  const [autoMode, setAutoMode] = React.useState(true);
  const [pendingActions, setPendingActions] = React.useState<
    AgentActionIntent[]
  >([]);
  const knownConnectsRef = React.useRef<AgentPerson[]>([]);
  const [voiceConversation, setVoiceConversation] = React.useState(false);
  const [voiceTranscript, setVoiceTranscript] = React.useState('');
  const [speechEnabled, setSpeechEnabled] = React.useState(false);
  const [voiceLanguageMenuOpen, setVoiceLanguageMenuOpen] =
    React.useState(false);
  const [providerStatus, setProviderStatus] =
    React.useState<AIProviderStatus | null>(null);
  const [selectedProvider, setSelectedProvider] =
    React.useState<AIProvider>('gemini');
  // Asked which providers work (or could not): until then the one above is a guess.
  const [providersChecked, setProvidersChecked] = React.useState(false);
  const [providerMenuOpen, setProviderMenuOpen] = React.useState(false);
  const [autoActionRunning, setAutoActionRunning] = React.useState(false);
  const [runningActionLabel, setRunningActionLabel] = React.useState('');
  // True while the agent's voice is playing (drives the Stop button).
  const [agentTalking, setAgentTalking] = React.useState(isAgentSpeaking());
  React.useEffect(() => onAgentSpeakingChange(setAgentTalking), []);
  // True while the server re-checks the last utterance with Gemini.
  const [voiceRefining, setVoiceRefining] = React.useState(false);
  const [minimized, setMinimized] = React.useState(false);
  const insets = useRealSafeAreaInsets();
  const insetsRef = React.useRef(insets);
  insetsRef.current = insets;
  // The agent stays mounted while hidden: async work checks these refs so a
  // late reply, timer or action never talks, listens or acts after close.
  const visibleRef = React.useRef(visible);
  visibleRef.current = visible;
  const minimizedRef = React.useRef(minimized);
  minimizedRef.current = minimized;
  // Mirrors voiceConversation for async flows (a send that started in voice
  // mode must not reopen the mic after the user turned voice off).
  const voiceConversationRef = React.useRef(false);
  const setVoiceConversationMode = React.useCallback((on: boolean) => {
    voiceConversationRef.current = on;
    setVoiceConversation(on);
  }, []);
  /** Stops anything the agent is saying (and only the agent's speech). */
  const stopAgentSpeech = React.useCallback(
    () => stopAllAgentSpeech().catch(() => {}),
    [],
  );
  /**
   * Hides the full-screen agent before an action opens a screen or a call.
   * iOS cannot present the call screen (a Modal) while the agent's Modal is
   * still sliding away, so wait for that animation when it was showing.
   */
  const minimizeForAction = React.useCallback(async () => {
    const wasFullScreen = visibleRef.current && !minimizedRef.current;
    minimizedRef.current = true;
    setMinimized(true);
    if (wasFullScreen && Platform.OS === 'ios') {
      await new Promise<void>(resolve => setTimeout(resolve, 450));
    }
  }, []);
  // A game opens behind the agent, so the agent gets out of the way first.
  const openGame = async (game: GameId) => {
    await minimizeForAction();
    navigateWithQueue('Menu', {
      screen: GAMES[game].screen,
      params: { gameId: null },
    });
  };
  // The game's own menu creates the game and sends the invite.
  const inviteToGame =
    (game: GameId, request: (invite: { id: string; name?: string }) => void) =>
    async (userId: string, userName?: string) => {
      if (!userId)
        throw new Error(`I could not resolve the ${GAMES[game].name} player.`);
      await minimizeForAction();
      request({ id: userId, name: userName });
      navigateWithQueue('Menu', {
        screen: GAMES[game].screen,
        params: { gameId: null },
      });
    };
  const voiceStartKeyRef = React.useRef<string | null>(null);
  const voiceStartInFlightRef = React.useRef(false);
  const listeningPromptShownRef = React.useRef(false);
  const voiceInputBaseRef = React.useRef('');
  const voiceInactivityTimerRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const updateAutoActionRunning = React.useCallback((running: boolean) => {
    setAutoActionRunning(running);
  }, []);
  const autoReplyRulesRef = React.useRef<
    Array<{ userId: string; userName: string; replyText: string }>
  >([]);
  const miniPosition = React.useRef(
    new Animated.ValueXY({ x: 0, y: 0 }),
  ).current;
  const miniOffset = React.useRef({ x: 0, y: 0 });
  const miniSize = React.useRef({ width: 0, height: 0 });
  const miniPanResponder = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          miniPosition.setOffset(miniOffset.current);
          miniPosition.setValue({ x: 0, y: 0 });
        },
        onPanResponderMove: (_, gesture) => {
          miniPosition.setValue({ x: gesture.dx, y: gesture.dy });
        },
        onPanResponderRelease: (_, gesture) => {
          miniPosition.flattenOffset();
          // Keep the pill fully on screen after a drag.
          const { width: screenW, height: screenH } = Dimensions.get('window');
          const { width: pillW, height: pillH } = miniSize.current;
          const baseTop = screenH / 2 - pillH / 2;
          const clamp = (v: number, min: number, max: number) =>
            Math.min(Math.max(v, min), Math.max(min, max));
          // Stay below the status bar / notch and above the tab bar and
          // home indicator.
          const topLimit = Math.max(56, insetsRef.current.top + 8);
          const bottomLimit = Math.max(96, insetsRef.current.bottom + 72);
          const next = {
            x: clamp(
              miniOffset.current.x + gesture.dx,
              8 - 16,
              screenW - pillW - 8 - 16,
            ),
            y: clamp(
              miniOffset.current.y + gesture.dy,
              topLimit - baseTop,
              screenH - pillH - bottomLimit - baseTop,
            ),
          };
          miniOffset.current = next;
          Animated.spring(miniPosition, {
            toValue: next,
            useNativeDriver: false,
            friction: 7,
          }).start();
        },
      }),
    [miniPosition],
  );
  const sendRef = React.useRef<(textOverride?: string) => void>(() => {});
  const personal = useAssistant();
  const heardVoice = useHeardVoice();
  const [setupClosed, setSetupClosed] = React.useState(false);
  const speechControllerRef = React.useRef<ReturnType<
    typeof createAgentSpeechController
  > | null>(null);
  const requestRef = React.useRef<AbortController | null>(null);
  // "Which person?": the action waiting for an answer, the people to choose
  // from, and what was still to do after it.
  const ambiguityRef = React.useRef<{
    action: AgentActionIntent;
    choices: ProfileChoice[];
    rest: AgentActionIntent[];
  } | null>(null);
  // Language of the user's latest request; drives dialogs and speech.
  const lastReplyLanguageRef =
    React.useRef<Exclude<AgentSpeechLanguage, 'auto'>>('en-US');
  const generationRef = React.useRef(0);
  const agentMemoryRef = React.useRef<AgentMemory>({});
  const listRef = React.useRef<FlatList<AgentMessage>>(null);
  const ownProfileId = String(
    (profile as Record<string, unknown> | null)?._id || '',
  );
  const ownProfileIdRef = React.useRef(ownProfileId);
  // The Personal AI belongs to the account that is signed in. The agent is
  // always mounted (App.tsx), so this is the one place that says who it is.
  React.useEffect(() => {
    setSetupClosed(false);
    void setAssistantAccount(ownProfileId);
  }, [ownProfileId]);
  // Another device may have changed the name or the voice meanwhile.
  React.useEffect(() => {
    if (visible) void refreshAssistant({ again: false });
  }, [visible]);
  React.useEffect(() => {
    socketOn('assistant:voice-gone', voiceIsGone);
    return () => socketOff('assistant:voice-gone', voiceIsGone);
  }, [socketOff, socketOn]);
  // The saved chat has been restored (or there was none): only then is the
  // conversation saved back, so a failed load never wipes the saved one.
  const historyLoadedRef = React.useRef(false);
  const clearChat = React.useCallback(async () => {
    await clearAgentChat();
    historyLoadedRef.current = true;
    const fresh = welcome();
    welcomeIdRef.current = fresh.id;
    setMessages([fresh]);
    setPendingActions([]);
    ambiguityRef.current = null;
    agentMemoryRef.current = {};
  }, []);
  const resolvePerson = React.useMemo(
    () =>
      createPersonResolver({
        getKnown: () => knownConnectsRef.current,
        search: async name => {
          const response = await api.get('/search', {
            params: { input: name },
          });
          return toList(response.data, ['users', 'data']);
        },
        getActiveUser: () => agentMemoryRef.current.activeUser,
        getSelf: () => {
          const own = (profile || {}) as Record<string, unknown>;
          return own._id
            ? { id: String(own._id), name: getConnectDisplayName(own) }
            : null;
        },
      }),
    [profile],
  );

  // Connects ("call my mom", name matching) are loaded once per account so
  // shake-to-talk has them at once, and refreshed when the agent opens; no
  // longer on every update of the profile object while the agent is hidden.
  const connectsLoadedForRef = React.useRef('');
  React.useEffect(() => {
    const ownId = ownProfileId;
    if (!ownId) return undefined;
    if (!visible && connectsLoadedForRef.current === ownId) return undefined;
    connectsLoadedForRef.current = ownId;
    api
      .get('/connects/getConnects', { params: { profile: ownId } })
      .then(response => {
        // A late answer for another account is dropped.
        if (ownProfileIdRef.current !== ownId) return;
        knownConnectsRef.current = toList(response.data, [
          'connects',
          'friends',
          'data',
        ])
          .map(toAgentPerson)
          .filter(person => person.id && person.name);
      })
      .catch(error => {
        // Retried on the next open.
        if (connectsLoadedForRef.current === ownId)
          connectsLoadedForRef.current = '';
        if (__DEV__)
          console.warn('[AI] Failed to load connect context:', error);
      });
    return undefined;
  }, [ownProfileId, visible]);

  React.useEffect(() => {
    const ownId = ownProfileId;
    autoReplyRulesRef.current = [];
    if (!ownId) return undefined;
    let active = true;
    const key = `@connect/ai-auto-replies/${ownId}`;
    AsyncStorage.getItem(key)
      .then(value => {
        if (!value || !active) return;
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) autoReplyRulesRef.current = parsed;
        } catch (error) {
          if (__DEV__)
            console.warn('[AI] Invalid automatic reply rules:', error);
        }
      })
      .catch(error => {
        if (__DEV__)
          console.warn('[AI] Failed to load automatic reply rules:', error);
      });
    return () => {
      active = false;
    };
  }, [ownProfileId]);

  const callAdapter = React.useMemo(() => {
    /**
     * The real name and photo of the person being called, looked up by id.
     * The spoken name ("mom", "আম্মু") is only a last resort: the call screen
     * must show who is actually being called.
     */
    const getCalleeIdentity = async (
      userId: string,
      spokenName?: string,
      profilePic?: string,
    ): Promise<{ name?: string; profilePic?: string }> => {
      const known = knownConnectsRef.current.find(
        connect => connect.id === userId,
      );
      let name = known?.name;
      let picture = profilePic || known?.profilePic;
      if (!name || !picture) {
        try {
          const response = await userAPI.getProfile(userId);
          const data =
            response.data && typeof response.data === 'object'
              ? (response.data as Record<string, unknown>)
              : {};
          const nestedProfile =
            data.profile && typeof data.profile === 'object'
              ? (data.profile as Record<string, unknown>)
              : {};
          const record = Object.keys(nestedProfile).length
            ? nestedProfile
            : data;
          const fetchedName = getConnectDisplayName(record);
          if (!name && fetchedName && fetchedName !== 'Unknown')
            name = fetchedName;
          picture =
            picture ||
            String(
              data.profilePic ||
                data.profilePicture ||
                data.avatar ||
                nestedProfile.profilePic ||
                nestedProfile.profilePicture ||
                nestedProfile.avatar ||
                '',
            ).trim() ||
            undefined;
        } catch (error) {
          if (__DEV__)
            console.warn('[AI] Failed to load callee profile:', error);
        }
      }
      const spoken = String(spokenName || '').trim();
      return {
        name:
          name ||
          (spoken && !findRelation(spoken) ? spoken : undefined) ||
          spoken ||
          undefined,
        profilePic: picture,
      };
    };
    return {
      resolveUser: resolvePerson,
      isSameUser: (userId: string, userName: string) => {
        const active = agentMemoryRef.current.activeUser;
        return isSamePerson(userId, userName, [
          ...knownConnectsRef.current,
          ...(active?.id ? [{ id: active.id, name: active.name || '' }] : []),
        ]);
      },
      openChat: async (
        userId: string,
        userName?: string,
        profilePic?: string,
      ) => {
        // The chat screen needs the person, not only an id.
        let connect = knownConnectsRef.current.find(
          person => person.id === userId,
        )?.raw;
        if (!connect) {
          const data = (await userAPI.getProfile(userId).catch(() => null))
            ?.data;
          const record =
            data?.profile && typeof data.profile === 'object'
              ? data.profile
              : data;
          connect = record && typeof record === 'object' ? record : {};
        }
        await minimizeForAction();
        navigateWithQueue('Message', {
          screen: 'SingleMessage',
          params: {
            connect: {
              ...connect,
              _id: userId,
              fullName:
                connect?.fullName ||
                userName ||
                getConnectDisplayName(connect || {}),
              profilePic: connect?.profilePic || profilePic,
            },
          },
        });
      },
      startAudioCall: async (
        userId: string,
        channelName: string,
        userName?: string,
        profilePic?: string,
      ) => {
        // Never place a second call over one in progress.
        if (isCallBusy())
          throw new Error(
            'You are already in a call. End it before starting another one.',
          );
        const callee = await getCalleeIdentity(userId, userName, profilePic);
        await minimizeForAction();
        if (isCallBusy())
          throw new Error(
            'You are already in a call. End it before starting another one.',
          );
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        // A fresh channel for every call, whatever the agent passed.
        const effectiveChannel = ownId
          ? newCallChannelName(ownId, userId)
          : channelName;
        emitStartAudioCall({
          to: userId,
          channelName: effectiveChannel,
          calleeName: callee.name,
          calleeProfilePic: callee.profilePic,
        });
        // The AudioCall overlay places the call (emits "audio-call").
      },
      startVideoCall: async (
        userId: string,
        channelName: string,
        userName?: string,
        profilePic?: string,
      ) => {
        if (isCallBusy())
          throw new Error(
            'You are already in a call. End it before starting another one.',
          );
        const callee = await getCalleeIdentity(userId, userName, profilePic);
        await minimizeForAction();
        if (isCallBusy())
          throw new Error(
            'You are already in a call. End it before starting another one.',
          );
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        // A fresh channel for every call, whatever the agent passed.
        const effectiveChannel = ownId
          ? newCallChannelName(ownId, userId)
          : channelName;
        emitStartVideoCall({
          to: userId,
          channelName: effectiveChannel,
          calleeName: callee.name,
          calleeProfilePic: callee.profilePic,
        });
        // The VideoCall overlay places the call (emits "video-call").
      },
      followUser: async (userId: string) => {
        await profileAPI.follow(userId);
      },
      unfollowUser: async (userId: string) => {
        await profileAPI.unfollow(userId);
      },
      blockUser: async (userId: string) => {
        await connectAPI.blockUser(userId);
      },
      unblockUser: async (userId: string) => {
        await connectAPI.unblockUser(userId);
      },
      sendMessage: async (userId: string, message: string) => {
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        if (!ownId) throw new Error('You must be signed in to send messages.');
        const room = [ownId, userId].sort().join('_');
        socketSendMessage(room, ownId, userId, message);
      },
      endCall: (userId: string, channelName?: string) => {
        if (!userId)
          throw new Error('I could not resolve the call participant.');
        endAudioCall(userId, channelName, 'end');
        endVideoCall(userId, channelName, 'end');
      },
      changeSetting: async (setting: string, value: unknown) => {
        const current = settingsRef.current as Record<string, unknown>;
        const definitionKey = findAgentSetting(setting)?.key || setting;
        const resolved = resolveAgentSetting(
          setting,
          value,
          current[definitionKey],
        );
        const saved = await updateSettingsRef.current(resolved.updates);
        if (!saved)
          throw new Error(
            `I couldn't save ${resolved.label.toLowerCase()}. Please try again.`,
          );
        if (resolved.key === 'themeMode') {
          setThemeRef.current(resolved.value as ExtendedThemeType);
        }
        return `${resolved.label} set to ${resolved.display}.`;
      },
      setRelationship: async (
        userId: string,
        relationTypes: unknown,
        mode: 'set' | 'add' | 'remove',
      ) => {
        const requested = normalizeRelationshipTypes(relationTypes);
        if (!requested.length && mode !== 'set')
          throw new Error(
            'Tell me which relationship to use, for example Friend or Parent.',
          );
        let current: string[] = [];
        if (mode !== 'set') {
          const response = await connectAPI.getRelationships(userId);
          current = Array.isArray(response.data?.relationTypes)
            ? response.data.relationTypes.map(String)
            : [];
        }
        const next = applyRelationshipChange(current, requested, mode);
        await connectAPI.updateRelationships(userId, next);
        // Keep "call my mom" style lookups in sync with the new tags.
        knownConnectsRef.current = knownConnectsRef.current.map(connect =>
          connect.id === userId
            ? { ...connect, relationshipTypes: next }
            : connect,
        );
        return next;
      },
      createTask: async (text: string) => {
        const response = await api.post('/tasks', { text });
        if (!response.data?.success)
          throw new Error('I could not create that task.');
      },
      resolveTask: async (query: string) => {
        const response = await api.get('/tasks');
        const tasks = Array.isArray(response.data?.tasks)
          ? response.data.tasks
          : [];
        const task = matchAgentTask<Record<string, unknown>>(tasks, query);
        return task?._id ? { id: String(task._id) } : null;
      },
      updateTask: async (
        taskId: string,
        values: { text?: string; completed?: boolean },
      ) => {
        const response = await api.put(
          `/tasks/${encodeURIComponent(taskId)}`,
          values,
        );
        if (!response.data?.success)
          throw new Error('I could not update that task.');
      },
      createAutoReplyRule: async (
        triggerUserName: string,
        replyText: string,
        userId?: string,
      ) => {
        // Messages go out on their own from now on: only to a settled person.
        if (!userId) throw new Error(`I couldn't find "${triggerUserName}".`);
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        if (!ownId)
          throw new Error('You must be signed in to save an automatic reply.');
        const rules = autoReplyRulesRef.current.filter(
          rule => rule.userId !== userId,
        );
        rules.push({
          userId,
          userName: triggerUserName,
          replyText,
        });
        autoReplyRulesRef.current = rules;
        await AsyncStorage.setItem(
          `@connect/ai-auto-replies/${ownId}`,
          JSON.stringify(rules),
        );
      },
      deleteTask: async (taskId: string) => {
        await api.delete(`/tasks/${encodeURIComponent(taskId)}`);
      },
      createNote: async (content: string, title?: string) => {
        await api.post('/notes', {
          title: (title || content).slice(0, 80),
          content,
        });
      },
      createEvent: async (event: {
        title: string;
        date: string;
        time?: string;
      }) => {
        await api.post('/calendar', event);
      },
      createHabit: async (name: string) => {
        await api.post('/habits', { name, color: '#22C55E' });
      },
      createPost: async (caption: string, publish: boolean) => {
        const openDraft = async () => {
          await minimizeForAction();
          navigateWithQueue('Home', {
            screen: 'HomeMain',
            params: { composerCaption: caption },
          });
        };
        if (!publish || !caption) {
          await openDraft();
          return false;
        }
        try {
          const form = new FormData();
          form.append('caption', caption);
          form.append('photos', '');
          form.append('gallery', JSON.stringify([]));
          form.append('type', 'post');
          form.append('feelings', '');
          form.append('location', '');
          form.append('audience', '3');
          await api.post('/post/create', form);
          return true;
        } catch (error) {
          if (__DEV__)
            console.warn('[AI] Direct post failed, opening draft:', error);
          await openDraft();
          return false;
        }
      },
      sendConnectRequest: async (userId: string) => {
        await connectAPI.sendConnectRequest(userId, []);
      },
      removeConnect: async (userId: string) => {
        await connectAPI.disconnect(userId);
      },
      respondConnectRequest: async (accept: boolean, userName?: string) => {
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        const response = await connectAPI.getConnectRequest(ownId);
        const requests = toList(response.data, ['requests', 'data']);
        if (!requests.length)
          throw new Error('You have no pending connect requests.');
        const asked = stripHonorifics(userName);
        const named = asked
          ? requests.filter(request =>
              isExactName(asked, getConnectDisplayName(request)),
            )
          : requests;
        if (!named.length)
          throw new Error(
            `No pending connect request from "${userName}". Waiting: ${requests
              .slice(0, 5)
              .map(getConnectDisplayName)
              .join(', ')}.`,
          );
        if (asked && named.length > 1)
          throw new Error(
            `Several requests match "${userName}": ${named
              .slice(0, 5)
              .map(getConnectDisplayName)
              .join(', ')}. Tell me the full name.`,
          );
        const target = named[0];
        const requesterId = String(
          target._id || (target.user as Record<string, unknown>)?._id || '',
        );
        if (accept) await connectAPI.acceptConnectRequest(requesterId, []);
        else await connectAPI.deleteConnectRequest(requesterId);
        return getConnectDisplayName(target);
      },
      queryAppData: (dataType: string, query?: string) =>
        summarizeAppData(dataType, query, profile, knownConnectsRef.current),
      runHealthAction: async (
        name: string,
        parameters: Record<string, unknown>,
      ) => {
        if (!isHealthAction(name)) throw new Error('Unknown fitness action.');
        const plan = planHealthAction(name, parameters);
        const open = async (
          route: string,
          params?: Record<string, unknown>,
        ) => {
          await minimizeForAction();
          await navigateWithQueue(route, params);
        };
        if (plan.kind === 'navigate') {
          await open(plan.route, plan.params);
          return plan.message;
        }
        try {
          const response =
            plan.method === 'get'
              ? await api.get(plan.url, { params: plan.params })
              : plan.method === 'put'
              ? await api.put(plan.url, plan.body)
              : await api.post(plan.url, plan.body);
          const data = response.data;
          const next = plan.thenOpen?.(data);
          if (next) await open(next[0], next[1]);
          return plan.format(data);
        } catch (error: any) {
          const status = error?.response?.status;
          const body = error?.response?.data || {};
          const recovery = plan.url.startsWith('/recovery');
          if (recovery && (body.code === 'NOT_SET_UP' || status === 404)) {
            await open('Menu', { screen: 'RecoveryOnboarding' });
            throw new Error(
              "Recovery isn't set up yet, so I opened the setup. It takes about a minute.",
            );
          }
          if (!recovery && /profile first/i.test(String(body.message || ''))) {
            await open('Menu', { screen: 'FitnessOnboarding' });
            throw new Error(
              "Your fitness profile isn't set up yet, so I opened the setup.",
            );
          }
          if (recovery && body.code === 'AI_DISABLED') {
            throw new Error(String(body.message));
          }
          throw new Error(
            String(
              body.message ||
                error?.message ||
                'That did not work. Please try again.',
            ),
          );
        }
      },
    };
  }, [
    minimizeForAction,
    profile,
    requestLudoInvite,
    resolvePerson,
    socketSendMessage,
    endAudioCall,
    endVideoCall,
  ]);

  // Automatic replies work while the agent is closed. Each message is
  // answered once (it arrives as both "newMessage" and "newMessageToUser").
  const autoReplyGateRef = React.useRef(createAutoReplyGate());
  React.useEffect(() => {
    const ownId = ownProfileId;
    if (!ownId) return undefined;
    const handleIncomingMessage = (payload: unknown) => {
      if (!autoReplyRulesRef.current.length) return;
      const data =
        payload && typeof payload === 'object'
          ? (payload as Record<string, unknown>)
          : {};
      if (data.isRealTime === false) return;
      const message =
        data.updatedMessage && typeof data.updatedMessage === 'object'
          ? (data.updatedMessage as Record<string, unknown>)
          : data;
      const senderId = String(message.senderId || message.sender || '');
      const text = String(message.message || '').trim();
      if (!senderId || senderId === ownId || !text) return;
      // Call logs, game invitations and system entries are not messages to answer.
      const kind = String(
        message.messageType || message.type || '',
      ).toLowerCase();
      if (kind.includes('call') || kind === 'game' || kind === 'system') return;
      const rule = autoReplyRulesRef.current.find(
        item => item.userId === senderId,
      );
      if (!rule) return;
      const messageKey = String(
        message._id ||
          message.id ||
          `${senderId}:${text}:${String(
            message.createdAt || message.timestamp || '',
          )}`,
      );
      if (!autoReplyGateRef.current(messageKey, senderId)) return;
      const room = [ownId, senderId].sort().join('_');
      socketSendMessage(room, ownId, senderId, rule.replyText);
    };
    socketOn('newMessageToUser', handleIncomingMessage);
    socketOn('newMessage', handleIncomingMessage);
    return () => {
      // Always with the handler: off(event) alone removes every listener.
      socketOff('newMessageToUser', handleIncomingMessage);
      socketOff('newMessage', handleIncomingMessage);
    };
  }, [ownProfileId, socketOff, socketOn, socketSendMessage]);
  const voiceAutoSendTimerRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const speakLineRef = React.useRef<(text: string) => Promise<void>>(
    async () => {},
  );
  const clearVoiceAutoSend = React.useCallback(() => {
    if (voiceAutoSendTimerRef.current) {
      clearTimeout(voiceAutoSendTimerRef.current);
      voiceAutoSendTimerRef.current = null;
    }
  }, []);

  const transcribe = useComposerLiveTranscribe({
    onFinal: (text, meta) => {
      // Never treat the agent's own voice as a new command.
      if (isLikelyAgentEcho(text)) return;
      resetVoiceInactivityTimer();
      const next = mergeTranscriptText(voiceInputBaseRef.current, text);
      voiceInputBaseRef.current = next;
      setInput(next);
      setVoiceTranscript(next);
      if (!voiceConversationRef.current || !visibleRef.current) return;
      clearVoiceAutoSend();
      // The speech server ends a sentence only when it sounds finished, so act
      // on its final quickly; rough finals wait for a possible continuation.
      voiceAutoSendTimerRef.current = setTimeout(
        () => {
          voiceAutoSendTimerRef.current = null;
          sendRef.current(voiceInputBaseRef.current || next);
        },
        meta?.refined ? 150 : 1200,
      );
    },
    onRefining: active => setVoiceRefining(active),
    onInterim: text => {
      if (isLikelyAgentEcho(text)) return;
      const next = mergeTranscriptText(voiceInputBaseRef.current, text);
      setInput(next);
      setVoiceTranscript(next);
    },
  });
  const { listening, stop: stopTranscription } = transcribe;
  const listeningRef = React.useRef(listening);
  listeningRef.current = listening;

  // True from the moment the agent asks for the microphone until it lets it
  // go. The transcriber's stop() also resets the shared audio session, so it
  // is only called for a microphone the agent really holds: an idle or
  // hidden agent never touches a voice-note recording, a call or playback.
  const micClaimedRef = React.useRef(false);
  // The start of listening that is under way, and the language being
  // listened in. Only one start runs at a time: two at once (the pill tapped
  // just as the agent finished its reply and went back to listening) fought
  // over the microphone and left it dead under "Listening…".
  const listenStartRef = React.useRef<{
    language: AgentSpeechLanguage;
    run: Promise<boolean>;
  } | null>(null);
  const liveListenLanguageRef = React.useRef<AgentSpeechLanguage | null>(null);
  const stopMic = React.useCallback(
    async (options?: { discard?: boolean }) => {
      if (!micClaimedRef.current && !listeningRef.current) return;
      micClaimedRef.current = false;
      liveListenLanguageRef.current = null;
      await stopTranscription(options).catch(() => {});
    },
    [stopTranscription],
  );
  const stopMicRef = React.useRef(stopMic);
  stopMicRef.current = stopMic;
  // The transcriber ended on its own (speech server error, socket closed, a
  // call started): finish releasing the microphone and audio session now.
  const wasListeningRef = React.useRef(listening);
  React.useEffect(() => {
    const was = wasListeningRef.current;
    wasListeningRef.current = listening;
    // Not while a start is under way: a restart ends the old turn first, and
    // releasing the microphone here would cancel the new one.
    if (
      was &&
      !listening &&
      micClaimedRef.current &&
      !listenStartRef.current
    ) {
      void stopMicRef.current({ discard: true });
    }
  }, [listening]);

  const clearVoiceInactivityTimer = React.useCallback(() => {
    if (voiceInactivityTimerRef.current) {
      clearTimeout(voiceInactivityTimerRef.current);
      voiceInactivityTimerRef.current = null;
    }
  }, []);

  const resetVoiceInactivityTimer = React.useCallback(() => {
    clearVoiceInactivityTimer();
    if (!listening) return;
    voiceInactivityTimerRef.current = setTimeout(() => {
      voiceInactivityTimerRef.current = null;
      setVoiceConversationMode(false);
      setVoiceLanguageMenuOpen(false);
      void stopMicRef
        .current({ discard: true })
        .then(() =>
          speakLineRef.current(
            lastReplyLanguageRef.current === 'bn-BD'
              ? 'আমি একটু বিরতি নিচ্ছি। দরকার হলে মাইক চাপুন।'
              : "I'll pause for now. Tap the mic when you need me.",
          ),
        );
    }, VOICE_INACTIVITY_TIMEOUT_MS);
  }, [clearVoiceInactivityTimer, listening, setVoiceConversationMode]);

  React.useEffect(() => {
    if (listening) {
      resetVoiceInactivityTimer();
    } else {
      clearVoiceInactivityTimer();
    }
    return clearVoiceInactivityTimer;
  }, [clearVoiceInactivityTimer, listening, resetVoiceInactivityTimer]);

  React.useEffect(() => {
    return () => clearVoiceAutoSend();
  }, [clearVoiceAutoSend]);

  React.useEffect(() => {
    if (!visible) return;
    let active = true;
    Promise.all([
      fetchAIProviderStatus(),
      AsyncStorage.getItem(AI_PROVIDER_STORAGE_KEY),
    ])
      .then(([status, saved]) => {
        if (!active) return;
        setProviderStatus(status);
        const savedProvider = saved as AIProvider | null;
        const usable = (provider?: AIProvider | null) =>
          Boolean(provider) &&
          status.enabled[provider!] !== false &&
          Boolean(status.configured[provider!]);
        // The user's own choice, then the one set in Connect Admin.
        const next =
          [savedProvider, status.defaultProvider].find(usable) ||
          (Object.keys(providerLabels) as AIProvider[]).find(usable) ||
          status.defaultProvider ||
          'gemini';
        setSelectedProvider(next);
      })
      .catch(error => console.warn('Failed to load AI providers', error))
      .finally(() => {
        if (active) setProvidersChecked(true);
      });
    // The saved chat is restored once (re-reading it on every open replaced
    // the conversation in memory, including anything said since opening).
    if (!historyLoadedRef.current) {
      const profileAtLoad = ownProfileIdRef.current;
      fetchLatestAgentChat()
        .then(data => {
          if (
            historyLoadedRef.current ||
            profileAtLoad !== ownProfileIdRef.current
          )
            return;
          historyLoadedRef.current = true;
          const history = sanitizeAgentHistory(data?.messages);
          // A new list either way, so anything said meanwhile gets saved.
          setMessages(previous =>
            history.length
              ? mergeRestoredAgentHistory(
                  history,
                  previous,
                  welcomeIdRef.current,
                )
              : previous.length > 1
              ? [...previous]
              : previous,
          );
        })
        .catch(error => console.warn('Failed to load AI chat', error));
    }
    return () => {
      active = false;
    };
  }, [visible]);

  React.useEffect(() => {
    if (!visible) setMinimized(false);
    if (!visible) listeningPromptShownRef.current = false;
  }, [visible]);

  // Another account signed in: never show (or save under it) the previous
  // account's conversation, people or automatic-reply context.
  React.useEffect(() => {
    if (ownProfileIdRef.current === ownProfileId) return;
    ownProfileIdRef.current = ownProfileId;
    historyLoadedRef.current = false;
    const fresh = welcome();
    welcomeIdRef.current = fresh.id;
    setMessages([fresh]);
    setPendingActions([]);
    knownConnectsRef.current = [];
    agentMemoryRef.current = {};
    ambiguityRef.current = null;
  }, [ownProfileId]);

  React.useEffect(() => {
    if (visible) setMinimized(false);
  }, [restoreRequest, visible]);

  const chooseProvider = React.useCallback((provider: AIProvider) => {
    setSelectedProvider(provider);
    setProviderMenuOpen(false);
    AsyncStorage.setItem(AI_PROVIDER_STORAGE_KEY, provider).catch(error =>
      console.warn('Failed to save AI provider', error),
    );
  }, []);

  React.useEffect(() => {
    if (messages.length <= 1) return;
    // Saving before the saved chat was restored would overwrite it on the
    // server with only what was said since opening.
    if (!historyLoadedRef.current) return;
    const timer = setTimeout(
      () =>
        saveAgentChat(messages).catch(error =>
          console.warn('Failed to save AI chat', error),
        ),
      1200,
    );
    return () => clearTimeout(timer);
  }, [messages]);

  React.useEffect(() => {
    if (!visible || minimized) return;
    listRef.current?.scrollToEnd({ animated: true });
  }, [messages, loading, minimized, visible]);

  /**
   * Ends everything in flight: the request, planned actions, speech, the
   * microphone, hands-free mode and timers. Used on close, when the app
   * hides the agent, and on unmount.
   */
  const shutdownAgent = () => {
    generationRef.current += 1;
    clearVoiceAutoSend();
    clearVoiceInactivityTimer();
    requestRef.current?.abort();
    requestRef.current = null;
    void stopMic({ discard: true });
    void stopAgentSpeech();
    setVoiceConversationMode(false);
    setVoiceTranscript('');
    setVoiceRefining(false);
    setVoiceLanguageMenuOpen(false);
    setProviderMenuOpen(false);
    setLoading(false);
    setRunningActionLabel('');
    updateAutoActionRunning(false);
    setMessages(previous =>
      previous.some(item => item.streaming)
        ? previous
            .filter(
              item => !(item.streaming && !item.content && !item.actionResults),
            )
            .map(item =>
              item.streaming ? { ...item, streaming: false } : item,
            )
        : previous,
    );
  };
  const shutdownAgentRef = React.useRef(shutdownAgent);
  shutdownAgentRef.current = shutdownAgent;

  // Hidden by the app (not through close): stop just the same. Only on the
  // visible -> hidden change, never on mount, so a hidden agent stays idle.
  const wasVisibleRef = React.useRef(visible);
  React.useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (wasVisible && !visible) shutdownAgentRef.current();
  }, [visible]);

  React.useEffect(
    () => () => {
      generationRef.current += 1;
      requestRef.current?.abort();
      if (voiceAutoSendTimerRef.current)
        clearTimeout(voiceAutoSendTimerRef.current);
      if (voiceInactivityTimerRef.current)
        clearTimeout(voiceInactivityTimerRef.current);
      void stopAllAgentSpeech().catch(() => {});
      void stopMicRef.current({ discard: true });
    },
    [],
  );

  // A call or the walkie-talkie started: stop talking and
  // listening and end the spoken conversation, so it has the microphone and
  // speaker to itself and its voices are not taken as commands.
  React.useEffect(() => {
    const giveWay = (active: boolean) => {
      if (!active) return;
      clearVoiceAutoSend();
      setVoiceConversationMode(false);
      setVoiceLanguageMenuOpen(false);
      void stopAgentSpeech();
      void stopMicRef.current({ discard: true });
    };
    const subscription = DeviceEventEmitter.addListener(
      'communication-session-active',
      giveWay,
    );
    const stopWatchingWalkie = onWalkieActiveChange(giveWay);
    return () => {
      subscription.remove();
      stopWatchingWalkie();
    };
  }, [clearVoiceAutoSend, setVoiceConversationMode, stopAgentSpeech]);

  // The app went to the background: release the microphone and stop
  // talking (iOS cuts the recording anyway; Android would keep the mic open
  // and the speech socket running behind other apps).
  React.useEffect(() => {
    if (!visible) return undefined;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      clearVoiceAutoSend();
      setVoiceConversationMode(false);
      setVoiceLanguageMenuOpen(false);
      void stopAgentSpeech();
      void stopMicRef.current({ discard: true });
    });
    return () => subscription.remove();
  }, [clearVoiceAutoSend, setVoiceConversationMode, stopAgentSpeech, visible]);

  const close = () => {
    visibleRef.current = false;
    shutdownAgent();
    onClose();
  };

  /** Cuts off whatever the agent is doing: thinking, speaking or acting. */
  const interruptAgent = () => {
    generationRef.current += 1;
    clearVoiceAutoSend();
    requestRef.current?.abort();
    void stopAgentSpeech();
    setLoading(false);
    setRunningActionLabel('');
    updateAutoActionRunning(false);
    setMessages(previous =>
      previous
        .filter(
          item => !(item.streaming && !item.content && !item.actionResults),
        )
        .map(item => (item.streaming ? { ...item, streaming: false } : item)),
    );
  };

  /**
   * The Stop button. In a hands-free conversation the agent then listens
   * straight away, like a person who stops talking when interrupted.
   */
  const stopGenerating = () => {
    interruptAgent();
    if (
      voiceConversationRef.current &&
      !transcribe.listening &&
      !isVoiceBusy()
    ) {
      void startListening(
        listenLanguage,
        { skipStop: true },
        { immediate: true },
      ).then(started => {
        if (!started) setVoiceConversationMode(false);
      });
    }
  };

  /** Speaks one line (voice output on), pausing the mic while talking. */
  const speakLine = async (text: string) => {
    // Never after close, over a call, or in the background.
    if (!speechEnabled || !text.trim() || !visibleRef.current || isVoiceBusy())
      return;
    await stopMic({ discard: true });
    await restoreChatPlaybackAudioMode();
    await stopAgentSpeech();
    if (!visibleRef.current) return;
    const speaker = createAgentSpeechController(
      detectAgentSpeechLanguage(text),
      { onSpeechStart: () => stopMic({ discard: true }) },
    );
    speechControllerRef.current = speaker;
    speaker.update(text);
    await speaker.finish();
  };
  speakLineRef.current = speakLine;

  const confirmAgentAction = (
    definition: AgentActionDefinition,
    action: AgentActionIntent,
  ) =>
    new Promise<boolean>(resolve => {
      const parameters = action.parameters || {};
      const detail = [
        parameters.userName || action.targetName,
        parameters.message ||
          parameters.caption ||
          parameters.content ||
          parameters.text ||
          action.messageText,
      ]
        .map(value => String(value || '').trim())
        .filter(Boolean)
        .join(' · ');
      const bangla = lastReplyLanguageRef.current === 'bn-BD';
      // Read the question aloud for users who cannot read the dialog.
      void speakLine(
        bangla
          ? `${
              detail ? `${detail} — ` : ''
            }এই কাজটি করব? করতে চাইলে হ্যাঁ চাপুন।`
          : `${definition.label}${
              detail ? ` for ${detail}` : ''
            }. Should I do it? Tap Yes to confirm.`,
      );
      Alert.alert(
        definition.label,
        bangla
          ? `এই কাজটি করব?${detail ? `\n\n${detail.slice(0, 220)}` : ''}`
          : `Allow the agent to run this?${
              detail ? `\n\n${detail.slice(0, 220)}` : ''
            }`,
        [
          {
            text: bangla ? 'না' : 'Cancel',
            style: 'cancel',
            onPress: () => resolve(false),
          },
          {
            text: bangla ? 'হ্যাঁ, করুন' : 'Yes',
            style: definition.destructive ? 'destructive' : 'default',
            onPress: () => resolve(true),
          },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });

  /** A yes or no about one memory, also read aloud. */
  const askAboutMemory = (question: string, bangla: boolean) =>
    new Promise<boolean>(resolve => {
      void speakLine(question);
      Alert.alert(assistantTexts(bangla).memory, question.slice(0, 400), [
        { text: bangla ? 'না' : 'No', style: 'cancel', onPress: () => resolve(false) },
        { text: bangla ? 'হ্যাঁ' : 'Yes', onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });

  /**
   * The Personal AI's memory for one request: saved only when the person asked
   * for it, deleted only after a yes.
   */
  const memoryActions = (text: string, lastAgentText: string, bangla: boolean) => {
    const lines = memoryLines(bangla);
    const attempt = async (work: () => Promise<string>, failed = lines.failed) => {
      if (!getAssistant().allowed) throw new Error(lines.failed);
      try {
        return await work();
      } catch (error: any) {
        throw new Error(
          error?.response?.data?.code ? problemText(error, bangla) : failed,
        );
      }
    };
    return {
      remember: (memory: { text: string; topic: string; replaces: string }) =>
        attempt(async () => {
          const asked = askedToRemember({ text, lastAgentText, replaces: memory.replaces });
          if (!asked && !(await askAboutMemory(lines.offer(memory.text), bangla)))
            return lines.notSaved;
          const saved = await rememberThis(memory);
          return lines.saved(saved.memory.text, saved.replaced);
        }),
      remindMe: ({ text: what, date, time }: { text: string; date: string; time: string }) =>
        attempt(async () => {
          const due = reminderTime(date, time);
          if (!what || !due) return what ? lines.remindWhen : lines.remindWhat;
          await api.post('/tasks', { text: what.slice(0, 500), taskTime: due });
          return lines.remind(what, due);
        }, assistantTexts(bangla).tryAgain),
      recall: (query: string) =>
        attempt(async () => {
          const { memories, total } = await findMemories(query);
          return memories.length ? lines.found(memories, total) : lines.nothing;
        }),
      forgetMemory: ({ id: memoryId, query }: { id: string; query: string }) =>
        attempt(async () => {
          const named = memoryId
            ? (await listMemories()).memories.find(memory => memory.id === memoryId)
            : undefined;
          const found = named
            ? [named]
            : query
            ? (await findMemories(query)).memories.slice(0, 3)
            : [];
          if (!found.length) return lines.nothing;
          if (found.length > 1) return lines.which(found);
          if (!(await askAboutMemory(lines.askForget(found[0].text), bangla)))
            return lines.kept;
          return lines.forgotten((await forgetMemory(found[0].id)).text);
        }),
    };
  };

  /** Keeps what "him", "that task" and similar can mean next time. */
  const rememberPerson = (
    person: { id: string; name?: string },
    action?: AgentActionIntent,
  ) => {
    agentMemoryRef.current = {
      ...agentMemoryRef.current,
      activeUser: { id: person.id, name: person.name },
      ...(action?.action === 'OPEN_CHAT' || action?.action === 'SEND_MESSAGE'
        ? { activeConversation: { userId: person.id, name: person.name } }
        : {}),
    };
  };
  const rememberActions = (
    actions: AgentActionIntent[],
    results: AgentActionResult[],
  ) => {
    actions.forEach((action, index) => {
      if (!results[index]?.ok) return;
      const parameters = action.parameters || {};
      const text = String(
        parameters.text ||
          parameters.title ||
          parameters.content ||
          action.messageText ||
          '',
      ).slice(0, 100);
      if (action.action === 'CREATE_TASK')
        agentMemoryRef.current.lastTask = text;
      if (action.action === 'CREATE_NOTE')
        agentMemoryRef.current.lastNote = text;
      if (action.action === 'DOWNLOAD_YOUTUBE' && parameters.url)
        agentMemoryRef.current.lastYoutubeUrl = String(parameters.url);
    });
  };

  /** Asks which person an action is for; the rest of the plan waits. */
  const describeAmbiguity = (
    choices: ProfileChoice[],
    action: AgentActionIntent,
    bangla: boolean,
  ) => {
    if (choices.length === 1) {
      const spoken = String(
        action.parameters?.userName || action.targetName || '',
      );
      return bangla
        ? `“${spoken}” নামে কাউকে পাইনি। আপনি কি ${choices[0].name}-এর কথা বলছেন?`
        : `I couldn't find "${spoken}". Did you mean ${choices[0].name}?`;
    }
    const numbered = choices
      .map((choice, index) => `${index + 1}. ${choice.name}`)
      .join(', ');
    return bangla
      ? `একাধিক মানুষ পেয়েছি: ${numbered}। কাকে বোঝাচ্ছেন? নাম বা নম্বর বলুন।`
      : `I found a few people: ${numbered}. Who did you mean? Say the name or number.`;
  };

  // One adapter for every execution path (auto-run, Run buttons, profile
  // choices) so an action behaves the same no matter how it was triggered.
  const buildAdapter = (
    shouldSpeak: boolean,
    replyLanguage: Exclude<AgentSpeechLanguage, 'auto'>,
  ) =>
    createMobileAgentActionAdapter({
      ...callAdapter,
      navigate: async (route, params) => {
        await minimizeForAction();
        const ownId = String(
          (profile as Record<string, unknown> | null)?._id || '',
        );
        const connectId = String(params?.connectId || '');
        if (route === 'ConnectProfile' && ownId && connectId === ownId) {
          return navigateWithQueue('Menu', { screen: 'MyProfile' });
        }
        return navigateWithQueue(route, params);
      },
      playVideo: async videoId => {
        await minimizeForAction();
        return navigateWithQueue('Videos', {
          screen: 'SingleWatch',
          params: { watchId: videoId },
        });
      },
      searchVideo: async (query: string) => {
        const response = await api.get('/search', {
          params: { input: query },
        });
        const data = response.data as {
          videos?: Array<Record<string, unknown>>;
        };
        const video = Array.isArray(data?.videos) ? data.videos[0] : null;
        const videoId = String(video?._id || video?.id || '');
        if (!videoId) throw new Error('I could not find a matching video.');
        await minimizeForAction();
        await navigateWithQueue('Videos', {
          screen: 'SingleWatch',
          params: { watchId: videoId },
        });
      },
      searchYoutube: async (query: string) => {
        await minimizeForAction();
        await navigateWithQueue('Menu', {
          screen: 'MediaPlayer',
          params: { searchQuery: query },
        });
      },
      downloadYoutube: async (options: {
        query?: string;
        url?: string;
        videoId?: string;
        title?: string;
        thumbnail?: string;
        quality?: number;
        audioOnly?: boolean;
      }) => {
        const { url, title, thumbnail } = await startAgentYoutubeDownload(
          options,
        );
        await minimizeForAction();
        await navigateWithQueue('Menu', {
          screen: 'MediaPlayer',
          params: {
            playUrl: url,
            playTitle: title,
            playPoster: thumbnail,
            autoplay: true,
          },
        });
      },
      startLudo: () => openGame('ludo'),
      inviteLudoPlayer: inviteToGame('ludo', requestLudoInvite),
      endCall: callAdapter.endCall,
      changeSetting: callAdapter.changeSetting,
      setRelationship: callAdapter.setRelationship,
      startChess: () => openGame('chess'),
      inviteChessPlayer: inviteToGame('chess', requestChessInvite),
      startCarrom: () => openGame('carrom'),
      inviteCarromPlayer: inviteToGame('carrom', requestCarromInvite),
      startPolice: () => openGame('police'),
      invitePolicePlayer: inviteToGame('police', invite => requestParlorInvite('police', invite)),
      startCallBreak: () => openGame('callbreak'),
      inviteCallBreakPlayer: inviteToGame('callbreak', invite => requestParlorInvite('callbreak', invite)),
      startPool: () => openGame('pool'),
      invitePoolPlayer: inviteToGame('pool', invite => requestParlorInvite('pool', invite)),
      startVoiceInput: async () => {
        if (isVoiceBusy())
          throw new Error(
            'Voice input is unavailable during a call or walkie-talkie.',
          );
        await startListening(listenLanguage);
      },
      stopVoiceInput: async () => {
        setVoiceConversationMode(false);
        await stopMic();
      },
      speakText: async value => {
        if (!shouldSpeak || !visibleRef.current || isVoiceBusy()) return;
        await stopMic({ discard: true });
        await restoreChatPlaybackAudioMode();
        const reader = createAgentSpeechController(replyLanguage, {
          onSpeechStart: () => stopMic({ discard: true }),
        });
        // Tracked before it talks so Stop/close can cut it off.
        speechControllerRef.current = reader;
        reader.update(value, replyLanguage);
        await reader.finish();
      },
      stopSpeaking: () => stopAgentSpeech(),
      logout,
      clearAgentChat: clearChat,
    });

  /** A plan for an unmistakable command, run at once without the AI. */
  const planFastCommand = (
    text: string,
    bangla: boolean,
  ): { message: string; actions: AgentActionIntent[] } | null => {
    const command = parseFastCommand(text);
    if (!command) return null;
    let action = {
      action: command.action,
      parameters: command.parameters,
    } as AgentActionIntent;
    if (command.person) {
      const person = findExactPerson(command.person, knownConnectsRef.current);
      if (!person) return null;
      action = {
        ...action,
        userConfirmed: true,
        targetName: person.name,
        parameters: {
          userId: person.id,
          userName: person.name,
          profilePic: person.profilePic,
        },
      };
    } else if (command.parameters.route === 'notifications') {
      // The app shows notifications in a panel on Home, not on a page.
      action = {
        action: 'QUERY_APP_DATA',
        parameters: { dataType: 'notifications' },
      };
    }
    return {
      message: bangla
        ? 'ঠিক আছে, কাজটি করছি।'
        : action.action === 'QUERY_APP_DATA'
        ? 'Checking your notifications.'
        : `${getActionSpeechText(action)}.`,
      actions: [action],
    };
  };

  const send = async (textOverride?: string) => {
    clearVoiceAutoSend();
    const typed = (textOverride ?? input).trim();
    if (!typed || loading || !visibleRef.current) return;
    // "Maya, open my notes": the name is no part of the request.
    const calledName = getAssistant().allowed ? getAssistant().assistant.name : '';
    const text = calledName ? withoutAssistantName(typed, calledName) : typed;
    // In Auto, answer (and speak) in the language the user just used.
    const replyLanguage: Exclude<AgentSpeechLanguage, 'auto'> =
      language === 'auto' ? detectAgentSpeechLanguage(text) : speechLanguage;
    lastReplyLanguageRef.current = replyLanguage;
    void stopMic({ discard: true });
    setVoiceRefining(false);
    const echoUser = () => {
      voiceInputBaseRef.current = '';
      setInput('');
      setVoiceTranscript('');
      setMessages(previous => [
        ...previous,
        {
          id: id(),
          type: 'user',
          content: typed,
          timestamp: new Date().toISOString(),
        },
      ]);
    };

    if (calledName && isOnlyAssistantName(text, calledName)) {
      echoUser();
      const answer = assistantTexts(
        replyLanguage === 'bn-BD' || settings.language === 'bn',
      ).yes(getAssistant().assistant.callMe);
      setMessages(previous => [
        ...previous,
        { id: id(), type: 'agent', content: answer, timestamp: new Date().toISOString() },
      ]);
      await speakLine(answer);
      if (voiceConversationRef.current && visibleRef.current && !isVoiceBusy() && !listeningRef.current) {
        const started = await startListening(listenLanguage);
        if (!started) setVoiceConversationMode(false);
      }
      return;
    }

    // "Stop / bye / থামো" ends a hands-free conversation politely.
    if (voiceConversationRef.current && STOP_CONVERSATION.test(text)) {
      echoUser();
      setVoiceConversationMode(false);
      await stopMic({ discard: true });
      const goodbye =
        replyLanguage === 'bn-BD'
          ? 'ঠিক আছে। দরকার হলে আবার ডাকবেন।'
          : 'Okay. Call me whenever you need me.';
      setMessages(previous => [
        ...previous,
        {
          id: id(),
          type: 'agent',
          content: goodbye,
          timestamp: new Date().toISOString(),
        },
      ]);
      await speakLine(goodbye);
      return;
    }

    // Answering "which person?" out loud runs the waiting action directly.
    const waiting = ambiguityRef.current;
    const spokenChoice = waiting
      ? matchSpokenChoice(text, waiting.choices)
      : null;
    if (spokenChoice) {
      echoUser();
      await chooseProfileForAction(spokenChoice);
      return;
    }
    // Anything else is a new request: the question is dropped.
    ambiguityRef.current = null;
    // A new topic gets a new session: the agent stops carrying the earlier
    // conversation along (see agentSession). The chat itself stays on screen.
    const sessionSoFar = currentSessionMessages(messages).filter(
      item => !item.streaming && item.content.trim(),
    );
    const newTopic = splitNewTopicRequest(text);
    if (newTopic.asked && !newTopic.rest) {
      // Only "new topic" / "start over": nothing to ask the model.
      voiceInputBaseRef.current = '';
      setInput('');
      setVoiceTranscript('');
      agentMemoryRef.current = {};
      setPendingActions([]);
      const ready =
        replyLanguage === 'bn-BD'
          ? 'ঠিক আছে, নতুন করে শুরু করছি। কী নিয়ে কথা বলবেন?'
          : 'Okay, starting fresh. What would you like to talk about?';
      const at = new Date().toISOString();
      setMessages(previous => [
        ...previous,
        { id: id(), type: 'user', content: typed, timestamp: at, newSession: true },
        { id: id(), type: 'agent', content: ready, timestamp: at },
      ]);
      await speakLine(ready);
      if (
        voiceConversationRef.current &&
        visibleRef.current &&
        !isVoiceBusy() &&
        !listeningRef.current
      ) {
        const started = await startListening(listenLanguage);
        if (!started) setVoiceConversationMode(false);
      }
      return;
    }
    const fastPlan = planFastCommand(text, replyLanguage === 'bn-BD');
    // App commands ("open messages") are not topics: they leave the session
    // alone, so a conversation can go on after one.
    const sessionChange = newTopic.asked
      ? 'asked'
      : fastPlan
      ? null
      : decideSessionChange({
          text,
          session: sessionSoFar,
          awaitingAnswer: Boolean(waiting) || pendingActions.length > 0,
        });
    // Asked for, or back after a long pause: who and what was being talked
    // about is forgotten too. A drift to another topic keeps it, so "message
    // him" still works a moment later.
    if (sessionChange === 'asked' || sessionChange === 'idle')
      agentMemoryRef.current = {};
    const user: AgentMessage = {
      id: id(),
      type: 'user',
      content: typed,
      timestamp: new Date().toISOString(),
      ...(sessionChange ? { newSession: true } : null),
    };
    const stream: AgentMessage = {
      id: id(),
      type: 'agent',
      content: '',
      timestamp: new Date().toISOString(),
      streaming: true,
    };
    const generation = ++generationRef.current;
    // False once the user closed, stopped or re-asked: nothing from this
    // turn may then talk, listen, act or reopen the microphone.
    const isCurrent = () => generation === generationRef.current;
    voiceInputBaseRef.current = '';
    setInput('');
    setMessages(previous => [...previous, user, stream]);
    setLoading(true);
    const controller = new AbortController();
    requestRef.current?.abort();
    requestRef.current = controller;
    const speechController = createAgentSpeechController(replyLanguage, {
      onSpeechStart: () => stopMic({ discard: true }),
    });
    const shouldSpeak = speechEnabled;
    const say = (spoken: string) => {
      if (shouldSpeak && isCurrent() && spoken.trim())
        speechController.update(spoken, replyLanguage);
    };
    let callActionStarted = false;
    let mediaStarted = false;
    if (shouldSpeak) {
      await stopMic({ discard: true });
      await restoreChatPlaybackAudioMode();
    }
    await stopAgentSpeech();
    speechControllerRef.current = speechController;
    try {
      if (!isCurrent())
        throw Object.assign(new Error('Request cancelled'), {
          name: 'AbortError',
        });
      let lastShown = '';
      let lastPaint = 0;
      const rawReply = fastPlan
        ? ''
        : await streamAgentReply(
            text,
            // `text` is appended by streamAgentReply itself; send only the
            // earlier turns of this session (none when it has just begun).
            sessionChange ? [] : sessionSoFar,
            next => {
              if (!isCurrent()) return;
              // For JSON plans, show and speak the "message" as it streams so the
              // agent starts talking before the whole plan has arrived.
              const shown = looksLikePlanJson(next)
                ? extractPlanMessage(next)
                : next;
              // Nothing new while the actions stream, and not more often than the
              // eye can follow: every update redraws the list. The final text is
              // set after the stream.
              if (!shown || shown === lastShown) return;
              lastShown = shown;
              say(shown);
              const now = Date.now();
              if (now - lastPaint < 60) return;
              lastPaint = now;
              setMessages(previous =>
                previous.map(item =>
                  item.id === stream.id ? { ...item, content: shown } : item,
                ),
              );
            },
            controller.signal,
            profileContext,
            {
              provider: selectedProvider,
              model: providerStatus?.models[selectedProvider],
              memory: {
                ...agentMemoryRef.current,
                knownConnects: knownConnectsRef.current,
              },
              preferredLanguage:
                language === 'auto'
                  ? replyLanguage === 'bn-BD'
                    ? 'bn'
                    : 'eng'
                  : settings.language === 'bn'
                  ? 'bn'
                  : 'eng',
            },
          );
      if (generation !== generationRef.current) return;

      const parsed: ReturnType<typeof parseAgentIntent> = fastPlan
        ? {
            ok: true,
            intent: { reply: fastPlan.message, actions: fastPlan.actions },
          }
        : parseAgentIntent(rawReply);
      if (parsed.ok) {
        const intent = parsed.intent;
        const visibleReply = intent.actions?.length
          ? intent.reply ||
            (replyLanguage === 'bn-BD'
              ? 'ঠিক আছে, কাজটি করছি।'
              : 'Got it. I’m taking care of that now.')
          : intent.reply || intent.ask?.question || '';
        if (visibleReply) {
          setMessages(previous =>
            previous.map(item =>
              item.id === stream.id ? { ...item, content: visibleReply } : item,
            ),
          );
          // Usually already spoken while streaming; update() skips repeats.
          say(visibleReply);
        }
        const lastAgentText =
          [...messages].reverse().find(item => item.type !== 'user')?.content || '';
        const adapter = {
          ...buildAdapter(shouldSpeak, replyLanguage),
          ...memoryActions(text, lastAgentText, replyLanguage === 'bn-BD'),
        };
        // Ask mode shows Run buttons, except in a hands-free conversation
        // (as on the web): there the plan runs and sensitive steps still ask.
        if (
          !autoMode &&
          !voiceConversationRef.current &&
          intent.actions?.length
        ) {
          setPendingActions(intent.actions);
          if (shouldSpeak) void speechController.finish();
          setMessages(previous =>
            previous.map(item =>
              item.id === stream.id
                ? {
                    ...item,
                    content: `${visibleReply}${
                      visibleReply ? '\n' : ''
                    }Review the suggested actions below.`,
                    streaming: false,
                  }
                : item,
            ),
          );
          return;
        }
        const startsCall = Boolean(
          intent.actions?.some(
            action =>
              action.action === 'START_AUDIO_CALL' ||
              action.action === 'START_VIDEO_CALL',
          ),
        );
        callActionStarted = startsCall;
        if (startsCall) {
          // Hand the microphone back before the call screen opens.
          setVoiceConversationMode(false);
          clearVoiceAutoSend();
          await stopMic({ discard: true });
          await restoreChatPlaybackAudioMode();
        }
        if (intent.actions?.length) {
          updateAutoActionRunning(true);
          // Paint the compact overlay before starting potentially slow action work.
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        const results = await executeAgentActions(intent.actions, adapter, {
          shouldContinue: isCurrent,
          // Sensitive actions always require an explicit confirmation, including
          // manual mode. Auto mode intentionally executes actions without a
          // confirmation prompt.
          // Auto mode skips confirmation for sensitive actions; destructive
          // ones (block, remove connect, delete, logout) always confirm.
          skipConfirmation: autoMode,
          // Planned by the AI, but not in the person's own words: it may come
          // from a memory or an earlier chat, so it needs a yes.
          mustConfirm: action =>
            !fastPlan &&
            getAssistant().allowed &&
            !isAskedFor(action.action, { text, lastAgentText }),
          onResolvedUser: rememberPerson,
          onAmbiguousUser: (action, choices, rest) => {
            ambiguityRef.current = { action, choices, rest };
          },
          onActionStart: action =>
            setRunningActionLabel(getAgentActionLabel(action.action)),
          confirm: async (definition, action) => {
            // Let the spoken reply finish before asking.
            if (shouldSpeak) await speechController.finish();
            if (!isCurrent()) return false;
            return confirmAgentAction(definition, action);
          },
        });
        rememberActions(intent.actions || [], results);
        if (!isCurrent()) {
          // Closed or stopped while acting: show what ran, say nothing more.
          ambiguityRef.current = null;
          if (results.length)
            setMessages(previous =>
              previous.map(item =>
                item.id === stream.id
                  ? {
                      ...item,
                      content: visibleReply,
                      streaming: false,
                      success: results.every(result => result.ok),
                      actionResults: results,
                    }
                  : item,
              ),
            );
          return;
        }
        if (ambiguityRef.current) {
          const { action, choices: profileChoices } = ambiguityRef.current;
          setPendingActions([]);
          const question = describeAmbiguity(
            profileChoices,
            action,
            replyLanguage === 'bn-BD',
          );
          setMessages(previous =>
            previous.map(item =>
              item.id === stream.id
                ? {
                    ...item,
                    content: question,
                    profileChoices,
                    streaming: false,
                    ...(results.length
                      ? {
                          success: results.every(result => result.ok),
                          actionResults: results,
                        }
                      : {}),
                  }
                : item,
            ),
          );
          say(question);
          return;
        }
        if (!startsCall) updateAutoActionRunning(false);
        const failed = results.filter(result => !result.ok);
        const completed = results.filter(result => result.ok);
        if (startsCall && failed.length) {
          updateAutoActionRunning(false);
        } else if (startsCall && autoMode && completed.length) {
          updateAutoActionRunning(false);
        }
        const outcome = failed.length
          ? failed.map(result => result.message).join(' ')
          : completed.length
          ? completed.map(result => result.message).join(' ')
          : '';
        // Data lookups and real failures get a natural spoken report-back in
        // the user's language instead of an English status line.
        const needsReport = results.some(
          result =>
            (result.ok &&
              (result.action === 'QUERY_APP_DATA' ||
                HEALTH_REPORT_ACTIONS.has(result.action))) ||
            (!result.ok && !result.cancelled),
        );
        const coachAnswer = results
          .filter(
            result =>
              result.ok &&
              (HEALTH_COACH_ACTIONS.has(result.action) ||
                PERSONAL_ACTIONS.has(result.action)),
          )
          .map(result => result.message)
          .join(' ');
        if (coachAnswer) say(`${visibleReply} ${coachAnswer}`);
        if (needsReport && isCurrent()) {
          const report = await narrateAgentResults(
            text,
            results,
            {
              provider: selectedProvider,
              model: providerStatus?.models[selectedProvider],
              bangla: replyLanguage === 'bn-BD',
            },
            controller.signal,
          ).catch(() => '');
          if (report && isCurrent()) {
            setMessages(previous => [
              ...previous,
              {
                id: id(),
                type: 'agent',
                content: report,
                timestamp: new Date().toISOString(),
              },
            ]);
            say(`${visibleReply} ${report}`);
          } else if (failed.length) {
            say(`${visibleReply} ${outcome}`);
          }
        }
        setRunningActionLabel('');
        mediaStarted = results.some(
          result => result.ok && MEDIA_ACTIONS.has(result.action),
        );
        if (results.length) {
          // The reply stays as the lead line; each action gets a ✓/✗ card.
          setMessages(previous =>
            previous.map(item =>
              item.id === stream.id
                ? {
                    ...item,
                    content: visibleReply,
                    success: failed.length === 0,
                    actionResults: results,
                  }
                : item,
            ),
          );
        }
      } else if (
        'unsupportedActions' in parsed &&
        parsed.unsupportedActions?.length
      ) {
        setMessages(previous =>
          previous.map(item =>
            item.id === stream.id
              ? {
                  ...item,
                  content:
                    replyLanguage === 'bn-BD'
                      ? 'দুঃখিত, এই কাজটি এখনো মোবাইল অ্যাপে করা যায় না।'
                      : "Sorry, I can't do that in the mobile app yet.",
                }
              : item,
          ),
        );
      } else {
        const content = looksLikePlanJson(rawReply)
          ? replyLanguage === 'bn-BD'
            ? 'এটা শেষ করতে পারলাম না। আরেকবার বলবেন?'
            : "I couldn't finish that. Please try again."
          : rawReply.trim();
        setMessages(previous =>
          previous.map(item =>
            item.id === stream.id ? { ...item, content } : item,
          ),
        );
        say(content);
      }
      setMessages(previous =>
        previous.map(item =>
          item.id === stream.id ? { ...item, streaming: false } : item,
        ),
      );
    } catch (error: any) {
      const cancelled =
        error?.name === 'CanceledError' || error?.name === 'AbortError';
      const message = String(
        error?.message || 'Sorry, the AI Agent is unavailable.',
      );
      setMessages(previous =>
        cancelled
          ? previous
              .filter(item => !(item.id === stream.id && !item.content))
              .map(item =>
                item.id === stream.id ? { ...item, streaming: false } : item,
              )
          : previous.map(item =>
              item.id === stream.id
                ? { ...item, content: message, streaming: false }
                : item,
            ),
      );
      // A cancelled request (Stop, close) is never read out.
      if (!cancelled) say(message);
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (isCurrent()) {
        updateAutoActionRunning(false);
        setRunningActionLabel('');
        setLoading(false);
      }
      // Whatever was said last is spoken in full (sentences still waiting
      // for an ending are flushed).
      if (shouldSpeak && isCurrent()) void speechController.finish();
      if (
        voiceConversationRef.current &&
        !callActionStarted &&
        !mediaStarted &&
        isCurrent()
      ) {
        if (shouldSpeak) {
          await speechController.finish();
        }
        if (isCurrent() && voiceConversationRef.current) {
          const started = await startListening(listenLanguage);
          if (!started && isCurrent()) setVoiceConversationMode(false);
        }
      } else if (voiceConversationRef.current && mediaStarted) {
        // Media is playing now; tap the mic to talk again.
        setVoiceConversationMode(false);
      }
    }
  };
  sendRef.current = send;

  const clear = () =>
    Alert.alert('Clear AI chat?', 'Saved AI chat history will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearChat();
          } catch (error) {
            console.warn('Failed to clear AI chat', error);
          }
        },
      },
    ]);
  // The "your turn" chime is loaded once and replayed, so it starts at once
  // and never fails silently because a fresh player was still loading.
  const listenCueRef = React.useRef<Audio.Sound | null>(null);
  const listenCueLoadRef = React.useRef<Promise<Audio.Sound | null> | null>(
    null,
  );
  const loadListenCue = React.useCallback(() => {
    if (listenCueRef.current) return Promise.resolve(listenCueRef.current);
    if (!listenCueLoadRef.current) {
      listenCueLoadRef.current = Audio.Sound.createAsync(
        require('../assets/sounds/agent/listenStart.wav'),
        { shouldPlay: false, volume: 1 },
      )
        .then(({ sound }) => {
          listenCueRef.current = sound;
          return sound;
        })
        .catch(error => {
          if (__DEV__)
            console.warn('[AI] Failed to load listening cue:', error);
          return null;
        })
        .finally(() => {
          listenCueLoadRef.current = null;
        });
    }
    return listenCueLoadRef.current;
  }, []);
  React.useEffect(() => {
    if (visible) void loadListenCue();
  }, [loadListenCue, visible]);
  React.useEffect(
    () => () => {
      listenCueRef.current?.unloadAsync().catch(() => {});
      listenCueRef.current = null;
    },
    [],
  );

  /**
   * Plays the listening chime to the end before the mic opens, so the user
   * always hears that it is their turn and the chime is not transcribed.
   */
  const playMicrophoneStartCue = React.useCallback(async () => {
    Vibration.vibrate(30);
    try {
      // The previous turn may have left the session in recording mode, which
      // routes iOS playback to the quiet earpiece.
      await restoreChatPlaybackAudioMode();
      const sound = await loadListenCue();
      if (!sound) return;
      await new Promise<void>(resolve => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          sound.setOnPlaybackStatusUpdate(null);
          resolve();
        };
        // The chime is ~340 ms; never hold the mic longer than this.
        const timeout = setTimeout(finish, 700);
        sound.setOnPlaybackStatusUpdate(status => {
          if (status?.didJustFinish) finish();
        });
        sound.setVolumeAsync(1).catch(() => {});
        sound.replayAsync().catch(finish);
      });
    } catch (error) {
      if (__DEV__) console.warn('[AI] Failed to play microphone cue:', error);
    }
  }, [loadListenCue]);

  const transcribeStartRef = React.useRef(transcribe.start);
  transcribeStartRef.current = transcribe.start;
  const beginListening = React.useCallback(
    async (
      language: AgentSpeechLanguage,
      options?: Parameters<typeof transcribe.start>[1],
      { immediate = false }: { immediate?: boolean } = {},
    ) => {
      // Already listening in this language (the pill was opened full screen,
      // or two turns asked at once): keep the microphone as it is. Starting
      // again would cut the user off in the middle of a sentence.
      if (
        listeningRef.current &&
        micClaimedRef.current &&
        liveListenLanguageRef.current === language &&
        !isVoiceBusy()
      )
        return true;
      // Immediate: the user tapped the mic / shook the phone / hit Stop, so
      // any agent speech was just cut off and only a tiny tail is needed.
      // Automatic turn-taking: open the mic only once the agent has finished
      // talking and the speaker has gone quiet, so its own voice is not
      // recorded. Either way the chime tells the user it is their turn.
      // Never the microphone (or the chime) during a call,
      // after the agent closed, or with the app in the background; checked
      // again after every wait since any of these can change meanwhile.
      // ...nor while a voice message is being recorded in a chat: those
      // words are for the friend, not a command.
      const canListen = () =>
        visibleRef.current &&
        !isVoiceBusy() &&
        !isMicBusyWith('voice-message') &&
        AppState.currentState !== 'background';
      if (!canListen()) return false;
      if (immediate) await waitForAgentSilence(120, 1500);
      else await waitForAgentSilence();
      if (!canListen()) return false;
      await playMicrophoneStartCue();
      if (!canListen()) return false;
      micClaimedRef.current = true;
      const started = await transcribeStartRef.current(language, options);
      if (!started) {
        micClaimedRef.current = false;
        liveListenLanguageRef.current = null;
        return false;
      }
      micClaimedRef.current = true;
      liveListenLanguageRef.current = language;
      if (!canListen()) {
        await stopMicRef.current({ discard: true });
        return false;
      }
      return true;
    },
    [playMicrophoneStartCue],
  );
  const startListening = React.useCallback(
    (
      language: AgentSpeechLanguage,
      options?: Parameters<typeof transcribe.start>[1],
      extra?: { immediate?: boolean },
    ): Promise<boolean> => {
      const pending = listenStartRef.current;
      // The same request twice: both callers get the one start.
      if (pending && pending.language === language) return pending.run;
      const run: Promise<boolean> = (
        pending ? pending.run.catch(() => false) : Promise.resolve(false)
      ).then(() => beginListening(language, options, extra));
      const entry = { language, run };
      listenStartRef.current = entry;
      const done = () => {
        if (listenStartRef.current !== entry) return;
        listenStartRef.current = null;
        // The turn ended while it was starting (speech server error): the
        // effect above left the release to this start. Checked a moment
        // later, once the screen has caught up with the microphone.
        setTimeout(() => {
          if (
            !listenStartRef.current &&
            micClaimedRef.current &&
            !listeningRef.current
          )
            void stopMicRef.current({ discard: true });
        }, 400);
      };
      run.then(done, done);
      return run;
    },
    [beginListening],
  );

  const microphoneUnavailable = React.useCallback(() => {
    // Not an error when a call took the microphone or the agent was closed.
    if (isVoiceBusy() || !visibleRef.current) return;
    Alert.alert(
      'Microphone unavailable',
      'Allow microphone access and try again.',
    );
  }, []);

  const selectVoiceLanguage = React.useCallback(
    async (nextLanguage: AgentSpeechLanguage) => {
      setLanguage(nextLanguage);
      setVoiceLanguageMenuOpen(false);
      if (isVoiceBusy()) {
        setVoiceConversationMode(false);
        return;
      }
      if (!transcribe.supported) {
        setVoiceConversationMode(false);
        microphoneUnavailable();
        return;
      }
      setVoiceConversationMode(true);
      setVoiceTranscript('');
      await stopAgentSpeech();
      const started = await startListening(
        nextLanguage,
        { skipStop: true },
        { immediate: true },
      );
      if (!started) {
        setVoiceConversationMode(false);
        microphoneUnavailable();
      }
    },
    [
      microphoneUnavailable,
      setVoiceConversationMode,
      startListening,
      stopAgentSpeech,
      transcribe,
    ],
  );

  React.useEffect(() => {
    if (!visible || !autoStartVoiceLanguage) {
      voiceStartKeyRef.current = null;
      return;
    }
    const voiceStartKey = `${voiceStartRequest}:${autoStartVoiceLanguage}`;
    if (voiceStartKeyRef.current === voiceStartKey) return;
    voiceStartKeyRef.current = voiceStartKey;
    setLanguage(autoStartVoiceLanguage);
    minimizedRef.current = true;
    setMinimized(true);
    // During a call there is nothing to listen with (and the compact pill
    // keeps the call screen visible).
    if (isVoiceBusy()) {
      setVoiceConversationMode(false);
      return;
    }
    setVoiceConversationMode(true);
    setVoiceTranscript('');
    setSpeechEnabled(true);
    setVoiceLanguageMenuOpen(false);
    void (async () => {
      if (voiceStartInFlightRef.current || listeningRef.current) return;
      voiceStartInFlightRef.current = true;
      try {
        await stopAgentSpeech();
        // Shake-to-talk: start transcribing at once.
        const started = await startListening(
          autoStartVoiceLanguage,
          { skipStop: true },
          { immediate: true },
        );
        if (!started) setVoiceConversationMode(false);
      } finally {
        voiceStartInFlightRef.current = false;
      }
    })();
  }, [
    autoStartVoiceLanguage,
    setVoiceConversationMode,
    startListening,
    stopAgentSpeech,
    visible,
    voiceStartRequest,
  ]);

  // A shortcut on a home screen widget: put its words in the field, or ask at once.
  const inputRef = React.useRef<TextInputInstance>(null);
  const handledRequestRef = React.useRef(0);
  React.useEffect(() => {
    if (!request || handledRequestRef.current === request.key) return;
    if (!visible) {
      // Closed before it was asked: it must not be sent the next time it opens.
      handledRequestRef.current = request.key;
      return;
    }
    // Right after the app started, wait to know who can answer.
    if (request.send && !providersChecked) return;
    handledRequestRef.current = request.key;
    if (request.send && !loading) {
      sendRef.current(request.text);
      return;
    }
    if (request.text) {
      voiceInputBaseRef.current = request.text;
      setInput(request.text);
    }
    // Not cleared when this effect runs again: the request is handled only once.
    setTimeout(() => {
      if (visibleRef.current && !minimizedRef.current) inputRef.current?.focus();
    }, 350);
  }, [loading, providersChecked, request, visible]);

  const toggleVoice = async () => {
    if (!transcribe.listening && isVoiceBusy()) {
      Alert.alert(
        'Voice input unavailable',
        isWalkieActive()
          ? 'The walkie-talkie is open. Close it to talk to the agent, or just type.'
          : 'Voice input is unavailable during an audio or video call.',
      );
      return;
    }
    if (transcribe.listening) {
      setVoiceConversationMode(false);
      setVoiceLanguageMenuOpen(false);
      clearVoiceAutoSend();
      await stopMic();
      return;
    }
    if (voiceStartInFlightRef.current) return;
    voiceStartInFlightRef.current = true;
    // Tapping the mic while the agent thinks or talks interrupts it.
    if (loading) interruptAgent();
    await stopAgentSpeech();
    setVoiceConversationMode(true);
    setVoiceTranscript('');
    // Voice in -> voice out: a spoken conversation is answered out loud.
    setSpeechEnabled(true);
    let started = false;
    try {
      started = await startListening(
        listenLanguage,
        { skipStop: true },
        { immediate: true },
      );
    } finally {
      voiceStartInFlightRef.current = false;
    }
    if (!started) {
      setVoiceConversationMode(false);
      setVoiceLanguageMenuOpen(false);
      microphoneUnavailable();
    }
  };
  const toggleSpeech = async () => {
    const nextEnabled = !speechEnabled;
    setSpeechEnabled(nextEnabled);
    if (!nextEnabled) {
      await stopAgentSpeech();
      return;
    }

    if (voiceConversationRef.current && !transcribe.listening) {
      if (isVoiceBusy()) {
        setVoiceConversationMode(false);
        return;
      }
      const started = await startListening(
        listenLanguage,
        { skipStop: true },
        { immediate: true },
      );
      if (!started) setVoiceConversationMode(false);
    }
  };
  const restoreAndListen = async () => {
    minimizedRef.current = false;
    setMinimized(false);
    // During a call the agent still opens, it just does not listen.
    if (isVoiceBusy()) {
      setVoiceConversationMode(false);
      return;
    }
    setSpeechEnabled(true);
    // Already listening, or about to (the reply just ended): opening the
    // pill full screen keeps that microphone; it is not taken a second time.
    if (listeningRef.current || listenStartRef.current) {
      setVoiceConversationMode(true);
      if (listeningRef.current) setVoiceTranscript('');
      return;
    }
    if (voiceStartInFlightRef.current) return;
    voiceStartInFlightRef.current = true;
    setVoiceConversationMode(true);
    let started = false;
    try {
      await stopAgentSpeech();
      started = await startListening(
        listenLanguage,
        { skipStop: true },
        { immediate: true },
      );
    } finally {
      voiceStartInFlightRef.current = false;
    }
    if (!started) setVoiceConversationMode(false);
  };
  const capabilities: Array<{
    icon: React.ComponentProps<typeof Icon>['name'];
    title: string;
    prompt: string;
    tint: string;
  }> = [
    {
      icon: 'chat',
      title: 'Messages',
      prompt: 'Open my messages',
      tint: colors.primary,
    },
    {
      icon: 'videocam',
      title: 'Calls',
      prompt: 'Start a video call',
      tint: colors.primary,
    },
    {
      icon: 'edit',
      title: 'Post',
      prompt: 'Create a post with a funny caption',
      tint: colors.primary,
    },
    {
      icon: 'task-alt',
      title: 'Tasks',
      prompt: 'What are my open tasks?',
      tint: colors.primary,
    },
    // The Google Play version has no YouTube.
    ...(PLAY_STORE
      ? []
      : [
          {
            icon: 'ondemand-video' as const,
            title: 'YouTube',
            prompt: 'Search YouTube for lo-fi music',
            tint: '#EF4444',
          },
        ]),
    {
      icon: 'sports-esports',
      title: 'Games',
      prompt: 'Start a Ludo game',
      tint: colors.primary,
    },
    {
      icon: 'event-note',
      title: 'Plan',
      prompt: 'Add an event tomorrow at 10:00: team meeting',
      tint: colors.primary,
    },
    {
      icon: 'notifications',
      title: 'Updates',
      prompt: 'Any new notifications?',
      tint: colors.primary,
    },
  ];

  const [copiedMessageId, setCopiedMessageId] = React.useState<string | null>(
    null,
  );
  const report = useReport();
  const copyMessage = React.useCallback(async (item: AgentMessage) => {
    const text = [
      item.content,
      ...(item.actionResults || []).map(result => result.message),
    ]
      .filter(Boolean)
      .join('\n');
    if (!text.trim()) return;
    try {
      await Clipboard.setStringAsync(text);
      setCopiedMessageId(item.id);
      setTimeout(
        () =>
          setCopiedMessageId(current => (current === item.id ? null : current)),
        1500,
      );
    } catch (error) {
      if (__DEV__) console.warn('[AI] Copy failed:', error);
    }
  }, []);

  const renderActionResults = (
    results: NonNullable<AgentMessage['actionResults']>,
  ) => (
    <View
      style={[
        styles.resultCard,
        {
          backgroundColor: glassFill(colors.surface.secondary),
          borderColor: glassHairline(colors),
        },
      ]}
    >
      {results.map((result, index) => {
        const tone = result.ok
          ? colors.status.success
          : result.cancelled
          ? colors.text.tertiary
          : colors.status.error;
        return (
          <View
            key={`${result.action}-${index}`}
            style={[
              styles.resultRow,
              index > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: glassHairline(colors),
              },
            ]}
          >
            <Icon
              name={
                result.ok
                  ? 'check-circle'
                  : result.cancelled
                  ? 'block'
                  : 'error'
              }
              size={18}
              color={tone}
              style={styles.resultIcon}
            />
            <View style={styles.resultBody}>
              <Text style={[styles.resultLabel, { color: tone }]}>
                {result.label || getAgentActionLabel(result.action)}
              </Text>
              <Text
                selectable
                style={[styles.resultText, { color: colors.text.primary }]}
              >
                {result.message}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );

  const renderMessage = ({
    item,
    index,
  }: {
    item: AgentMessage;
    index: number;
  }) => {
    const isUser = item.type === 'user';
    const isLast = index === messages.length - 1;
    const hasResults = Boolean(item.actionResults?.length);
    const showBubble = Boolean(item.content) || (item.streaming && !hasResults);
    const choiceIcon: React.ComponentProps<typeof Icon>['name'] =
      item.choiceAction === 'START_VIDEO_CALL'
        ? 'videocam'
        : item.choiceAction === 'START_AUDIO_CALL'
        ? 'call'
        : item.choiceAction === 'SEND_MESSAGE' ||
          item.choiceAction === 'OPEN_CHAT'
        ? 'chat'
        : item.choiceAction === 'INVITE_LUDO_PLAYER' ||
          item.choiceAction === 'INVITE_CHESS_PLAYER' ||
          item.choiceAction === 'INVITE_CARROM_PLAYER' ||
          item.choiceAction === 'INVITE_POLICE_PLAYER' ||
          item.choiceAction === 'INVITE_CALLBREAK_PLAYER' ||
          item.choiceAction === 'INVITE_POOL_PLAYER'
        ? 'sports-esports'
        : 'arrow-forward';
    return (
      <>
      {item.newSession ? (
        <View style={styles.sessionDivider} accessibilityRole="text">
          <View
            style={[
              styles.sessionDividerLine,
              { backgroundColor: glassHairline(colors) },
            ]}
          />
          <Text
            style={[styles.sessionDividerText, { color: colors.text.secondary }]}
          >
            {settings.language === 'bn' ? 'নতুন বিষয়' : 'New topic'}
          </Text>
          <View
            style={[
              styles.sessionDividerLine,
              { backgroundColor: glassHairline(colors) },
            ]}
          />
        </View>
      ) : null}
      <View style={[styles.messageRow, isUser && styles.userMessageRow]}>
        {!isUser && (
          <LinearGradient
            colors={['#0790B0', '#075F78']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatar}
          >
            <Icon name="auto-awesome" size={14} color="#fff" />
          </LinearGradient>
        )}
        <Pressable
          style={[styles.messageColumn, isUser && styles.userMessageColumn]}
          onLongPress={() => {
            void copyMessage(item);
          }}
          delayLongPress={350}
        >
          {showBubble ? (
            <View
              style={[
                styles.bubble,
                isUser
                  ? [styles.userBubble, { backgroundColor: colors.primary }]
                  : [
                      styles.agentBubble,
                      {
                        backgroundColor: glassFill(colors.surface.secondary),
                        borderColor: glassHairline(colors),
                      },
                    ],
              ]}
            >
              {item.streaming && !item.content ? (
                runningActionLabel && isLast ? (
                  <View style={styles.runningRow}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text
                      style={[
                        styles.runningText,
                        { color: colors.text.secondary },
                      ]}
                    >
                      {runningActionLabel}…
                    </Text>
                  </View>
                ) : (
                  <TypingDots color={colors.text.secondary} />
                )
              ) : (
                <Text
                  style={[
                    styles.messageText,
                    { color: isUser ? '#fff' : colors.text.primary },
                  ]}
                >
                  {item.content}
                </Text>
              )}
            </View>
          ) : null}
          {hasResults ? renderActionResults(item.actionResults!) : null}
          {item.profileChoices?.length ? (
            <View style={styles.profileChoices}>
              {item.profileChoices.map(choice => (
                <Pressable
                  key={choice.id}
                  onPress={() => {
                    void chooseProfileForAction(choice);
                  }}
                  style={({ pressed }) => [
                    styles.profileChoice,
                    {
                      backgroundColor: glassFill(colors.surface.secondary),
                      borderColor: glassHairline(colors),
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  {choice.profilePic ? (
                    <Image
                      source={{ uri: sizedImage(choice.profilePic, 48) }}
                      style={styles.profileChoiceImage}
                    />
                  ) : (
                    <View
                      style={[
                        styles.profileChoicePlaceholder,
                        { backgroundColor: `${colors.primary}20` },
                      ]}
                    >
                      <Icon name="person" size={20} color={colors.primary} />
                    </View>
                  )}
                  <View style={styles.profileChoiceText}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.profileChoiceName,
                        { color: colors.text.primary },
                      ]}
                    >
                      {choice.name}
                    </Text>
                    {choice.username ? (
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.profileChoiceUsername,
                          { color: colors.text.secondary },
                        ]}
                      >
                        @{choice.username}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.profileChoiceAction,
                      { backgroundColor: `${colors.primary}18` },
                    ]}
                  >
                    <Icon name={choiceIcon} size={17} color={colors.primary} />
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.timeRow}>
            <Text
              style={[
                styles.time,
                isUser && styles.userTime,
                {
                  color:
                    copiedMessageId === item.id
                      ? colors.primary
                      : colors.text.tertiary,
                },
              ]}
            >
              {copiedMessageId === item.id
                ? 'Copied'
                : new Date(item.timestamp).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
            </Text>
            {!isUser && item.content && !item.streaming ? (
              <Pressable
                onPress={() =>
                  report.open({ kind: 'ai', contentId: item.id, text: item.content })
                }
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Report this answer"
              >
                <Icon name="flag" size={15} color={colors.text.tertiary} />
              </Pressable>
            ) : null}
          </View>
        </Pressable>
      </View>
      </>
    );
  };

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <LinearGradient
        colors={['#0790B0', '#075F78']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroOrb}
      >
        <Icon name="auto-awesome" size={30} color="#fff" />
      </LinearGradient>
      <Text style={[styles.heroTitle, { color: colors.text.primary }]}>
        {settings.language === 'bn'
          ? 'কী করতে পারি?'
          : 'What can I do for you?'}
      </Text>
      <Text style={[styles.heroSubtitle, { color: colors.text.secondary }]}>
        {settings.language === 'bn'
          ? 'বলুন বা লিখুন — আমি Connect-এ কাজগুলো করে দেব।'
          : 'Type or speak — I can run actions across Connect for you.'}
      </Text>
      <Pressable
        onPress={() => {
          void toggleVoice();
        }}
        disabled={!transcribe.supported}
        style={({ pressed }) => [
          styles.heroTalk,
          {
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.97 : 1 }],
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={bn ? 'কথা বলতে চাপুন' : 'Tap to talk'}
      >
        <LinearGradient
          colors={['#0790B0', '#075F78']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroTalkCircle}
        >
          <Icon name="mic" size={44} color="#fff" />
        </LinearGradient>
        <Text style={[styles.heroTalkLabel, { color: colors.text.primary }]}>
          {bn ? 'কথা বলতে চাপুন' : 'Tap to talk'}
        </Text>
        <Text style={[styles.heroTalkHint, { color: colors.text.secondary }]}>
          {bn
            ? 'বাংলা বা ইংরেজি — যেভাবে খুশি বলুন'
            : 'Speak in Bangla or English'}
        </Text>
      </Pressable>
      <View style={styles.capabilityGrid}>
        {capabilities.map(capability => (
          <Pressable
            key={capability.title}
            onPress={() => {
              void send(capability.prompt);
            }}
            disabled={loading}
            style={({ pressed }) => [
              styles.capabilityCard,
              {
                backgroundColor: glassFill(colors.surface.secondary),
                borderColor: glassHairline(colors),
                opacity: pressed ? 0.75 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <View
              style={[
                styles.capabilityIcon,
                { backgroundColor: `${capability.tint}1F` },
              ]}
            >
              <Icon name={capability.icon} size={18} color={capability.tint} />
            </View>
            <Text
              style={[styles.capabilityTitle, { color: colors.text.primary }]}
            >
              {capability.title}
            </Text>
            <Text
              numberOfLines={2}
              style={[
                styles.capabilityPrompt,
                { color: colors.text.secondary },
              ]}
            >
              {capability.prompt}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  const isFreshChat =
    messages.length <= 1 && messages.every(item => item.type !== 'user');
  const bn = settings.language === 'bn';
  const voicePhase: {
    label: string;
    hint: string;
    color: string;
    icon: React.ComponentProps<typeof Icon>['name'];
    busy: boolean;
  } = runningActionLabel
    ? {
        label: bn ? 'কাজ করছি…' : 'Doing it…',
        hint: runningActionLabel,
        color: colors.primary,
        icon: 'bolt',
        busy: true,
      }
    : voiceRefining
    ? {
        label: bn ? 'বুঝছি…' : 'Understanding…',
        hint: bn ? 'আপনার কথা ঠিকভাবে লিখছি' : 'Getting your words right',
        color: colors.status.warning,
        icon: 'graphic-eq',
        busy: true,
      }
    : loading
    ? {
        label: bn ? 'ভাবছি…' : 'Thinking…',
        hint: bn ? 'এক মুহূর্ত' : 'One moment',
        color: colors.status.warning,
        icon: 'auto-awesome',
        busy: true,
      }
    : transcribe.listening
    ? {
        label: bn ? 'শুনছি… বলুন' : 'Listening… go ahead',
        hint: bn
          ? 'যেমন: "রহিমকে ভিডিও কল দাও"'
          : 'For example: "Video call Rahim"',
        color: colors.status.error,
        icon: 'mic',
        busy: false,
      }
    : {
        label: bn ? 'মাইক বন্ধ' : 'Mic paused',
        hint: bn ? 'আবার বলতে মাইক চাপুন' : 'Tap the mic to talk again',
        color: colors.text.secondary,
        icon: 'mic-none',
        busy: false,
      };
  const statusTone = loading
    ? colors.status.warning
    : transcribe.listening
    ? colors.status.error
    : colors.status.success;
  const words = assistantTexts(bn);
  const agentName = (personal.allowed && personal.assistant.name) || '';
  const spokenBy = agentTalking && heardVoice ? words.aiVoice(heardVoice) : '';
  const showSetup =
    personal.allowed && personal.loaded && !personal.assistant.setupDone && !setupClosed;
  const statusLabel = runningActionLabel
    ? `Running · ${runningActionLabel}`
    : voiceRefining
    ? 'Understanding your voice…'
    : loading
    ? 'Thinking…'
    : spokenBy
    ? spokenBy
    : transcribe.listening
    ? 'Listening…'
    : voiceConversation
    ? 'Hands-free voice mode'
    : autoMode
    ? 'Auto-runs actions'
    : 'Asks before acting';

  const runPendingAction = async (
    action: AgentActionIntent,
    rest: AgentActionIntent[] = [],
  ) => {
    const startsCall =
      action.action === 'START_AUDIO_CALL' ||
      action.action === 'START_VIDEO_CALL';
    let mediaStarted = false;
    // Closing the agent (or Stop) ends this run like any other turn.
    const generation = generationRef.current;
    const isCurrent = () =>
      generation === generationRef.current && visibleRef.current;
    try {
      const adapter = buildAdapter(speechEnabled, lastReplyLanguageRef.current);
      updateAutoActionRunning(true);
      setRunningActionLabel(getAgentActionLabel(action.action));
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (startsCall) {
        setVoiceConversationMode(false);
        clearVoiceAutoSend();
        await stopMic({ discard: true });
        await restoreChatPlaybackAudioMode();
      }
      // Tapping Run / picking a person is the confirmation for sensitive
      // actions; destructive ones still ask.
      const results = await executeAgentActions([action], adapter, {
        skipConfirmation: true,
        confirm: confirmAgentAction,
        shouldContinue: isCurrent,
        onResolvedUser: rememberPerson,
        onAmbiguousUser: (waitingAction, choices) => {
          ambiguityRef.current = { action: waitingAction, choices, rest };
        },
      });
      rememberActions([action], results);
      mediaStarted = results.some(
        result => result.ok && MEDIA_ACTIONS.has(result.action),
      );
      setPendingActions(previous => previous.filter(item => item !== action));
      if (!isCurrent()) {
        ambiguityRef.current = null;
        return;
      }
      if (ambiguityRef.current) {
        const { action: waitingAction, choices: profileChoices } =
          ambiguityRef.current;
        const question = describeAmbiguity(
          profileChoices,
          waitingAction,
          lastReplyLanguageRef.current === 'bn-BD',
        );
        setMessages(previous => [
          ...previous,
          {
            id: id(),
            type: 'agent',
            content: question,
            timestamp: new Date().toISOString(),
            profileChoices,
          },
        ]);
        await speakLine(question);
        return;
      }
      const message = results.map(result => result.message).join(' ');
      setMessages(previous => [
        ...previous,
        {
          id: id(),
          type: 'action-result',
          content: '',
          timestamp: new Date().toISOString(),
          success: results.every(result => result.ok),
          actionResults: results,
        },
      ]);
      if (!startsCall) await speakLine(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Action failed.';
      setMessages(previous => [
        ...previous,
        {
          id: id(),
          type: 'action-result',
          content: message,
          timestamp: new Date().toISOString(),
          success: false,
        },
      ]);
      if (isCurrent()) await speakLine(message);
    } finally {
      if (generation === generationRef.current) {
        updateAutoActionRunning(false);
        setRunningActionLabel('');
      }
      // Keep a hands-free conversation going after a tap or spoken choice.
      if (voiceConversationRef.current && mediaStarted) {
        setVoiceConversationMode(false);
      } else if (
        voiceConversationRef.current &&
        !startsCall &&
        !isVoiceBusy() &&
        isCurrent()
      ) {
        const started = await startListening(listenLanguage);
        if (!started && isCurrent()) setVoiceConversationMode(false);
      }
    }
  };
  /** Runs actions one after the other until one needs an answer. */
  const runActionsInOrder = async (actions: AgentActionIntent[]) => {
    const generation = generationRef.current;
    for (const [index, action] of actions.entries()) {
      // Sequential on purpose: later actions may depend on earlier ones.
      await runPendingAction(action, actions.slice(index + 1));
      if (
        ambiguityRef.current ||
        generation !== generationRef.current ||
        !visibleRef.current
      )
        return;
    }
  };
  const chooseProfileForAction = async (choice: ProfileChoice) => {
    const waiting = ambiguityRef.current;
    // Buttons of an older question do nothing once it is answered or dropped.
    if (!waiting?.choices.some(item => item.id === choice.id)) return;
    // A second tap must not run it again.
    ambiguityRef.current = null;
    await runActionsInOrder([
      {
        ...waiting.action,
        userConfirmed: true,
        parameters: {
          ...(waiting.action.parameters || {}),
          userId: choice.id,
          userName: choice.name,
          profilePic: choice.profilePic,
        },
        targetName: choice.name,
      },
      ...waiting.rest,
    ]);
  };

  const availableProviders = providerStatus
    ? (Object.keys(providerLabels) as AIProvider[]).filter(
        provider =>
          providerStatus.enabled[provider] !== false &&
          providerStatus.configured[provider],
      )
    : [];
  const describePendingAction = (action: AgentActionIntent) => {
    const parameters = action.parameters || {};
    return (
      [
        parameters.userName || action.targetName,
        parameters.message ||
          parameters.caption ||
          parameters.content ||
          parameters.text ||
          parameters.title ||
          parameters.name ||
          action.messageText,
        parameters.query || action.searchQuery,
        parameters.date,
      ]
        .map(value => String(value || '').trim())
        .filter(Boolean)
        .join(' · ') || 'Tap Run to continue'
    );
  };
  const runAllPendingActions = () => runActionsInOrder([...pendingActions]);

  return (
    <>
      {visible && !minimized && (
        <Modal
          animationType="slide"
          onRequestClose={close}
          onAppLink={close}
          statusBarTranslucent={false}
        >
          {/* iOS: clear the notch and home indicator (React Native's own
              SafeAreaView is deprecated). Android: SystemBarsModal already
              pads the system bars and the keyboard. */}
          <View
            style={[
              styles.safe,
              {
                backgroundColor: colors.background.primary,
                paddingTop: Platform.OS === 'ios' ? insets.top : 0,
                paddingBottom: Platform.OS === 'ios' ? insets.bottom : 0,
                paddingLeft: Platform.OS === 'ios' ? insets.left : 0,
                paddingRight: Platform.OS === 'ios' ? insets.right : 0,
              },
            ]}
          >
            <KeyboardAvoidingView
              style={styles.flex}
              // Android: the Modal wrapper reserves the keyboard area.
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              enabled={Platform.OS === 'ios'}
              keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
            >
              <View
                style={[
                  styles.header,
                  {
                    backgroundColor: glassFill(colors.surface.primary),
                    borderBottomColor: glassHairline(colors),
                  },
                ]}
              >
                <LinearGradient
                  colors={['#0790B0', '#075F78']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.headerIcon}
                >
                  <Icon name="auto-awesome" size={20} color="#fff" />
                </LinearGradient>
                <View style={styles.title}>
                  <Text
                    style={[styles.heading, { color: colors.text.primary }]}
                  >
                    {agentName || 'Connect AI'}
                  </Text>
                  <View style={styles.statusLine}>
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: statusTone },
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.statusText,
                        { color: colors.text.secondary },
                      ]}
                    >
                      {statusLabel}
                    </Text>
                  </View>
                </View>
                <Pressable
                  style={[
                    styles.modeButton,
                    {
                      backgroundColor: autoMode
                        ? `${colors.primary}1F`
                        : colors.surface.secondary,
                    },
                  ]}
                  onPress={() => setAutoMode(value => !value)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: autoMode }}
                  accessibilityLabel={`Auto-run actions ${
                    autoMode ? 'on' : 'off'
                  }`}
                  hitSlop={6}
                >
                  <Icon
                    name={autoMode ? 'bolt' : 'touch-app'}
                    size={15}
                    color={autoMode ? colors.primary : colors.text.secondary}
                  />
                  <Text
                    style={[
                      styles.modeText,
                      {
                        color: autoMode
                          ? colors.primary
                          : colors.text.secondary,
                      },
                    ]}
                  >
                    {autoMode ? 'Auto' : 'Ask'}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.headerButton,
                    speechEnabled && { backgroundColor: `${colors.primary}18` },
                  ]}
                  onPress={() => {
                    void toggleSpeech();
                  }}
                  accessibilityLabel={
                    speechEnabled ? 'Turn speaking off' : 'Turn speaking on'
                  }
                  hitSlop={4}
                >
                  <Icon
                    name={speechEnabled ? 'volume-up' : 'volume-off'}
                    size={20}
                    color={
                      speechEnabled ? colors.primary : colors.text.secondary
                    }
                  />
                </Pressable>
                <Pressable
                  style={styles.headerButton}
                  onPress={() => setMinimized(true)}
                  accessibilityLabel="Minimize AI Agent"
                  hitSlop={4}
                >
                  <Icon
                    name="minimize"
                    size={20}
                    color={colors.text.secondary}
                  />
                </Pressable>
                <Pressable
                  style={styles.headerButton}
                  onPress={close}
                  accessibilityLabel="Close AI Agent"
                  hitSlop={4}
                >
                  <Icon name="close" size={22} color={colors.text.primary} />
                </Pressable>
              </View>
              <View
                style={[
                  styles.toolbar,
                  {
                    backgroundColor: glassFill(colors.surface.primary),
                    borderBottomColor: glassHairline(colors),
                  },
                ]}
              >
                <Pressable
                  onPress={() => setProviderMenuOpen(value => !value)}
                  disabled={!availableProviders.length}
                  style={[
                    styles.toolbarChip,
                    { backgroundColor: glassFill(colors.surface.secondary) },
                  ]}
                  accessibilityLabel="Select AI provider"
                >
                  <Icon name="psychology" size={15} color={colors.primary} />
                  <Text
                    style={[
                      styles.toolbarChipText,
                      { color: colors.text.primary },
                    ]}
                  >
                    {providerLabels[selectedProvider]}
                  </Text>
                  {availableProviders.length > 1 ? (
                    <Icon
                      name={providerMenuOpen ? 'expand-less' : 'expand-more'}
                      size={16}
                      color={colors.text.secondary}
                    />
                  ) : null}
                </Pressable>
                {personal.allowed ? (
                  <Pressable
                    onPress={() => {
                      void toggleVoice();
                    }}
                    style={[
                      styles.toolbarChip,
                      { backgroundColor: colors.primary },
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: transcribe.listening }}
                  >
                    <Icon
                      name={transcribe.listening ? 'stop' : 'mic'}
                      size={15}
                      color={colors.onPrimary}
                    />
                    <Text
                      style={[styles.toolbarChipText, { color: colors.onPrimary }]}
                    >
                      {transcribe.listening ? words.endTalk : words.talk}
                    </Text>
                  </Pressable>
                ) : null}
                <View style={styles.flex} />
                <Pressable
                  onPress={clear}
                  disabled={isFreshChat || loading}
                  style={[
                    styles.toolbarChip,
                    {
                      backgroundColor: glassFill(colors.surface.secondary),
                      opacity: isFreshChat || loading ? 0.45 : 1,
                    },
                  ]}
                  accessibilityLabel="Clear AI chat"
                >
                  <Icon
                    name="delete-outline"
                    size={15}
                    color={colors.text.secondary}
                  />
                  <Text
                    style={[
                      styles.toolbarChipText,
                      { color: colors.text.secondary },
                    ]}
                  >
                    Clear
                  </Text>
                </Pressable>
              </View>
              {personal.allowed && personal.voice.note === 'voice_gone' ? (
                <Pressable
                  onPress={() => {
                    void clearVoiceNote();
                  }}
                  style={[styles.voiceNote, { backgroundColor: `${colors.primary}1F` }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${words.voiceGone} ${words.ok}`}
                >
                  <Text style={[styles.voiceNoteText, { color: colors.text.primary }]}>
                    {words.voiceGone}
                  </Text>
                  <Text style={[styles.voiceNoteOk, { color: colors.primary }]}>{words.ok}</Text>
                </Pressable>
              ) : null}
              {showSetup ? (
                <AssistantSetup bn={bn} onDone={() => setSetupClosed(true)} />
              ) : null}
              {providerMenuOpen && availableProviders.length > 0 && (
                <View
                  style={[
                    styles.providerMenu,
                    {
                      backgroundColor: glassFill(colors.surface.primary),
                      borderColor: glassHairline(colors),
                    },
                  ]}
                >
                  {availableProviders.map(provider => (
                    <Pressable
                      key={provider}
                      onPress={() => chooseProvider(provider)}
                      style={({ pressed }) => [
                        styles.providerOption,
                        pressed && {
                          backgroundColor: glassFill(colors.surface.secondary),
                        },
                      ]}
                    >
                      <Icon
                        name={
                          selectedProvider === provider
                            ? 'radio-button-checked'
                            : 'radio-button-unchecked'
                        }
                        size={18}
                        color={
                          selectedProvider === provider
                            ? colors.primary
                            : colors.text.tertiary
                        }
                      />
                      <Text
                        style={[
                          styles.providerOptionText,
                          { color: colors.text.primary },
                        ]}
                      >
                        {providerLabels[provider]}
                      </Text>
                      {providerStatus?.models[provider] ? (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.providerModel,
                            { color: colors.text.tertiary },
                          ]}
                        >
                          {String(providerStatus.models[provider])
                            .split('/')
                            .pop()}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              )}
              <FlatList
                ref={listRef}
                style={styles.flex}
                contentContainerStyle={[
                  styles.messages,
                  isFreshChat && styles.messagesEmpty,
                ]}
                data={isFreshChat ? [] : messages}
                keyExtractor={item => item.id}
                renderItem={renderMessage}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                // Long conversations: render near the end, in small batches.
                initialNumToRender={12}
                maxToRenderPerBatch={8}
                windowSize={9}
                onContentSizeChange={() =>
                  listRef.current?.scrollToEnd({ animated: true })
                }
                ListEmptyComponent={renderEmptyState}
              />
              {pendingActions.length > 0 && (
                <View
                  style={[
                    styles.actionTray,
                    {
                      backgroundColor: glassFill(colors.surface.primary),
                      borderTopColor: glassHairline(colors),
                    },
                  ]}
                >
                  <View style={styles.actionTrayHeader}>
                    <Text
                      style={[
                        styles.actionTrayTitle,
                        { color: colors.text.secondary },
                      ]}
                    >
                      {pendingActions.length === 1
                        ? 'Ready to run'
                        : `${pendingActions.length} actions ready`}
                    </Text>
                    <View style={styles.actionTrayButtons}>
                      <Pressable
                        onPress={() => setPendingActions([])}
                        hitSlop={6}
                        accessibilityLabel="Dismiss suggested actions"
                      >
                        <Text
                          style={[
                            styles.actionTrayLink,
                            { color: colors.text.secondary },
                          ]}
                        >
                          Dismiss
                        </Text>
                      </Pressable>
                      {pendingActions.length > 1 ? (
                        <Pressable
                          onPress={() => {
                            void runAllPendingActions();
                          }}
                          disabled={autoActionRunning}
                          hitSlop={6}
                          accessibilityLabel="Run all suggested actions"
                        >
                          <Text
                            style={[
                              styles.actionTrayLink,
                              { color: colors.primary },
                            ]}
                          >
                            Run all
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                  {pendingActions.map((action, index) => (
                    <View
                      key={`${action.id || action.action}-${index}`}
                      style={[
                        styles.actionCard,
                        {
                          backgroundColor: glassFill(colors.surface.secondary),
                          borderColor: glassHairline(colors),
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.actionCardIcon,
                          { backgroundColor: `${colors.primary}1A` },
                        ]}
                      >
                        <Icon name="bolt" size={16} color={colors.primary} />
                      </View>
                      <View style={styles.actionCardBody}>
                        <Text
                          style={[
                            styles.actionCardTitle,
                            { color: colors.text.primary },
                          ]}
                        >
                          {getAgentActionLabel(action.action)}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={[
                            styles.actionCardSubtitle,
                            { color: colors.text.secondary },
                          ]}
                        >
                          {describePendingAction(action)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          void runPendingAction(action);
                        }}
                        disabled={autoActionRunning}
                        style={({ pressed }) => [
                          styles.runButton,
                          {
                            backgroundColor: colors.primary,
                            opacity: autoActionRunning
                              ? 0.5
                              : pressed
                              ? 0.8
                              : 1,
                          },
                        ]}
                        accessibilityLabel={`Run ${getAgentActionLabel(
                          action.action,
                        )}`}
                      >
                        <Icon name="play-arrow" size={16} color="#fff" />
                        <Text style={styles.runText}>Run</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
              {voiceConversation && voiceLanguageMenuOpen && (
                <View
                  style={[
                    styles.voiceLanguageBar,
                    { backgroundColor: glassFill(colors.surface.primary) },
                  ]}
                >
                  <Text
                    style={[
                      styles.voiceLanguageLabel,
                      { color: colors.text.secondary },
                    ]}
                  >
                    Voice
                  </Text>
                  {(['auto', 'bn-BD', 'en-US'] as AgentSpeechLanguage[]).map(
                    option => (
                      <Pressable
                        key={option}
                        onPress={() => {
                          void selectVoiceLanguage(option);
                        }}
                        style={[
                          styles.voiceLanguageOption,
                          {
                            backgroundColor:
                              language === option
                                ? `${colors.primary}20`
                                : colors.surface.secondary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.language,
                            {
                              color:
                                language === option
                                  ? colors.primary
                                  : colors.text.secondary,
                            },
                          ]}
                        >
                          {option === 'bn-BD'
                            ? 'বাংলা'
                            : option === 'en-US'
                            ? 'English'
                            : 'Auto'}
                        </Text>
                      </Pressable>
                    ),
                  )}
                </View>
              )}
              {voiceConversation ? (
                <View
                  style={[
                    styles.voicePanel,
                    {
                      backgroundColor: glassFill(colors.surface.secondary),
                      borderColor: glassHairline(colors),
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      void toggleVoice();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={voicePhase.label}
                    hitSlop={8}
                  >
                    <PulseMic
                      active={transcribe.listening}
                      color={voicePhase.color}
                      icon={voicePhase.icon}
                      busy={voicePhase.busy}
                    />
                  </Pressable>
                  <View style={styles.voicePanelText}>
                    <Text
                      style={[styles.voicePhase, { color: voicePhase.color }]}
                    >
                      {agentTalking && !voicePhase.busy
                        ? spokenBy ||
                          (bn
                          ? 'বলছি…'
                          : 'Speaking…')
                        : voicePhase.label}
                    </Text>
                    <Text
                      numberOfLines={3}
                      style={[
                        styles.voiceTranscript,
                        {
                          color: voiceTranscript
                            ? colors.text.primary
                            : colors.text.tertiary,
                        },
                      ]}
                    >
                      {voiceTranscript || voicePhase.hint}
                    </Text>
                  </View>
                  {voicePhase.busy || agentTalking ? (
                    <Pressable
                      onPress={stopGenerating}
                      style={({ pressed }) => [
                        styles.voiceStop,
                        {
                          backgroundColor: colors.status.error,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={bn ? 'থামান' : 'Stop'}
                      hitSlop={8}
                    >
                      <Icon name="stop" size={20} color="#fff" />
                      <Text style={styles.voiceStopText}>
                        {bn ? 'থামান' : 'Stop'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              <View
                style={[
                  styles.composer,
                  {
                    backgroundColor: glassFill(colors.surface.primary),
                    borderTopColor: glassHairline(colors),
                  },
                ]}
              >
                <Pressable
                  style={[
                    styles.iconButton,
                    {
                      backgroundColor: transcribe.listening
                        ? `${colors.status.error}1F`
                        : colors.surface.secondary,
                    },
                  ]}
                  onPress={toggleVoice}
                  onLongPress={() => setVoiceLanguageMenuOpen(value => !value)}
                  disabled={loading || !transcribe.supported}
                  accessibilityLabel={
                    transcribe.listening
                      ? 'Stop hands-free voice commands'
                      : 'Start hands-free voice commands'
                  }
                >
                  <Icon
                    name={transcribe.listening ? 'mic' : 'mic-none'}
                    size={22}
                    color={
                      transcribe.listening
                        ? colors.status.error
                        : colors.text.secondary
                    }
                  />
                </Pressable>
                <TextInput
                  ref={inputRef}
                  value={input}
                  onChangeText={text => {
                    voiceInputBaseRef.current = text;
                    setInput(text);
                  }}
                  multiline
                  placeholder={
                    settings.language === 'bn'
                      ? 'কিছু জিজ্ঞেস করুন বা একটি কাজ বলুন…'
                      : 'Ask anything or tell me what to do…'
                  }
                  placeholderTextColor={colors.text.tertiary}
                  style={[
                    styles.input,
                    {
                      color: colors.text.primary,
                      backgroundColor: glassFill(colors.surface.secondary),
                      borderColor: glassHairline(colors),
                    },
                  ]}
                  editable={!loading}
                  onSubmitEditing={() => {
                    void send();
                  }}
                  // A multiline input otherwise turns the Send key into a
                  // newline and never submits; keep the keyboard open.
                  submitBehavior="submit"
                  returnKeyType="send"
                />
                {loading || agentTalking || autoActionRunning ? (
                  <Pressable
                    onPress={stopGenerating}
                    style={[
                      styles.send,
                      { backgroundColor: colors.text.primary },
                    ]}
                    accessibilityLabel="Stop"
                  >
                    <Icon
                      name="stop"
                      size={20}
                      color={colors.background.primary}
                    />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => {
                      void send();
                    }}
                    disabled={!input.trim()}
                    style={[
                      styles.send,
                      {
                        backgroundColor: colors.primary,
                        opacity: input.trim() ? 1 : 0.4,
                      },
                    ]}
                    accessibilityLabel="Send"
                  >
                    <Icon name="arrow-upward" size={21} color={colors.onPrimary} />
                  </Pressable>
                )}
              </View>
            </KeyboardAvoidingView>
          </View>
          {report.sheet}
        </Modal>
      )}
      {visible && minimized && (
        <Animated.View
          {...miniPanResponder.panHandlers}
          onLayout={event => {
            const { width, height } = event.nativeEvent.layout;
            miniSize.current = { width, height };
          }}
          style={[
            styles.agentMini,
            {
              transform: miniPosition.getTranslateTransform(),
              // iOS: Liquid Glass pill over the app (see GlassSurface).
              backgroundColor:
                Platform.OS === 'ios' ? 'transparent' : colors.surface.primary,
              borderColor: glassHairline(colors),
            },
          ]}
        >
          {Platform.OS === 'ios' ? (
            <GlassSurface
              variant="chip"
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, styles.agentMiniGlass]}
            />
          ) : null}
          <Pressable
            style={styles.agentMiniContent}
            onPress={restoreAndListen}
            accessibilityRole="button"
            accessibilityLabel="Restore AI Agent"
            hitSlop={4}
          >
            <LinearGradient
              colors={['#0790B0', '#075F78']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.agentMiniOrb}
            >
              {autoActionRunning || loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Icon name="auto-awesome" size={18} color="#fff" />
              )}
            </LinearGradient>
            <View style={styles.agentMiniTextWrap}>
              <Text
                numberOfLines={1}
                style={[styles.agentMiniTitle, { color: colors.text.primary }]}
              >
                AI Agent
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.agentMiniStatus,
                  {
                    color: transcribe.listening
                      ? colors.status.error
                      : autoActionRunning || loading
                      ? colors.primary
                      : colors.text.secondary,
                  },
                ]}
              >
                {autoActionRunning
                  ? runningActionLabel || 'Running…'
                  : loading
                  ? 'Thinking…'
                  : transcribe.listening
                  ? voiceTranscript || 'Listening…'
                  : agentTalking
                  ? spokenBy || 'Speaking…'
                  : 'Tap to open'}
              </Text>
            </View>
          </Pressable>
          <View
            style={[
              styles.agentMiniDivider,
              { backgroundColor: colors.border.primary },
            ]}
          />
          <View style={styles.agentMiniControls}>
            {loading || agentTalking || autoActionRunning ? (
              <Pressable
                style={[
                  styles.agentMiniMic,
                  { backgroundColor: colors.status.error },
                ]}
                onPress={stopGenerating}
                accessibilityLabel="Stop"
                hitSlop={4}
              >
                <Icon name="stop" size={16} color="#fff" />
              </Pressable>
            ) : null}
            <Pressable
              style={[
                styles.agentMiniMic,
                {
                  backgroundColor: transcribe.listening
                    ? `${colors.status.error}24`
                    : `${colors.primary}20`,
                },
              ]}
              onLongPress={() => setVoiceLanguageMenuOpen(value => !value)}
              onPress={toggleVoice}
              accessibilityLabel="Voice input"
              hitSlop={4}
            >
              <Icon
                name={transcribe.listening ? 'mic' : 'mic-none'}
                size={17}
                color={
                  transcribe.listening ? colors.status.error : colors.primary
                }
              />
            </Pressable>
            <Pressable
              style={[
                styles.agentMiniMic,
                {
                  backgroundColor: speechEnabled
                    ? `${colors.primary}20`
                    : colors.surface.secondary,
                },
              ]}
              onPress={() => {
                void toggleSpeech();
              }}
              accessibilityLabel={
                speechEnabled ? 'Turn speaking off' : 'Turn speaking on'
              }
              hitSlop={4}
            >
              <Icon
                name={speechEnabled ? 'volume-up' : 'volume-off'}
                size={17}
                color={speechEnabled ? colors.primary : colors.text.secondary}
              />
            </Pressable>
          </View>
          {voiceLanguageMenuOpen && minimized && (
            <View
              style={[
                styles.agentMiniLanguageMenu,
                {
                  backgroundColor: glassFill(colors.surface.primary),
                  borderColor: glassHairline(colors),
                },
              ]}
            >
              {(['auto', 'bn-BD', 'en-US'] as AgentSpeechLanguage[]).map(
                option => (
                  <Pressable
                    key={`mini-${option}`}
                    onPress={() => {
                      setVoiceLanguageMenuOpen(false);
                      void selectVoiceLanguage(option);
                    }}
                    style={[
                      styles.agentMiniMenuOption,
                      {
                        backgroundColor:
                          language === option
                            ? `${colors.primary}20`
                            : colors.surface.secondary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.language,
                        {
                          color:
                            language === option
                              ? colors.primary
                              : colors.text.secondary,
                        },
                      ]}
                    >
                      {option === 'bn-BD'
                        ? 'বাংলা'
                        : option === 'en-US'
                        ? 'English'
                        : 'Auto'}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
          )}
        </Animated.View>
      )}
    </>
  );
};

/** Large mic badge; the ring breathes while listening or working. */
const PulseMic = ({
  active,
  busy,
  color,
  icon,
}: {
  active: boolean;
  busy: boolean;
  color: string;
  icon: React.ComponentProps<typeof Icon>['name'];
}) => {
  const pulse = React.useRef(new Animated.Value(0)).current;
  const animate = active || busy;
  React.useEffect(() => {
    if (!animate) {
      pulse.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 900,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [animate, pulse]);
  return (
    <View style={styles.pulseWrap}>
      <Animated.View
        style={[
          styles.pulseRing,
          {
            backgroundColor: `${color}33`,
            opacity: pulse.interpolate({
              inputRange: [0, 1],
              outputRange: [0.35, 0.9],
            }),
            transform: [
              {
                scale: pulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.85, 1.12],
                }),
              },
            ],
          },
        ]}
      />
      <View style={[styles.pulseCore, { backgroundColor: color }]}>
        <Icon name={icon} size={26} color="#fff" />
      </View>
    </View>
  );
};

/** Three softly pulsing dots used while the agent is thinking. */
const TypingDots = ({ color }: { color: string }) => {
  const values = React.useRef(
    [0, 1, 2].map(() => new Animated.Value(0.3)),
  ).current;
  React.useEffect(() => {
    const loops = values.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 150),
          Animated.timing(value, {
            toValue: 1,
            duration: 320,
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0.3,
            duration: 320,
            useNativeDriver: true,
          }),
          Animated.delay((2 - index) * 150),
        ]),
      ),
    );
    loops.forEach(loop => loop.start());
    return () => loops.forEach(loop => loop.stop());
  }, [values]);
  return (
    <View style={styles.typingDots} accessibilityLabel="Thinking">
      {values.map((value, index) => (
        <Animated.View
          key={index}
          style={[
            styles.dot,
            {
              backgroundColor: color,
              opacity: value,
              transform: [
                {
                  translateY: value.interpolate({
                    inputRange: [0.3, 1],
                    outputRange: [0, -3],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, marginLeft: 4 },
  heading: { fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 6,
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, flexShrink: 1 },
  voiceNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    margin: 10,
    marginBottom: 0,
    padding: 12,
    borderRadius: 14,
  },
  voiceNoteText: { flex: 1, fontSize: 13 },
  voiceNoteOk: { fontSize: 14, fontWeight: '700' },
  headerButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeButton: {
    height: 30,
    borderRadius: 15,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modeText: { fontSize: 12, fontWeight: '700' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toolbarChip: {
    height: 28,
    borderRadius: 14,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  toolbarChipText: { fontSize: 12, fontWeight: '600' },
  providerMenu: {
    position: 'absolute',
    top: 102,
    left: 12,
    minWidth: 220,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingVertical: 6,
    zIndex: 20,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  providerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  providerOptionText: { fontSize: 14, fontWeight: '600' },
  providerModel: { fontSize: 11, marginLeft: 'auto', maxWidth: 110 },
  language: { fontSize: 12, fontWeight: '700' },
  voiceLanguageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  voiceLanguageLabel: { fontSize: 12, fontWeight: '600', marginRight: 2 },
  voiceLanguageOption: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  voicePanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  voicePanelText: { flex: 1 },
  voiceStop: {
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  voiceStopText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  voicePhase: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  voiceTranscript: { fontSize: 15, lineHeight: 21, marginTop: 3 },
  pulseWrap: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: { position: 'absolute', width: 64, height: 64, borderRadius: 32 },
  pulseCore: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTalk: { alignItems: 'center', marginBottom: 22 },
  heroTalkCircle: {
    width: 108,
    height: 108,
    borderRadius: 54,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  heroTalkLabel: { fontSize: 20, fontWeight: '800', marginTop: 12 },
  heroTalkHint: { fontSize: 13, marginTop: 3 },
  transcriptBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  transcriptText: { flex: 1, fontSize: 13, fontStyle: 'italic' },
  messages: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 16,
  },
  messagesEmpty: { flexGrow: 1, justifyContent: 'center' },
  messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  // Marks where the agent started a new session (a new topic).
  sessionDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
    marginBottom: 12,
    paddingHorizontal: 12,
  },
  sessionDividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  sessionDividerText: { fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  userMessageRow: { justifyContent: 'flex-end' },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  messageColumn: { maxWidth: '86%', flexShrink: 1 },
  userMessageColumn: { alignItems: 'flex-end' },
  bubble: { paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { borderRadius: 20, borderBottomRightRadius: 6 },
  agentBubble: {
    borderRadius: 20,
    borderTopLeftRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  messageText: { fontSize: 15, lineHeight: 22 },
  time: { fontSize: 10, marginTop: 4, marginHorizontal: 6 },
  userTime: { textAlign: 'right' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  runningRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runningText: { fontSize: 13, fontWeight: '600' },
  resultCard: {
    marginTop: 6,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  resultRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  resultIcon: { marginTop: 1 },
  resultBody: { flex: 1 },
  resultLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  resultText: { fontSize: 14, lineHeight: 20 },
  profileChoices: { marginTop: 8, gap: 7 },
  profileChoice: {
    minHeight: 56,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  profileChoiceImage: { width: 38, height: 38, borderRadius: 19 },
  profileChoicePlaceholder: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileChoiceText: { flex: 1 },
  profileChoiceName: { fontSize: 14, fontWeight: '700' },
  profileChoiceUsername: { fontSize: 12, marginTop: 2 },
  profileChoiceAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typingDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  emptyState: { alignItems: 'center', paddingVertical: 12 },
  heroOrb: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  capabilityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    width: '100%',
  },
  capabilityCard: {
    width: '48.5%',
    minHeight: 108,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  capabilityIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  capabilityTitle: { fontSize: 14, fontWeight: '700' },
  capabilityPrompt: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  actionTray: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionTrayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  actionTrayTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  actionTrayButtons: { flexDirection: 'row', gap: 16 },
  actionTrayLink: { fontSize: 13, fontWeight: '700' },
  actionCard: {
    minHeight: 58,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  actionCardIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardBody: { flex: 1 },
  actionCardTitle: { fontSize: 14, fontWeight: '700' },
  actionCardSubtitle: { fontSize: 12, marginTop: 2 },
  runButton: {
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  runText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 15,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agentMiniGlass: {
    borderRadius: 28,
  },
  agentMini: {
    position: 'absolute',
    left: 16,
    top: '50%',
    marginTop: -28,
    maxWidth: 320,
    minHeight: 56,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 8,
    paddingRight: 8,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  agentMiniContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  agentMiniOrb: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agentMiniTextWrap: { flexShrink: 1, minWidth: 64, maxWidth: 120 },
  agentMiniTitle: { fontSize: 13, fontWeight: '700', lineHeight: 17 },
  agentMiniStatus: { fontSize: 11, lineHeight: 14 },
  agentMiniDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginVertical: 4,
  },
  agentMiniControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  agentMiniMic: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agentMiniLanguageMenu: {
    position: 'absolute',
    right: 8,
    top: 62,
    minWidth: 118,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 6,
    gap: 4,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  agentMiniMenuOption: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
});
export default AIAgentModal;
