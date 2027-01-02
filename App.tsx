/**
 * Sample React Native App
 * https://github.com/facebook/react-native
 *
 * @format
 */

import * as React from 'react';
import {
  NavigationContainer,
  useNavigation,
  useRoute,
  getFocusedRouteNameFromRoute,
  useNavigationState,
} from '@react-navigation/native';
import {
  navigationRef,
  markNavigationReady,
} from './src/lib/navigationService';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  StatusBar,
  useColorScheme,
  ActivityIndicator,
  View,
  Alert,
  Platform,
  AppState,
  Text,
  DeviceEventEmitter,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  PaddedEdgesInsetsProvider,
  RealSafeAreaInsetsProvider,
  useAndroidKeyboardHeight,
  useAndroidKeyboardSpace,
  useRealSafeAreaInsets,
} from './src/components/SystemBarsModal';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ProfessionalTabBar from './src/components/ProfessionalTabBar';
import {
  hideTabBarForChat,
  restoreTabBarAfterChat,
  useChatScreenChrome,
} from './src/lib/chatScreenChrome';
import { colors } from './src/theme/colors';
import { AuthProvider, AuthContext } from './src/contexts/AuthContext';
import { ThemeProvider, ThemeContext } from './src/contexts/ThemeContext';
import LoginScreen from './src/screens/LoginScreen';
import AppLock from './src/components/AppLock';
import AccountSwitcher from './src/components/accounts/AccountSwitcher';
import { ADD_ACCOUNT_SCREEN, CREATE_ACCOUNT_SCREEN } from './src/components/accounts/useOpenAccount';
import RegisterScreen from './src/screens/RegisterScreen';
import { Provider as PaperProvider } from 'react-native-paper';
// Firebase removed for Expo compatibility
import Home from './src/screens/Home';
import Message from './src/screens/Message';
import Menu from './src/screens/Menu';
import YouTubeScreen from './src/screens/YouTubeScreen';
import FitnessOnboarding from './src/screens/FitnessOnboarding';
import FitnessDashboard from './src/screens/FitnessDashboard';
import FitnessMeal from './src/screens/FitnessMeal';
import FitnessConfirmation from './src/screens/FitnessConfirmation';
import FitnessWeight from './src/screens/FitnessWeight';
import FitnessProgress from './src/screens/FitnessProgress';
import FitnessReminders from './src/screens/FitnessReminders';
import FitnessCoach from './src/screens/FitnessCoach';
import FitnessRecommendations from './src/screens/FitnessRecommendations';
import FitnessWorkout from './src/screens/FitnessWorkout';
import {
  RecoveryCheckIn,
  RecoveryCoach,
  RecoveryHelp,
  RecoveryHome,
  RecoveryLapse,
  RecoveryOnboarding,
  RecoveryPlan,
  RecoveryProgress,
  RecoverySettings,
  RecoverySos,
} from './src/screens/RecoveryScreens';
import Settings from './src/screens/Settings';
import MyProfile from './src/screens/MyProfile';
import Connects from './src/screens/Connects';
// Redux Provider and store
import { Provider, useSelector, useDispatch } from 'react-redux';
import store, { RootState, AppDispatch } from './src/store';
// Profile data hook
import { useProfileData } from './src/hooks/useProfileData';
import usePresenceSync from './src/hooks/usePresenceSync';
import SingleMessage from './src/screens/SingleMessage';
import SharedMediaScreen from './src/screens/SharedMediaScreen';
import SharedPhotoScreen from './src/screens/SharedPhotoScreen';
import ConnectProfile from './src/screens/ConnectProfile';
import Videos from './src/screens/Videos';
import SinglePost from './src/screens/SinglePost';
import SingleWatch from './src/screens/SingleWatch';
import EditPost from './src/screens/EditPost';
import AudioCall from './src/components/AudioCall';
import VideoCall from './src/components/VideoCall';
import ScreenShareRequests from './src/components/ScreenShareRequests';
import WalkieTalkie from './src/components/WalkieTalkie';
import LanHost from './src/components/lan/LanHost';
import { lan } from './src/lib/lan/service';
import { savedChatList } from './src/lib/recentChats';
import ConnectShareHost from './src/components/connectShare/ConnectShareHost';
import NearbyPeopleHost from './src/components/nearby/NearbyPeopleHost';
// Loaded on first use: it pulls in Skia, which must not run during app start.
import { getCameraScreen } from './src/screens/LazyCameraScreen';
import GalleryScreen from './src/screens/GalleryScreen';
import GalleryPreview from './src/screens/GalleryPreview';
// Socket context
import { SocketProvider, useSocket } from './src/contexts/SocketContext';
import { ToastProvider, useToast } from './src/contexts/ToastContext';
import {
  UserToastProvider,
  useUserToast,
} from './src/contexts/UserToastContext';
import { ModernToastProvider } from './src/contexts/ModernToastContext';
import { SettingsProvider, useSettings } from './src/contexts/SettingsContext';
import { LudoGameProvider, useLudoGame } from './src/contexts/LudoGameContext';
import {
  ChessGameProvider,
  useChessGame,
} from './src/contexts/ChessGameContext';
import {
  CarromGameProvider,
  useCarromGame,
} from './src/contexts/CarromGameContext';
import { ParlorGameProvider, useParlorGame } from './src/contexts/ParlorGameContext';
import { GAMES, GAME_IDS, gameRoute } from './src/lib/games';
import { isGameMessage } from './src/lib/gameMessage';
import { getActiveChat } from './src/lib/activeChat';
import { THEME as GAME_COLORS } from './src/lib/ludo/constants';
import ErrorBoundary from './src/components/ErrorBoundary';
import LoadingScreen from './src/components/LoadingScreen';
import FacebookHeader from './src/components/FacebookHeader';
import { GlassAlertHost, withGlassBlur } from './src/components/glass';
import { getHeaderPage } from './src/components/header/headerPages';
import AIAgentModal from './src/components/AIAgentModal';
import { onOpenAiAgent } from './src/lib/aiAgentEvents';
import { type AgentSpeechLanguage } from './src/services/agentSpeechService';
import { HeaderVisibilityProvider, useHeaderVisibility } from './src/contexts/HeaderVisibilityContext';
import { CallMinimizeProvider } from './src/contexts/CallMinimizeContext';
import MinimizedCallBar from './src/components/MinimizedCallBar';
import { WatchPipProvider } from './src/contexts/WatchPipContext';
import { FeatureFlagProvider } from './src/contexts/FeatureFlagContext';
import PaymentInstructionsScreen from './src/screens/PaymentInstructionsScreen';
import PaymentSubmissionScreen from './src/screens/PaymentSubmissionScreen';
import PaymentPendingConfirmationScreen from './src/screens/PaymentPendingConfirmationScreen';
import WatchPipPlayer from './src/components/watch/WatchPipPlayer';
import TopNavigationProgress, {
  TopNavigationProgressRef,
} from './src/components/TopNavigationProgress';
import SwipeTabsOverlay from './src/components/SwipeTabsOverlay';
import PermissionsInitializer from './src/components/PermissionsInitializer';
import ExpoGoFallback from './src/components/ExpoGoFallback';
import { isAndroidExpoGo } from './src/lib/expoGo';
import { isCallBusy } from './src/lib/callSession';
import { applyStayConnected, isIosWithoutPush, setBackgroundKeepAliveInCall } from './src/lib/iosBackground';
import { startIosCallPushes } from './src/lib/iosCallScreen';
import { presentIosMessageNotification } from './src/lib/iosMessageNotifications';
import { useAppLockShown } from './src/lib/appLockState';
import {
  assistantRequestFor,
  setAssistantWidgetLanguage,
  useAssistantLaunch,
  type AssistantLaunch,
  type AssistantRequest,
} from './src/lib/assistantWidget';
import { useAppLinks } from './src/lib/appLinks';
import { openWidgetScreen } from './src/lib/widgetScreens';
import { useWidgetSync } from './src/lib/widgetSync';

import { ensureSpeakMessageListener } from './src/lib/speakMessagePlayback';
import { addNotifications } from './src/reducers/notificationReducer';
import {
  addNewMessage,
  applyRelationship,
  clearConversation,
  editChatMessage,
  fetchChatList,
  restoreChatList,
  removeConversation,
  updateUnreadMessageCount,
} from './src/reducers/chatReducer';
import { forgetStoredMessages } from './src/lib/chatRowActions';
import {
  setConnectOnline,
  setConnectOffline,
  setConnectLastSeen,
} from './src/reducers/presenceReducer';
import api, { connectAPI, userAPI } from './src/lib/api';
import ConnectCacheManager, {
  CONNECT_CACHE_EVENT,
} from './src/utils/connectCacheManager';
import FloatingButton from './src/components/FloatingButton';
// Background services removed for Expo compatibility
import UpdateModal from './src/components/UpdateModal';
import ShareTargetSheet from './src/components/ShareTargetSheet';
import { useAutoUpdate } from './src/hooks/useAutoUpdate';
import { initServerUrl } from './src/lib/serverUrl';
import { PLAY_STORE } from './src/config/store';
import { usesLiveServer } from './src/lib/config';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const ExpoGoSafeNotificationSetup = React.memo(() => {
  const [Setup, setSetup] = React.useState<React.ComponentType | null>(null);

  React.useEffect(() => {
    if (isAndroidExpoGo()) return;
    import('./src/components/NotificationSetup').then(module => {
      setSetup(() => module.default);
    });
  }, []);

  return Setup ? <Setup /> : null;
});

// Stack navigator for Message tab
function MessageStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen
        name="MessageList"
        component={Message}
        options={{
          headerShown: false,
          contentStyle: { flex: 1 },
        }}
      />
      <Stack.Screen
        name="SingleMessage"
        component={SingleMessage}
        options={{
          headerShown: false,
          contentStyle: { flex: 1, height: '100%' },
        }}
        listeners={({ navigation }) => ({
          transitionStart: e => {
            if (!e.data.closing) hideTabBarForChat(navigation);
          },
          beforeRemove: () => restoreTabBarAfterChat(navigation),
        })}
      />
      <Stack.Screen name="SharedMedia" component={SharedMediaScreen} />
      <Stack.Screen
        name="SharedPhoto"
        component={SharedPhotoScreen}
        options={{ animation: 'fade' }}
      />
      <Stack.Screen name="ConnectProfile" component={ConnectProfile} />
      <Stack.Screen name="SinglePost" component={SinglePost} />
      <Stack.Screen name="EditPost" component={EditPost} />
      <Stack.Screen name="SingleWatch" component={SingleWatch} />
      {/* Video calling screens removed for Expo compatibility */}
    </Stack.Navigator>
  );
}

// Pages the header blurs on Android as they scroll under it. Pages that play
// video (profiles, the Videos tab) keep the solid header there.
const HomeFeed = withGlassBlur('Home', Home);
const HomePost = withGlassBlur('Home', SinglePost);
const ConnectsList = withGlassBlur('Connects', Connects);
const ConnectsPost = withGlassBlur('Connects', SinglePost);

// Stack navigator for Home tab
function HomeStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="HomeMain" component={HomeFeed} />
      <Stack.Screen name="SinglePost" component={HomePost} />
      <Stack.Screen name="SingleWatch" component={SingleWatch} />
      <Stack.Screen name="EditPost" component={EditPost} />
      <Stack.Screen name="ConnectProfile" component={ConnectProfile} />
      <Stack.Screen name="Camera" getComponent={getCameraScreen} />
      <Stack.Screen name="Gallery" component={GalleryScreen} />
      <Stack.Screen name="GalleryPreview" component={GalleryPreview} />
    </Stack.Navigator>
  );
}

// Stack navigator for Videos tab
function VideosStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="VideosMain" component={Videos} />
      <Stack.Screen name="SingleVideo" component={SingleWatch} />
      <Stack.Screen name="SingleWatch" component={SingleWatch} />
      <Stack.Screen name="SinglePost" component={SinglePost} />
      <Stack.Screen name="EditPost" component={EditPost} />
      <Stack.Screen name="ConnectProfile" component={ConnectProfile} />
    </Stack.Navigator>
  );
}

// Stack navigator for Connects tab
function ConnectsStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="ConnectsMain" component={ConnectsList} />
      <Stack.Screen name="ConnectProfile" component={ConnectProfile} />
      <Stack.Screen name="SinglePost" component={ConnectsPost} />
      <Stack.Screen name="EditPost" component={EditPost} />
      <Stack.Screen name="SingleWatch" component={SingleWatch} />
    </Stack.Navigator>
  );
}

// Safe dynamic import wrapper for screens that might fail to load
const SafeScreen = React.memo(
  ({
    screenName,
    navigation,
    route,
    ...rest
  }: { screenName: string; navigation: any; route?: any } & Record<
    string,
    any
  >) => {
    const [ScreenComponent, setScreenComponent] =
      React.useState<React.ComponentType<any> | null>(null);
    const [error, setError] = React.useState<string | null>(null);

    React.useEffect(() => {
      const loadScreen = async () => {
        try {
          let component;
          switch (screenName) {
            case 'VideoLibrary':
              component = await import('./src/screens/VideoLibraryScreen');
              break;
            case 'Downloads':
              component = await import('./src/screens/DownloadsScreen');
              break;
            case 'MediaPlayer':
              component = await import('./src/screens/MediaPlayer');
              break;
            case 'Facebook':
              component = await import('./src/screens/FacebookScreen');
              break;
            case 'YouTube':
              component = await import('./src/screens/YouTubeScreen');
              break;
            case 'VpnBrowser':
              component = await import('./src/screens/VpnBrowserScreen');
              break;
            case 'PrivateBrowser':
              component = await import('./src/screens/PrivateBrowserScreen');
              break;
            case 'Cricbuzz':
              component = await import('./src/screens/CricbuzzScreen');
              break;
            case 'GoogleMaps':
              component = await import('./src/screens/GoogleMapsScreen');
              break;
            case 'GoogleContacts':
              component = await import('./src/screens/GoogleContactsScreen');
              break;
            case 'GoogleMail':
              component = await import('./src/screens/GoogleMailScreen');
              break;
            case 'GoogleCalendar':
              component = await import('./src/screens/GoogleCalendarScreen');
              break;
            case 'GoogleDrive':
              component = await import('./src/screens/GoogleDriveScreen');
              break;
            case 'GooglePhotos':
              component = await import('./src/screens/GooglePhotosScreen');
              break;
            case 'QuickAppWeb':
              component = await import('./src/screens/QuickAppWebScreen');
              break;
            default:
              throw new Error(`Unknown screen: ${screenName}`);
          }
          setScreenComponent(() => component.default);
        } catch (err) {
          console.error(`Failed to load screen ${screenName}:`, err);
          setError(screenName);
        }
      };

      loadScreen();
    }, [screenName]);

    if (error) {
      return (
        <ExpoGoFallback
          featureName={error}
          onGoBack={() => navigation?.goBack()}
        />
      );
    }

    if (!ScreenComponent) {
      return (
        <View
          style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}
        >
          <Text style={{ color: '#666' }}>Loading...</Text>
        </View>
      );
    }

    return <ScreenComponent navigation={navigation} route={route} {...rest} />;
  },
);

// The screens below with `getComponent` are loaded when first opened. They
// used to be imported at the top of this file, so all of them (the games, Wallet,
// the health screens and the tools: tens of thousands of lines) were run before the
// first frame of every start.
function MenuStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MenuHome" component={Menu} />
      <Stack.Screen name="LudoGame" getComponent={() => require('./src/screens/LudoGameScreen').default} />
      <Stack.Screen name="ChessGame" getComponent={() => require('./src/screens/ChessGameScreen').default} />
      <Stack.Screen name="CarromGame" getComponent={() => require('./src/screens/CarromGameScreen').default} />
      <Stack.Screen name="ChorPoliceGame" getComponent={() => require('./src/screens/ChorPoliceGameScreen').default} />
      <Stack.Screen name="CallBreakGame" getComponent={() => require('./src/screens/CallBreakGameScreen').default} />
      <Stack.Screen name="PoolGame" getComponent={() => require('./src/screens/PoolGameScreen').default} />
      <Stack.Screen name="MyProfile" component={MyProfile} />
      <Stack.Screen name="SinglePost" component={SinglePost} />
      <Stack.Screen name="EditPost" component={EditPost} />
      <Stack.Screen name="ConnectProfile" component={ConnectProfile} />
      <Stack.Screen name="SingleWatch" component={SingleWatch} />
      <Stack.Screen name="Settings" component={Settings} />
      <Stack.Screen name="About" getComponent={() => require('./src/screens/AboutScreen').default} />
      <Stack.Screen name="EmotionDetector" getComponent={() => require('./src/screens/EmotionDetectorScreen').default} />
      <Stack.Screen name="HeartRate" getComponent={() => require('./src/screens/HeartRateScreen').default} />
      <Stack.Screen name="WalkieTalkie" getComponent={() => require('./src/screens/WalkieTalkieScreen').default} />
      <Stack.Screen name="ConnectShare" getComponent={() => require('./src/screens/ConnectShareScreen').default} />
      <Stack.Screen name="CallRecordings" getComponent={() => require('./src/screens/CallRecordingsScreen').default} />
      <Stack.Screen name="BloodPressure" getComponent={() => require('./src/screens/BloodPressureScreen').default} />
      <Stack.Screen name="AdBlocker" getComponent={() => require('./src/screens/AdBlockerScreen').default} />
      <Stack.Screen name="Tasks" getComponent={() => require('./src/screens/Tasks').default} />
      <Stack.Screen name="Notes" getComponent={() => require('./src/screens/Notes').default} />
      <Stack.Screen name="FocusTimer" getComponent={() => require('./src/screens/tools/FocusTimer').default} />
      <Stack.Screen name="Flashcards" getComponent={() => require('./src/screens/tools/Flashcards').default} />
      <Stack.Screen name="MyCalendar" getComponent={() => require('./src/screens/tools/CalendarScreen').default} />
      <Stack.Screen name="Habits" getComponent={() => require('./src/screens/tools/Habits').default} />
      <Stack.Screen name="FitnessOnboarding" component={FitnessOnboarding} />
      <Stack.Screen name="FitnessDashboard" component={FitnessDashboard} />
      <Stack.Screen name="FitnessMeal" component={FitnessMeal} />
      <Stack.Screen
        name="FitnessConfirmation"
        component={FitnessConfirmation}
      />
      <Stack.Screen name="FitnessWeight" component={FitnessWeight} />
      <Stack.Screen name="FitnessWorkout" component={FitnessWorkout} />
      <Stack.Screen name="FitnessProgress" component={FitnessProgress} />
      <Stack.Screen name="FitnessReminders" component={FitnessReminders} />
      <Stack.Screen name="FitnessCoach" component={FitnessCoach} />
      <Stack.Screen
        name="FitnessRecommendations"
        component={FitnessRecommendations}
      />
      <Stack.Screen name="RecoveryHome" component={RecoveryHome} />
      <Stack.Screen name="RecoveryOnboarding" component={RecoveryOnboarding} />
      <Stack.Screen name="RecoverySos" component={RecoverySos} />
      <Stack.Screen name="RecoveryCoach" component={RecoveryCoach} />
      <Stack.Screen name="RecoveryCheckIn" component={RecoveryCheckIn} />
      <Stack.Screen name="RecoveryLapse" component={RecoveryLapse} />
      <Stack.Screen name="RecoveryHelp" component={RecoveryHelp} />
      <Stack.Screen name="RecoveryPlan" component={RecoveryPlan} />
      <Stack.Screen name="RecoveryProgress" component={RecoveryProgress} />
      <Stack.Screen name="RecoverySettings" component={RecoverySettings} />
      <Stack.Screen
        name="PaymentInstructions"
        component={PaymentInstructionsScreen}
      />
      <Stack.Screen
        name="PaymentSubmission"
        component={PaymentSubmissionScreen}
      />
      <Stack.Screen
        name="PaymentPendingConfirmation"
        component={PaymentPendingConfirmationScreen}
      />
      <Stack.Screen name="Wallet" getComponent={() => require('./src/screens/WalletScreen').default} />
      <Stack.Screen name="Subscriptions" getComponent={() => require('./src/screens/SubscriptionScreen').default} />
      <Stack.Screen name="VideoLibrary">
        {props => <SafeScreen {...props} screenName="VideoLibrary" />}
      </Stack.Screen>
      <Stack.Screen name="Downloads">
        {props => <SafeScreen {...props} screenName="Downloads" />}
      </Stack.Screen>
      <Stack.Screen name="MediaPlayer">
        {props => <SafeScreen {...props} screenName="MediaPlayer" />}
      </Stack.Screen>
      <Stack.Screen name="Facebook">
        {props => <SafeScreen {...props} screenName="Facebook" />}
      </Stack.Screen>
      <Stack.Screen name="YouTube" component={YouTubeScreen} />
      <Stack.Screen name="VpnBrowser">
        {props => <SafeScreen {...props} screenName="VpnBrowser" />}
      </Stack.Screen>
      <Stack.Screen name="PrivateBrowser">
        {props => <SafeScreen {...props} screenName="PrivateBrowser" />}
      </Stack.Screen>
      <Stack.Screen name="Cricbuzz">
        {props => <SafeScreen {...props} screenName="Cricbuzz" />}
      </Stack.Screen>
      <Stack.Screen name="GoogleMaps">
        {props => <SafeScreen {...props} screenName="GoogleMaps" />}
      </Stack.Screen>
      <Stack.Screen name="GoogleContacts">
        {props => <SafeScreen {...props} screenName="GoogleContacts" />}
      </Stack.Screen>
      <Stack.Screen name="GoogleMail">
        {props => <SafeScreen {...props} screenName="GoogleMail" />}
      </Stack.Screen>
      <Stack.Screen name="GoogleCalendar">
        {props => <SafeScreen {...props} screenName="GoogleCalendar" />}
      </Stack.Screen>
      <Stack.Screen name="GoogleDrive">
        {props => <SafeScreen {...props} screenName="GoogleDrive" />}
      </Stack.Screen>
      <Stack.Screen name="GooglePhotos">
        {props => <SafeScreen {...props} screenName="GooglePhotos" />}
      </Stack.Screen>
      <Stack.Screen name="QuickAppWeb">
        {props => <SafeScreen {...props} screenName="QuickAppWeb" />}
      </Stack.Screen>
    </Stack.Navigator>
  );
}

// Tab bar component that checks for Ludo game state
function getDeepestRouteName(state: any): string {
  let current = state;
  let name = '';
  while (
    current?.routes &&
    typeof current.index === 'number' &&
    current.routes[current.index]
  ) {
    name = current.routes[current.index].name;
    current = current.routes[current.index].state;
  }
  return name;
}

function getActiveRouteIdentity(state: any): string {
  const routeKeys: string[] = [];
  let current = state;

  while (
    current?.routes &&
    typeof current.index === 'number' &&
    current.routes[current.index]
  ) {
    const route = current.routes[current.index];
    routeKeys.push(route.key || route.name);
    current = route.state;
  }

  return routeKeys.join('/');
}

// Full-screen forms without header or tab bar.
const AUTH_SCREENS = new Set(['Login', 'Register', ADD_ACCOUNT_SCREEN, CREATE_ACCOUNT_SCREEN]);
// A chat and what opens over it: full screen, without the tab bar
const CHAT_SCREENS = new Set(['SingleMessage', 'SharedMedia', 'SharedPhoto']);
const GAME_SCREENS = new Set<string>(Object.values(GAMES).map((game) => game.screen));

function TabBarWithLudoCheck(props: any) {
  const { isLudoGameActive } = useLudoGame();
  const { isChessGameActive } = useChessGame();
  const { isCarromGameActive } = useCarromGame();
  const { isParlorGameActive } = useParlorGame();
  const unreadMessageCount = useSelector(
    (state: RootState) => state.chat.unreadMessageCount,
  );
  const myProfile = useSelector((state: RootState) => state.profile);
  const [connectRequestCount, setConnectRequestCount] = React.useState(0);
  const chatScreenActive = useChatScreenChrome();
  // The shell lifts everything above the Android keyboard; keep the tab bar
  // out of that space so it doesn't ride on top of the keyboard.
  const androidKeyboardOpen = useAndroidKeyboardHeight() > 0;

  // Scrolling down slides the bars away; another page starts with them back.
  const { show: showBars } = useHeaderVisibility();
  const routeIdentity = getActiveRouteIdentity(props.state);
  React.useEffect(() => showBars(), [routeIdentity, showBars]);

  React.useEffect(() => {
    let mounted = true;
    const profileId = myProfile?._id;

    if (!profileId) {
      setConnectRequestCount(0);
      return () => {
        mounted = false;
      };
    }

    const updateFromCache = async () => {
      const cachedRequests = await ConnectCacheManager.getCached(
        profileId,
        'requests',
      );
      if (mounted && cachedRequests) {
        setConnectRequestCount(cachedRequests.length);
      }
    };

    const refreshRequestCount = async () => {
      try {
        const response = await connectAPI.getConnectRequest(profileId);
        if (mounted) {
          setConnectRequestCount(
            Array.isArray(response.data) ? response.data.length : 0,
          );
        }
        await ConnectCacheManager.setCached(
          profileId,
          'requests',
          response.data,
        );
      } catch (error) {
        console.error('Error fetching connect request count:', error);
      }
    };

    const subscription = DeviceEventEmitter.addListener(
      CONNECT_CACHE_EVENT,
      (event: any) => {
        if (
          mounted &&
          String(event?.profileId) === String(profileId) &&
          event?.list === 'requests'
        ) {
          setConnectRequestCount(
            Array.isArray(event.items) ? event.items.length : 0,
          );
        }
      },
    );
    updateFromCache()
      .catch(error => {
        console.error('Error reading connect request cache:', error);
      })
      .then(refreshRequestCount);

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [myProfile?._id]);

  // Debug navigation state
  React.useEffect(() => {
    console.log(
      '🚀 TabBarWithLudoCheck - User state:',
      props.user ? 'Logged in' : 'Not logged in',
    );
    console.log('🚀 TabBarWithLudoCheck - Ludo game active:', isLudoGameActive);
  }, [props.user, isLudoGameActive]);

  // Hide tab bar while a game is active
  if (isLudoGameActive || isChessGameActive || isCarromGameActive || isParlorGameActive || androidKeyboardOpen) {
    return null;
  }

  const routeName =
    getDeepestRouteName(props.state) ||
    getFocusedRouteNameFromRoute(props.state.routes[props.state.index]) ||
    '';

  // Hide tab bar for specific screens
  if (
    chatScreenActive ||
    AUTH_SCREENS.has(routeName) ||
    GAME_SCREENS.has(routeName) ||
    CHAT_SCREENS.has(routeName) ||
    routeName === 'SinglePost' ||
    routeName === 'SingleVideo' ||
    routeName === 'SingleWatch' ||
    routeName === 'EditPost' ||
    routeName === 'FitnessOnboarding' ||
    routeName === 'FitnessDashboard' ||
    routeName === 'FitnessMeal' ||
    routeName === 'FitnessConfirmation' ||
    routeName === 'FitnessWeight' ||
    routeName === 'FitnessProgress' ||
    routeName === 'FitnessReminders' ||
    routeName === 'FitnessCoach' ||
    routeName === 'FitnessRecommendations' ||
    routeName === 'FitnessWorkout' ||
    routeName.startsWith('Recovery') ||
    routeName === 'Camera' ||
    routeName === 'MediaPlayer' ||
    routeName === 'Facebook' ||
    routeName === 'YouTube' ||
    routeName === 'VpnBrowser' ||
    routeName === 'PrivateBrowser' ||
    routeName === 'Cricbuzz' ||
    routeName === 'GoogleMaps' ||
    routeName === 'GoogleContacts' ||
    routeName === 'GoogleMail' ||
    routeName === 'GoogleCalendar' ||
    routeName === 'GoogleDrive' ||
    routeName === 'GooglePhotos' ||
    routeName === 'QuickAppWeb'
  ) {
    return null;
  }

  const tabs = props.user
    ? [
        // Same tabs and icons as the web mobile bottom bar (MobileBottomNav)
        {
          name: 'Home',
          icon: 'home-alt',
          label: 'Home',
          component: HomeStack,
          color: '#4CAF50',
          haptic: false,
          iconSet: 'fapro',
        },
        {
          name: 'Connects',
          icon: 'user-friends',
          label: 'Connects',
          component: ConnectsStack,
          color: '#2196F3',
          haptic: false,
          iconSet: 'fapro',
          badge: connectRequestCount,
        },
        {
          name: 'Videos',
          icon: 'play-circle',
          label: 'Videos',
          component: VideosStack,
          color: '#FF9800',
          haptic: false,
          iconSet: 'fapro',
        },
        {
          name: 'Message',
          icon: 'comment-alt-lines',
          label: 'Message',
          component: MessageStack,
          color: '#9C27B0',
          haptic: false,
          iconSet: 'fapro',
          badge: unreadMessageCount,
        },
        {
          name: 'Menu',
          icon: 'bars',
          label: 'Menu',
          component: MenuStack,
          color: '#607D8B',
          haptic: false,
          iconSet: 'fapro',
        },
      ]
    : [
        {
          name: 'Login',
          icon: 'login',
          label: 'Login',
          component: LoginScreen,
          color: '#4CAF50',
          iconSet: 'material',
        },
        {
          name: 'Register',
          icon: 'person-add',
          label: 'Register',
          component: RegisterScreen,
          color: '#2196F3',
          iconSet: 'material',
        },
        {
          name: 'Menu',
          icon: 'bars',
          label: 'Menu',
          component: MenuStack,
          color: '#607D8B',
          haptic: false,
          iconSet: 'fapro',
        },
      ];
  return <ProfessionalTabBar {...props} tabs={tabs} />;
}

// The games are dark in both themes. The strips behind the status bar and the
// navigation bar follow them, or the light theme leaves white icons on white.
const DarkPageContext = React.createContext(false);

// Navigation container wrapper with a global top progress bar
function AppWithTopProgress() {
  const progressRef = React.useRef<TopNavigationProgressRef>(null);
  const readyRef = React.useRef(false);
  const activeRouteIdentityRef = React.useRef('');
  const themeContext = React.useContext(ThemeContext);

  const [onDarkPage, setOnDarkPage] = React.useState(false);

  const applyStatusBarDefaults = React.useCallback(() => {
    try {
      const darkPage = GAME_SCREENS.has(
        getDeepestRouteName(navigationRef.getRootState()),
      );
      setOnDarkPage(darkPage);
      const isDark = themeContext?.isDarkMode || darkPage;
      const bg = themeContext?.colors?.background?.primary || '#000000';
      StatusBar.setBarStyle(isDark ? 'light-content' : 'dark-content');
    } catch (e) {}
  }, [themeContext?.isDarkMode, themeContext?.colors?.background?.primary]);

  const handleMenuNavigation = (screenName: string, params?: any) => {
    try {
      (navigationRef.current as any)?.navigate(screenName, params);
    } catch (e) {
      console.warn('Navigation error', e);
    }
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        readyRef.current = true;
        activeRouteIdentityRef.current = getActiveRouteIdentity(
          navigationRef.getRootState(),
        );
        applyStatusBarDefaults();
        markNavigationReady();
      }}
      onStateChange={state => {
        const nextRouteIdentity = getActiveRouteIdentity(state);
        const routeChanged =
          nextRouteIdentity !== activeRouteIdentityRef.current;
        activeRouteIdentityRef.current = nextRouteIdentity;

        if (readyRef.current && routeChanged) {
          progressRef.current?.trigger();
        }
        // Enforce consistent, non-translucent status bar on every navigation change
        applyStatusBarDefaults();
      }}
    >
      <View style={{ flex: 1 }}>
        <TopNavigationProgress ref={progressRef} />
        <DarkPageContext.Provider value={onDarkPage}>
          <AppContent />
        </DarkPageContext.Provider>
        <AccountSwitcher />
        <AppLock />
        {/* <SwipeTabsOverlay navigationRef={navigationRef} />
        <FloatingButton
          onPress={() => {
            console.log('Floating button pressed directly');
          }}
          menuOptions={[
            {
              id: 'home',
              icon: 'home',
              label: 'Home',
              onPress: () => handleMenuNavigation('Home'),
              color: '#4CAF50',
            },
            {
              id: 'message',
              icon: 'message',
              label: 'Messages',
              onPress: () => handleMenuNavigation('Message'),
              color: '#2196F3',
            },
            {
              id: 'camera',
              icon: 'camera-alt',
              label: 'Camera',
              onPress: () => handleMenuNavigation('Videos'),
              color: '#FF9800',
            },
            {
              id: 'profile',
              icon: 'person',
              label: 'Profile',
              onPress: () => handleMenuNavigation('Menu', { screen: 'MyProfile' }),
              color: '#9C27B0',
            },
            {
              id: 'overlay',
              icon: 'open-in-new',
              label: 'System Overlay',
              onPress: async () => {
                try {
                  const granted = await ensureOverlayPermission();
                  if (granted) {
                    await startSystemOverlay();
                  }
                } catch (e) {
                  console.warn('Overlay error', e);
                }
              },
              color: '#FF5722',
            },
          ]}
        /> */}
      </View>
    </NavigationContainer>
  );
}
async function requestLocationPermission() {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      console.log('✅ Location permission granted');
    } else {
      console.log('❌ Location permission denied');
    }
  } catch (err) {
    console.warn('Error requesting location permission:', err);
  }
}

// Component to handle profile data fetching
function AppContent() {
  const { connect, isConnected, emit, on, off } = useSocket();
  // Only the id is used here. With the whole profile selected, every profile
  // update re-rendered the navigator, each tab's header and the call hosts.
  const myProfileId = useSelector(
    (state: RootState) => (state as any).profile?._id,
  ) as string | undefined;
  const myProfile = React.useMemo(() => ({ _id: myProfileId as any }), [myProfileId]);
  const { showMessageToast, showNotificationToast } = useUserToast();
  const { showInfo } = useToast();
  const navigation = useNavigation();
  const themeContext = React.useContext(ThemeContext);
  const [activeIncomingCall, setActiveIncomingCall] = React.useState<{
    callerId: string;
    channelName: string;
    isAudio: boolean;
  } | null>(null);
  // Keep latest active incoming call in a ref to avoid stale closures in event handlers
  const activeIncomingCallRef = React.useRef<{
    callerId: string;
    channelName: string;
    isAudio: boolean;
  } | null>(null);
  React.useEffect(() => {
    activeIncomingCallRef.current = activeIncomingCall;
  }, [activeIncomingCall]);
  const incomingCallTimeoutRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const currentScreenRef = React.useRef<string>('');
  const callEndDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const isCallEndingRef = React.useRef<boolean>(false);
  // After a call ends or is accepted, ignore any incoming-call events briefly to avoid ghost navigations
  const ignoreIncomingCallsUntilRef = React.useRef<number>(0);
  const dispatch = useDispatch<AppDispatch>();
  // Realtime online/offline status of connects + this device's foreground state.
  usePresenceSync(myProfile?._id, isConnected);

  // iPhone app installed with Sideloadly: keep running in the background while
  // someone is signed in, so messages and calls still arrive (Settings ›
  // Notifications › Stay connected in the background).
  React.useEffect(() => {
    applyStayConnected(!!myProfile?._id).catch(() => {});
  }, [myProfile?._id]);
  // iPhone app with Apple push: a call that arrived as a call push, perhaps
  // while the app was closed, is taken over from the iPhone's call screen.
  React.useEffect(() => {
    startIosCallPushes();
  }, []);
  React.useEffect(() => {
    if (!isIosWithoutPush()) return;
    const sub = DeviceEventEmitter.addListener('communication-session-active', (busy: boolean) =>
      setBackgroundKeepAliveInCall(!!busy),
    );
    return () => sub.remove();
  }, []);
  const appUpdate = useAutoUpdate();

  React.useEffect(() => {
    ensureSpeakMessageListener();
  }, []);

  React.useEffect(() => {
    // Use navigation state to get current route
    const unsubscribe = navigation.addListener('state', () => {
      const currentRoute =
        navigation.getState()?.routes[navigation.getState()?.index || 0];
      const screenName = currentRoute?.name || '';
      // A ref, not state: nothing shown depends on it, and state here
      // re-rendered the whole app on every tab change.
      currentScreenRef.current = screenName;
    });

    return unsubscribe;
  }, [navigation]);

  // Stop background service when app is closed/terminated
  React.useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      async nextAppState => {
        if (nextAppState === 'inactive' || nextAppState === 'background') {
          // App is going to background - keep service running for notifications
          console.log('📱 App moved to background, keeping service running');
        } else if (nextAppState === 'active') {
          // App is active - service can continue running
          console.log('📱 App is active');
        }
      },
    );

    // Cleanup: Stop background service when component unmounts (app is closed)
    return () => {
      subscription.remove();
      console.log('🛑 App closing, stopping background service...');
      // Background services removed for Expo compatibility
    };
  }, []);

  // Note: Notification events are now handled by the NotificationSetup component
  // to avoid duplicate listeners

  // Connect to socket when profile id becomes available; avoid depending on isConnected to prevent loops
  React.useEffect(() => {
    if (!myProfile?._id) {
      console.log('⏸️ Socket connection skipped: profile ID not available');
      return;
    }
    console.log(
      '🔌 Attempting socket connection with profile ID:',
      myProfile._id,
    );
    connect(myProfile._id)
      .then(() => {
        console.log('✅ Socket connected successfully in AppContent');
      })
      .catch(error => {
        console.error('❌ Failed to connect socket in AppContent:', error);
        console.error('❌ Error details:', {
          message: error?.message,
          stack: error?.stack,
          profileId: myProfile._id,
        });
        // Don't show alert immediately - socket will retry automatically
        // Alert.alert('Connection Error', 'Failed to connect to real-time service. The app will retry automatically.');
      });
  }, [myProfile?._id, connect]);

  // Fetch initial notifications
  React.useEffect(() => {
    if (myProfile?._id) {
      // emit('fetchNotifications', myProfile._id);
      api.get('/notification/').then(res => {
        dispatch(addNotifications(res.data));
        console.log('notifications', res.data);
      });
    }
  }, [myProfile?._id, emit]);

  // The Message tab mounts lazily, so load the chat list here: the tab's
  // unread badge and live chat-list updates need it before that tab is opened.
  React.useEffect(() => {
    const profileId = myProfile?._id;
    if (!profileId) return;
    const request = dispatch(fetchChatList(profileId));
    let answered = false;
    // Without internet: the list as this phone last had it.
    savedChatList(profileId).then(list => {
      if (answered || !list.length) return;
      dispatch(restoreChatList(list));
      dispatch(updateUnreadMessageCount(profileId));
    });
    request.then(action => {
      if (fetchChatList.fulfilled.match(action)) {
        answered = true;
        dispatch(updateUnreadMessageCount(profileId));
      }
    });
    // A list still loading for the previous account must not land after logout.
    return () => {
      answered = true;
      request.abort();
    };
  }, [myProfile?._id, dispatch]);

  // Connect requests are in the message list too: change the row at once,
  // then load the list again.
  const loadChats = React.useCallback(() => {
    if (!myProfile?._id) return;
    dispatch(fetchChatList(myProfile._id)).then(() => {
      dispatch(updateUnreadMessageCount(myProfile._id));
    });
  }, [dispatch, myProfile?._id]);
  const chatsLoadedForRef = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (!isConnected) return;
    // This runs when the connection is (back) up: something may have been missed.
    if (chatsLoadedForRef.current === myProfile?._id) loadChats();
    chatsLoadedForRef.current = myProfile?._id;
  }, [isConnected, loadChats, myProfile?._id]);

  // Also without the server: a friend's phone on this network delivers the same
  // events (lib/lan). The socket service attaches these to every connection.
  React.useEffect(() => {
    let handleBumpUser = (data: any) => {
      showMessageToast({
        userProfilePic: data.myProfileData.profilePic,
        fullName: data.myProfileData.fullName,
        message: `${data.myProfileData.fullName} bumped you`,
        onPress: () => {
          (navigation as any).navigate('Message', {
            screen: 'SingleMessage',
            params: { connect: data.friendProfileData },
          });
        },
      });
    };

    on('bumpUser', handleBumpUser);

    // Incoming/outgoing audio and video calls are handled by the global
    // AudioCall and VideoCall overlays (same socket events as the web app).

    // Global online/offline presence listeners
    const handleConnectOnline = (data: any) => {
      const connectProfileId = data?.profileId || data?.id || data;
      if (connectProfileId) {
        dispatch(setConnectOnline(String(connectProfileId)));
      }
    };
    const handleConnectOffline = (data: any) => {
      const connectProfileId = data?.profileId || data?.id || data;
      if (connectProfileId) {
        dispatch(setConnectOffline(String(connectProfileId)));
      }
    };
    const handleIsActive = (
      isUserActive: boolean,
      lastLogin: Date,
      activeProfileId: string,
    ) => {
      if (!activeProfileId) return;
      if (isUserActive === true) {
        dispatch(setConnectOnline(String(activeProfileId)));
      } else {
        dispatch(setConnectOffline(String(activeProfileId)));
      }
      try {
        const iso = lastLogin
          ? new Date(lastLogin as any).toISOString()
          : undefined;
        dispatch(
          setConnectLastSeen({
            profileId: String(activeProfileId),
            lastLogin: iso,
          }),
        );
      } catch (_) {}
    };
    on('friend_online', handleConnectOnline);
    on('friend_offline', handleConnectOffline);
    on('is_active', handleIsActive);

    // Handle connect location updates
    const handleConnectLocationUpdate = (data: any) => {
      const { profileId: connectProfileId, location } = data;
      if (connectProfileId && location) {
        console.log(
          '📍 Connect location update received:',
          connectProfileId,
          location,
        );
        // You can dispatch this to Redux or handle it as needed
        // For example, update connect location in Redux store
        // dispatch(updateConnectLocation({ profileId: connectProfileId, location }));
      }
    };
    on('friend_location_update', handleConnectLocationUpdate);

    const handleConnectCacheUpdate = async (data: any) => {
      if (!myProfile?._id || String(data?.profileId) !== String(myProfile._id))
        return;
      const list =
        data?.list === 'requests' ||
        data?.list === 'suggestions' ||
        data?.list === 'sentRequests'
          ? data.list
          : null;
      if (!list) return;
      // removeProfile on a missing or expired cache would store an empty list
      // (badge 0), so that case reloads the list instead.
      if (
        data.action === 'remove' &&
        data.targetProfileId &&
        (await ConnectCacheManager.getCached(myProfile._id, list))
      ) {
        await ConnectCacheManager.removeProfile(
          myProfile._id,
          list,
          data.targetProfileId,
        );
        return;
      }
      if (data.action === 'refresh' || data.action === 'remove') {
        try {
          const response =
            list === 'requests'
              ? await connectAPI.getConnectRequest(myProfile._id)
              : list === 'sentRequests'
              ? await connectAPI.getSentConnectRequest(myProfile._id)
              : await connectAPI.getConnectSuggestions(myProfile._id);
          await ConnectCacheManager.setCached(myProfile._id, list, response.data);
        } catch (error) {
          console.warn('Failed to refresh connect cache:', error);
        }
      }
    };
    on('connectCacheUpdate', handleConnectCacheUpdate);

    const handleRelationshipUpdate = (event: any) => {
      if (!myProfile?._id) return;
      dispatch(applyRelationship({ event, myId: String(myProfile._id) }));
      loadChats();
    };
    on('connectRelationshipUpdate', handleRelationshipUpdate);

    // A conversation was cleared or deleted: by the other person, or by me
    // on another device. The list and the stored messages follow at once.
    const handleConversationDeleted = (data: any) => {
      const myId = String(myProfile?._id || '');
      const connectId = String(data?.connectId || '');
      if (!myId || !connectId || String(data?.profileId || '') !== myId) return;
      dispatch(
        (data?.hidden ? removeConversation : clearConversation)({
          connectId,
          currentUserId: myId,
        }),
      );
      forgetStoredMessages(myId, connectId);
    };
    on('conversationDeleted', handleConversationDeleted);

    let handleNewMessage = (data: any, allowToast = false) => {
      let { updatedMessage, senderName, senderPP } = data || {};
      updatedMessage = updatedMessage || data;
      if (!updatedMessage) return;
      // newMessageToUser carries the sender's profile as `connectProfile`.
      const friendProfile = data?.friendProfile || data?.connectProfile || null;
      // It came from their phone over the local network before (lib/lan): the
      // server's copy is not a new message.
      const known = !data?.lan && lan.had(updatedMessage.tempId);

      try {
        const myId = String(myProfile?._id || '');
        const senderId = String(
          updatedMessage.senderId || friendProfile?._id || '',
        );
        const receiverId = String(updatedMessage.receiverId || '');
        const chatId = senderId && senderId === myId ? receiverId : senderId;
        if (myId && chatId) {
          dispatch(
            addNewMessage({
              chatId,
              // Lets the chat list add a conversation it doesn't have yet.
              person:
                friendProfile?._id && String(friendProfile._id) === chatId
                  ? friendProfile
                  : undefined,
              message: {
                _id: updatedMessage._id || String(Date.now()),
                tempId: updatedMessage.tempId || undefined,
                room: updatedMessage.room || `${myId}_${chatId}`,
                senderId: updatedMessage.senderId || senderId,
                receiverId: updatedMessage.receiverId || receiverId || myId,
                message: updatedMessage.message || '',
                attachment: updatedMessage.attachment || false,
                reacts: updatedMessage.reacts || [],
                isSeen: Boolean(updatedMessage.isSeen) || (known && lan.sawIt(updatedMessage.tempId)),
                timestamp: updatedMessage.timestamp || new Date().toISOString(),
                __v: 0,
                messageType: updatedMessage.messageType,
                callType: updatedMessage.callType,
                callEvent: updatedMessage.callEvent,
              },
              currentUserId: myId,
            }),
          );
        }
      } catch (_) {}

      const isOwn = String(updatedMessage?.senderId) === String(myProfile?._id);
      if (!allowToast || isOwn || known) return;

      // iPhone app installed with Sideloadly: no Apple push, so while it runs
      // in the background the app shows the message notification itself. The
      // same on every phone for a message that came without internet (lib/lan).
      if (AppState.currentState !== 'active' && (data?.lan || isIosWithoutPush())) {
        presentIosMessageNotification({
          offline: Boolean(data?.lan),
          myId: String(myProfile?._id || ''),
          message: updatedMessage,
          senderName,
          senderPP,
          connect: friendProfile,
        }).catch(error => console.warn('Message notification failed', error));
        return;
      }

      if (
        currentScreenRef.current === 'MessageList' ||
        currentScreenRef.current === 'SingleMessage'
      ) {
        return;
      }

      // The invitation itself was announced below, with a way into the game.
      if (isGameMessage(updatedMessage)) return;

      const preview =
        updatedMessage?.messageType === 'call'
          ? updatedMessage.message || 'Call'
          : `${(updatedMessage?.message || '').substring(0, 40)}${
              (updatedMessage?.message || '').length > 40 ? '...' : ''
            }`;

      const chatConnect = friendProfile?._id
        ? friendProfile
        : updatedMessage?.senderId
        ? {
            _id: String(updatedMessage.senderId),
            fullName: senderName,
            profilePic: senderPP,
          }
        : null;

      showMessageToast({
        userProfilePic: senderPP,
        fullName: `${senderName || 'Someone'} messaged you`,
        message: preview,
        onPress: () => {
          if (!chatConnect?._id) return;
          (navigation as any).navigate('Message', {
            screen: 'SingleMessage',
            params: { connect: chatConnect },
          });
        },
      });
    };

    // Invited to a game while the app is open: the phone gets no notification
    // then. That game's own screen shows its invitations itself.
    const inviteAlerts = GAME_IDS.map((game) => {
      const event = `${game}:invite`;
      const announce = (invite: any) => {
        const from = String(invite?.from || invite?.by || '');
        if (!invite?.gameId || !from || from === String(myProfile?._id || '')) return;
        if (invite.to && String(invite.to) !== String(myProfile?._id || '')) return;
        if (AppState.currentState !== 'active' || currentScreenRef.current === GAMES[game].screen) return;
        // Already in front of them, in the open chat.
        if (currentScreenRef.current === 'SingleMessage' && getActiveChat() === from) return;
        showMessageToast({
          userProfilePic: invite.avatar,
          fullName: `${invite.name || 'A connect'} invited you`,
          message: `Tap to play ${GAMES[game].name}`,
          onPress: () => {
            (navigation as any).navigate(
              ...gameRoute(game, String(invite.gameId), Number.isInteger(invite.slotIndex) && game === 'ludo' ? { slotIndex: invite.slotIndex } : true),
            );
          },
        });
      };
      on(event, announce);
      return () => off(event, announce);
    });

    const handleRoomMessage = (data: any) => handleNewMessage(data, false);
    const handleUserMessage = (data: any) => handleNewMessage(data, true);
    on('newMessage', handleRoomMessage);
    on('newMessageToUser', handleUserMessage);

    // Edited messages update their chat-list preview (no toast, no reorder).
    const handleMessageEdited = (data: any) => {
      const messageId = String(data?.messageId || data?._id || '');
      if (!messageId || typeof data?.message !== 'string') return;
      dispatch(
        editChatMessage({
          messageId,
          message: data.message,
          isEdited: data.isEdited !== false,
          editedAt: data.editedAt ? String(data.editedAt) : null,
          messageType: data.messageType,
          attachment: data.attachment,
        }),
      );
    };
    on('messageEdited', handleMessageEdited);

    // Show toast on new notification
    let handleNewNotification = (notification: any) => {
      // Notifications are general; always show via notification-themed toast
      try {
        showNotificationToast({
          userProfilePic: notification.icon,
          fullName: notification.title || 'Notification',
          message: notification.text || 'You have a new notification',
          onPress: () => {
            // Navigate if a link implies a messages route
            if (notification.link) {
              // Best-effort: route by known segments
              const link: string = notification.link as string;
              if (link.includes('message')) {
                (navigation as any).navigate('Message');
              } else if (link.includes('profile')) {
                (navigation as any).navigate('Menu', { screen: 'MyProfile' });
              } else if (link.includes('connects')) {
                (navigation as any).navigate('Connects');
              } else {
                (navigation as any).navigate('Home');
              }
            }
          },
        });
      } catch (e) {
        // Fallback to basic toast if user toast is unavailable
        showInfo(notification.text || 'New notification');
      }
    };

    on('newNotification', handleNewNotification);

    return () => {
      off('bumpUser', handleBumpUser);
      off('newMessage', handleRoomMessage);
      off('newMessageToUser', handleUserMessage);
      inviteAlerts.forEach((stop) => stop());
      off('messageEdited', handleMessageEdited);
      off('newNotification', handleNewNotification);
      off('friend_online', handleConnectOnline);
      off('friend_offline', handleConnectOffline);
      off('is_active', handleIsActive);
      off('friend_location_update', handleConnectLocationUpdate);
      off('connectCacheUpdate', handleConnectCacheUpdate);
      off('connectRelationshipUpdate', handleRelationshipUpdate);
      off('conversationDeleted', handleConversationDeleted);
    };
  }, [on, off, loadChats, myProfile?._id]);

  // Cleanup timeout on unmount
  React.useEffect(() => {
    return () => {
      if (incomingCallTimeoutRef.current) {
        clearTimeout(incomingCallTimeoutRef.current);
        incomingCallTimeoutRef.current = null;
      }
      if (callEndDebounceRef.current) {
        clearTimeout(callEndDebounceRef.current);
        callEndDebounceRef.current = null;
      }
    };
  }, []);

  const isDarkMode = useColorScheme() === 'dark';

  return (
    <AuthContext.Consumer>
      {(ctx: any) => {
        if (!ctx) {
          return null;
        }
        const { user, isInitializing } = ctx;
        return (
          <>
            <AppContentInner
              user={user}
              isInitializing={isInitializing}
              isDarkMode={isDarkMode}
            />
            {/* Initialize notifications */}
            <ExpoGoSafeNotificationSetup />
            {/* Request required permissions on app start */}
            <PermissionsInitializer user={user} />
            {myProfile?._id ? (
              <>
                <VideoCall myId={myProfile._id} />
                <AudioCall myId={myProfile._id} />
                <ScreenShareRequests myId={myProfile._id} />
                <WalkieTalkie myId={myProfile._id} />
                <LanHost />
                <ConnectShareHost />
                {/* Not in the Google Play version, which is built without location
                    (there the file itself is swapped for an empty one). */}
                {PLAY_STORE || Platform.OS === 'web' ? null : <NearbyPeopleHost myId={myProfile._id} />}
              </>
            ) : null}
            {/* Global update modal */}
            <UpdateModal
              visible={appUpdate.visible}
              phase={appUpdate.phase}
              serverVersion={appUpdate.version}
              progress={appUpdate.progress}
              error={appUpdate.error}
              onDismiss={appUpdate.dismiss}
              onAllow={appUpdate.allowInstalls}
              onRetry={appUpdate.retry}
              onUpdate={appUpdate.update}
            />
          </>
        );
      }}
    </AuthContext.Consumer>
  );
}

// Inner component that can use hooks
function AppContentInner({
  user,
  isInitializing,
  isDarkMode,
}: {
  user: any;
  isInitializing: boolean;
  isDarkMode: boolean;
}) {
  const onDarkPage = React.useContext(DarkPageContext);
  const [aiAgentVisible, setAiAgentVisible] = React.useState(false);
  const [pendingAiVoiceLanguage, setPendingAiVoiceLanguage] =
    React.useState<AgentSpeechLanguage | null>(null);
  const [aiVoiceStartRequest, setAiVoiceStartRequest] = React.useState(0);
  // Bumped by a plain open so a minimized agent expands again.
  const [aiRestoreRequest, setAiRestoreRequest] = React.useState(0);
  // What a home screen widget asks for.
  const [aiRequest, setAiRequest] = React.useState<AssistantRequest | null>(null);
  // The agent is mounted on first open and then kept (so its conversation
  // survives closing it): people who never open it pay nothing for it.
  const [aiAgentMounted, setAiAgentMounted] = React.useState(false);
  React.useEffect(() => {
    if (aiAgentVisible) setAiAgentMounted(true);
  }, [aiAgentVisible]);
  const previousUserRef = React.useRef(user);

  // Shake-to-talk only listens while it can act: app in the foreground and
  // not locked, no call holding the microphone, agent not
  // already open. The
  // accelerometer otherwise ran at 50 Hz for the whole session, and a shake
  // mid-call opened hands-free voice and took the call's microphone.
  const [appInForeground, setAppInForeground] = React.useState(
    AppState.currentState !== 'background',
  );
  const [callBusy, setCallBusy] = React.useState(isCallBusy);
  const appLocked = useAppLockShown();
  React.useEffect(() => {
    const appStateSub = AppState.addEventListener('change', state => {
      setAppInForeground(state === 'active');
    });
    const callSub = DeviceEventEmitter.addListener(
      'communication-session-active',
      (active: unknown) => setCallBusy(Boolean(active)),
    );
    return () => {
      appStateSub.remove();
      callSub.remove();
    };
  }, []);
  const shakeToTalkEnabled =
    Boolean(user) &&
    !isInitializing &&
    Platform.OS !== 'web' &&
    appInForeground &&
    !appLocked &&
    !callBusy &&
    !aiAgentVisible;

  React.useEffect(() => {
    // Shake detection needs the native accelerometer (not available on web).
    if (!shakeToTalkEnabled) return undefined;

    // 25 Hz is plenty to see the six distinct jolts of a deliberate shake.
    Accelerometer.setUpdateInterval(40);
    let previous: { x: number; y: number; z: number } | null = null;
    let lastShakeAt = 0;
    let shakeHits: number[] = [];
    const subscription = Accelerometer.addListener(({ x, y, z }) => {
      if (!previous) {
        previous = { x, y, z };
        return;
      }

      const delta = Math.sqrt(
        (x - previous.x) ** 2 + (y - previous.y) ** 2 + (z - previous.z) ** 2,
      );
      previous = { x, y, z };

      const now = Date.now();
      if (now - lastShakeAt < 1500) return;
      shakeHits = shakeHits.filter(timestamp => now - timestamp <= 1200);
      if (delta < 1.6) return;
      // Ignore samples from the same jolt so each hit is a distinct shake.
      if (shakeHits.length && now - shakeHits[shakeHits.length - 1] < 100) return;

      shakeHits.push(now);
      if (shakeHits.length < 6) return;

      lastShakeAt = now;
      shakeHits = [];
      // A call can start between the state update and this sample.
      if (isCallBusy()) return;
      setPendingAiVoiceLanguage('auto');
      setAiVoiceStartRequest(request => request + 1);
      setAiAgentVisible(true);
    });

    return () => subscription.remove();
  }, [shakeToTalkEnabled]);

  // Menu and Messages open this agent too (they used to mount their own).
  React.useEffect(
    () =>
      onOpenAiAgent(voiceLanguage => {
        // A call holds the microphone: open the agent, without voice.
        const voice = isCallBusy() ? null : voiceLanguage;
        setPendingAiVoiceLanguage(voice);
        if (voice) setAiVoiceStartRequest(request => request + 1);
        else setAiRestoreRequest(request => request + 1);
        setAiAgentVisible(true);
      }),
    [],
  );

  // Debug user state changes
  React.useEffect(() => {
    console.log(
      '🔄 AppContentInner - User state changed:',
      user ? 'User logged in' : 'No user',
    );
    console.log('🔄 AppContentInner - Initialization state:', isInitializing);
    console.log(
      '🔄 AppContentInner - Will render:',
      isInitializing ? 'LoadingScreen' : 'Main App',
    );
  }, [user, isInitializing]);

  React.useEffect(() => {
    const wasAuthenticated = Boolean(previousUserRef.current);
    previousUserRef.current = user;

    if (wasAuthenticated && !user) {
      // Wait for the unauthenticated navigator to mount before resetting to Login.
      const resetTimeout = setTimeout(() => {
        if (navigationRef.isReady()) {
          navigationRef.reset({
            index: 0,
            routes: [{ name: 'Login' }],
          });
        }
      }, 0);

      return () => clearTimeout(resetTimeout);
    }
  }, [user]);

  // Always call hooks unconditionally; the hook internally no-ops without a valid id
  useProfileData(user?.profile || null);

  // The kind of screen on top, not its name: this component (the tab
  // navigator, the tab bar and every tab's header) then renders again only
  // when the kind changes, not on every push and pop.
  const routeKind = useNavigationState(state => {
    const name = state ? getDeepestRouteName(state) : '';
    if (AUTH_SCREENS.has(name)) return 'auth';
    if (name === 'EditPost') return 'editPost';
    if (CHAT_SCREENS.has(name)) return 'chat';
    if (name === 'MessageList') return 'inbox';
    return 'other';
  });
  const isAuthScreen = routeKind === 'auth';
  const isEditPostScreen = routeKind === 'editPost';
  const chatScreenActive = useChatScreenChrome();
  const isChatThread = routeKind === 'chat' || chatScreenActive;
  const isMessageInbox = routeKind === 'inbox';
  const isChatPage = isChatThread || isMessageInbox;
  // Never pad the app shell at the bottom — the tab bar and chat composer
  // handle that themselves. Inbox keeps top inset for the status bar only.
  const appSafeAreaEdges = isAuthScreen
    ? []
    : isChatThread
    ? []
    : isMessageInbox
    ? (['top'] as const)
    : isEditPostScreen
    ? []
    : (['top', 'right', 'left'] as const);
  // Android runs edge-to-edge on every version (edgeToEdgeEnabled in
  // android/gradle.properties), so the app draws under the status and
  // navigation bars. Reserve the bar space here so every device gets the
  // same layout; the screens below see 0 insets for these edges. The chat
  // thread and edit-post screens pad themselves.
  const realInsets = useRealSafeAreaInsets();
  const androidNavBarSpace =
    Platform.OS === 'android' && appSafeAreaEdges.length > 0
      ? realInsets.bottom
      : 0;
  // Edge-to-edge stops adjustResize from shrinking the window, so reserve
  // the keyboard area here: every screen's inputs stay above the keyboard.
  const androidKeyboard = useAndroidKeyboardSpace(androidNavBarSpace);
  const androidPaddedEdges =
    Platform.OS === 'android' && appSafeAreaEdges.length > 0
      ? ([...appSafeAreaEdges, 'bottom'] as const)
      : ([] as const);

  const openAIAgent = React.useCallback(() => {
    setPendingAiVoiceLanguage(null);
    setAiRestoreRequest(request => request + 1);
    setAiAgentVisible(true);
  }, []);
  const openAIAgentVoice = React.useCallback(() => {
    setPendingAiVoiceLanguage('auto');
    setAiVoiceStartRequest(request => request + 1);
    setAiAgentVisible(true);
  }, []);

  // The Connect AI widgets on the home screen.
  const { settings } = useSettings();
  const bangla = settings.language === 'bn';
  const signedIn = Boolean(user) && !isInitializing;
  React.useEffect(() => {
    if (signedIn) setAssistantWidgetLanguage(bangla);
  }, [bangla, signedIn]);
  const openAssistantFromWidget = React.useCallback(
    (launch: AssistantLaunch, text?: string) => {
      // During a call only the small pill, so the call stays on the screen.
      if (launch === 'voice' || isCallBusy()) {
        openAIAgentVoice();
        return;
      }
      setAiRequest(previous => ({
        key: (previous?.key || 0) + 1,
        ...assistantRequestFor(launch, bangla, text),
      }));
      openAIAgent();
    },
    [bangla, openAIAgent, openAIAgentVoice],
  );
  // The Notes, Health, Ludo and Music widgets open their screen, not the assistant.
  useAssistantLaunch(signedIn, openAssistantFromWidget, openWidgetScreen);
  useWidgetSync(user, !isInitializing);
  // Links to the website, tapped anywhere on the phone.
  useAppLinks(signedIn);

  return (
    <ThemeContext.Consumer>
      {themeContext => {
        if (!themeContext) return null;
        const { colors: themeColors, isDarkMode: themeIsDarkMode } =
          themeContext;
        return (
          <>
            <SafeAreaView
              edges={appSafeAreaEdges}
              onLayout={androidKeyboard.onLayout}
              style={{
                flex: 1,
                backgroundColor: onDarkPage
                  ? GAME_COLORS.bg
                  : themeColors.background.primary,
              }}
            >
              <StatusBar
                barStyle={
                  themeIsDarkMode || onDarkPage
                    ? 'light-content'
                    : 'dark-content'
                }
              />
              <PaddedEdgesInsetsProvider edges={androidPaddedEdges}>
              {isInitializing ? (
                <LoadingScreen message="Initializing app..." />
              ) : (
                <Tab.Navigator
                  key={user ? 'authenticated' : 'anonymous'}
                  initialRouteName={user ? 'Home' : 'Login'}
                  tabBar={props => (
                    <TabBarWithLudoCheck {...props} user={user} />
                  )}
                  safeAreaInsets={
                    isChatPage
                      ? { top: 0, right: 0, bottom: 0, left: 0 }
                      : undefined
                  }
                  screenOptions={({ route }) => {
                    const page = getHeaderPage(
                      route.name,
                      getFocusedRouteNameFromRoute(route),
                    );

                    return {
                      tabBarStyle:
                        AUTH_SCREENS.has(route.name)
                          ? { display: 'none', height: 0 }
                          : undefined,
                      headerShown: page.show,
                      // The glass header floats over the content; screens
                      // pad by useGlassHeaderInset() so nothing hides under it.
                      headerTransparent: true,
                      header: () => (
                        <FacebookHeader
                          title={page.title}
                          blurTab={route.name}
                          onOpenAIAgent={openAIAgent}
                          onLongPressAIAgent={openAIAgentVoice}
                        />
                      ),
                    };
                  }}
                >
                  {user ? (
                    <>
                      <Tab.Screen
                        name="Home"
                        component={HomeStack}
                        options={{ tabBarLabel: 'Home' }}
                      />
                      <Tab.Screen
                        name="Connects"
                        component={ConnectsStack}
                        options={{ tabBarLabel: 'Connects' }}
                      />
                      <Tab.Screen
                        name="Videos"
                        component={VideosStack}
                        options={{ tabBarLabel: 'Videos' }}
                      />
                      <Tab.Screen
                        name="Message"
                        component={MessageStack}
                        options={({ route }) => {
                          const nested =
                            getFocusedRouteNameFromRoute(route) ??
                            'MessageList';
                          const hideTab =
                            CHAT_SCREENS.has(nested) ||
                            (route.params as any)?.screen === 'SingleMessage';
                          return {
                            tabBarLabel: 'Message',
                            headerShown: false,
                            tabBarStyle: hideTab
                              ? {
                                  display: 'none',
                                  height: 0,
                                  position: 'absolute',
                                }
                              : { position: 'absolute' },
                            safeAreaInsets: hideTab
                              ? { bottom: 0, top: 0, left: 0, right: 0 }
                              : { bottom: 0, left: 0, right: 0 },
                          };
                        }}
                      />

                      <Tab.Screen
                        name="Menu"
                        component={MenuStack}
                        options={{ tabBarLabel: 'Menu' }}
                      />
                      {/* Login and sign-up again, to add another account. Their
                          own names: "Login" would still be the open screen
                          after signing in. */}
                      <Tab.Screen name={ADD_ACCOUNT_SCREEN} component={LoginScreen} />
                      <Tab.Screen name={CREATE_ACCOUNT_SCREEN} component={RegisterScreen} />
                    </>
                  ) : (
                    <>
                      <Tab.Screen
                        name="Login"
                        component={LoginScreen}
                        options={{
                          tabBarLabel: 'Login',
                        }}
                      />
                      <Tab.Screen
                        name="Register"
                        component={RegisterScreen}
                        options={{
                          tabBarLabel: 'Register',
                        }}
                      />
                      <Tab.Screen
                        name="Menu"
                        component={MenuStack}
                        options={{
                          tabBarLabel: 'Menu',
                          headerShown: false,
                        }}
                      />
                    </>
                  )}
                </Tab.Navigator>
              )}
              <WatchPipPlayer />
              </PaddedEdgesInsetsProvider>
              {androidKeyboard.bottomSpace > 0 ? (
                <View
                  style={{
                    height: androidKeyboard.bottomSpace,
                    backgroundColor: onDarkPage
                      ? GAME_COLORS.bg
                      : themeColors.surface.header,
                  }}
                />
              ) : null}
            </SafeAreaView>
            <MinimizedCallBar />
            <ShareTargetSheet user={user} loading={isInitializing} />
            {aiAgentMounted || aiAgentVisible ? (
              <AIAgentModal
                visible={aiAgentVisible}
                autoStartVoiceLanguage={pendingAiVoiceLanguage}
                voiceStartRequest={aiVoiceStartRequest}
                restoreRequest={aiRestoreRequest}
                request={aiRequest}
                onClose={() => {
                  setAiAgentVisible(false);
                  setPendingAiVoiceLanguage(null);
                }}
              />
            ) : null}
          </>
        );
      }}
    </ThemeContext.Consumer>
  );
}

function App() {
  const isDarkMode = useColorScheme() === 'dark' || true;
  // Live builds resolve the server URL from connect-bd.online before any API
  // or socket traffic starts (bounded by a short timeout).
  const [serverUrlReady, setServerUrlReady] = React.useState(!usesLiveServer);

  React.useEffect(() => {
    if (serverUrlReady) return;
    initServerUrl().finally(() => setServerUrlReady(true));
  }, [serverUrlReady]);

  // Ensure Firebase is initialized when App component mounts
  React.useEffect(() => {
    try {
      // Firebase removed for Expo compatibility
      console.log('✅ Firebase disabled for Expo compatibility');
    } catch (error) {
      console.error('❌ Firebase not initialized in App component:', error);
      // Firebase should auto-initialize from google-services.json on Android
      // If it's not initialized, there might be a configuration issue
    }
  }, []);

  // Request native permissions only. Browser builds must remain usable offline
  // and do not expose the native location permission API.
  React.useEffect(() => {
    // The Google Play version does not use the location, so it does not ask.
    if (Platform.OS !== 'web' && !PLAY_STORE) {
      void requestLocationPermission();
    }
  }, []);

  if (!serverUrlReady) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background.dark,
        }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <RealSafeAreaInsetsProvider>
          <Provider store={store}>
            <PaperProvider>
              <ThemeProvider>
                <FeatureFlagProvider>
                  <AuthProvider>
                    <SocketProvider>
                      <CallMinimizeProvider>
                        <ToastProvider>
                          <UserToastProvider>
                            <ModernToastProvider>
                              <SettingsProvider>
                                <LudoGameProvider>
                                  <ChessGameProvider>
                                    <CarromGameProvider>
                                    <ParlorGameProvider>
                                      <HeaderVisibilityProvider>
                                        <WatchPipProvider>
                                          <AppWithTopProgress />
                                          {/* Liquid Glass alerts for glassAlert(); without it they fall back to Alert.alert. */}
                                          <GlassAlertHost />
                                        </WatchPipProvider>
                                      </HeaderVisibilityProvider>
                                    </ParlorGameProvider>
                                    </CarromGameProvider>
                                  </ChessGameProvider>
                                </LudoGameProvider>
                              </SettingsProvider>
                            </ModernToastProvider>
                          </UserToastProvider>
                        </ToastProvider>
                      </CallMinimizeProvider>
                    </SocketProvider>
                  </AuthProvider>
                </FeatureFlagProvider>
              </ThemeProvider>
            </PaperProvider>
          </Provider>
          </RealSafeAreaInsetsProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

export default App;
