/**
 * Everything of Connect itself that the header search can open: screens,
 * features and single settings. People, posts and videos come from the server.
 *
 * - Something new in the app gets a line here. A new Menu tile goes in TILES
 *   (the test compares it with the Menu), a new setting in SETTING_ROWS.
 * - `focus` is the label of a settings row, or the title of a card. The page
 *   scrolls to it and lights it up (components/settings/settingsFocus.tsx).
 * - `words` are other words people type for it, in English and Bangla.
 *
 * The website has its own list in web/src/constants/appSearchIndex.js.
 */
import { SETTINGS_SECTIONS, type SettingsSectionId } from '../components/settings/sections';
import { isTileLeftOut } from '../config/playLeftOut';
import { PLAY_STORE } from '../config/store';
import {
  APP_ONLY_MENU_STYLE,
  BRAND_TILES,
  MENU_SEARCH_WORDS,
  WEB_MENU_STYLE,
  type MenuAppStyle,
} from './menuAppStyle';

export type AppSearchKind = 'Screen' | 'Feature' | 'Settings' | 'Setting';

/** Features that are not a page: SearchModal carries them out. */
export type AppSearchAction =
  | 'create-post'
  | 'create-story'
  | 'notifications'
  | 'ai-agent'
  | 'ai-voice'
  | 'switch-account'
  | 'logout';

/**
 * iosStayConnected: the iPhone app installed with Sideloadly (no Apple push).
 * personalAi: the people the admin gave the Personal AI to.
 * assistantWidgets: a build that has the Connect AI home screen widgets.
 */
export type AppSearchFlag =
  | 'walletEnabled'
  | 'recoveryEnabled'
  | 'subscriptionEnabled'
  | 'iosStayConnected'
  | 'personalAi'
  | 'assistantWidgets';

/** What navigation.navigate() gets. */
export type AppSearchTarget = [route: string, params?: Record<string, unknown>];

export interface AppSearchItem {
  id: string;
  kind: AppSearchKind;
  label: string;
  /** The line under the name. */
  hint: string;
  /** Font Awesome 5 icon name. */
  faIcon: string;
  brand?: boolean;
  colors: [string, string];
  words: string;
  /** Finding the section finds everything in it. */
  section?: string;
  /** The Menu tile it belongs to: where the tile is left out, so is this. */
  tile?: string;
  /** Listed after the other good matches of its first word (see utils/appSearch). */
  after?: boolean;
  /** Only while this feature is switched on in the admin panel. */
  flag?: AppSearchFlag;
  androidOnly?: boolean;
  iosOnly?: boolean;
  /** Kept off the recent searches, where anyone glancing at the phone would see it. */
  private?: boolean;
  target?: AppSearchTarget;
  action?: AppSearchAction;
}

type Extra = Partial<
  Pick<AppSearchItem, 'tile' | 'flag' | 'androidOnly' | 'iosOnly' | 'private' | 'section' | 'action' | 'brand' | 'after'>
>;

// The Menu tile shades. Only Log out is red, as a warning.
const { mid: MID, deep: DEEP, dark: DARK } = BRAND_TILES;
const RED: [string, string] = ['#EF4444', '#B91C1C'];

// `initial: false` keeps the tab's first page underneath, so back works.
const inTab =
  (tab: string) =>
  (screen: string, params?: Record<string, unknown>): AppSearchTarget =>
    [tab, { screen, initial: false, ...(params ? { params } : {}) }];
const menu = inTab('Menu');
const home = inTab('Home');
const connects: AppSearchTarget = ['Connects', { screen: 'ConnectsMain' }];
const chats: AppSearchTarget = ['Message', { screen: 'MessageList' }];

const tile = (
  id: string,
  style: MenuAppStyle,
  hint: string,
  words: string,
  target?: AppSearchTarget,
  extra?: Extra & { words?: string },
): AppSearchItem => ({
  id: `screen:${id}`,
  kind: 'Screen',
  label: style.title,
  hint,
  faIcon: style.faIcon,
  brand: style.brand,
  colors: style.colors,
  words: `${MENU_SEARCH_WORDS[id] || ''} ${words}`.trim(),
  tile: id,
  target,
  ...extra,
});

const WEB = WEB_MENU_STYLE;
const APP = APP_ONLY_MENU_STYLE;

// Every tile the Menu can open (screens/Menu.tsx), in the same order.
const TILES: AppSearchItem[] = [
  tile('messages', WEB.messages, 'Chat with people', 'message chat chats text conversation মেসেজ চ্যাট', chats),
  tile('connects', WEB.connects, 'Your friends and people you know', 'contacts কানেক্ট বন্ধু', connects),
  tile('walkie-talkie', WEB['walkie-talkie'], 'Hold to talk with your connects', 'push ptt radio auto join background voice ওয়াকি টকি', menu('WalkieTalkie')),
  tile('connect-share', APP['connect-share'], 'Send files to phones nearby or to connects online', 'file transfer send receive ফাইল শেয়ার পাঠানো', menu('ConnectShare')),
  // "call" is mostly about calling: Voice and video calls comes first.
  tile('call-recordings', WEB['call-recordings'], 'Calls you recorded, kept on this phone', 'কল রেকর্ড recordings recorded', menu('CallRecordings'), { after: true }),
  tile('videos', WEB.videos, 'Watch videos', 'video ভিডিও', ['Videos', { screen: 'VideosMain' }]),
  tile('mediaPlayer', WEB['media-player'], 'Play songs and videos', 'songs playlist video গান', menu('MediaPlayer')),
  tile('downloads', WEB['saved-videos'], 'Watch them without internet', 'download downloaded ডাউনলোড সেভ', menu('Downloads')),
  tile('camera', WEB.camera, 'Take photos and videos', 'filter ক্যামেরা', home('Camera')),
  tile('gallery', APP.gallery, 'Photos and videos on this phone', 'album গ্যালারি ছবি', home('Gallery')),
  tile('youtube', WEB.youtube, 'Watch and download', 'mp3 mp4 save ইউটিউব', menu('YouTube')),
  tile('Ludu', WEB.ludo, 'Play the classic board game', 'play games লুডু nearby offline wifi hotspot local network no internet nfc tap phones computer online easy medium hard', menu('LudoGame', { gameId: null })),
  tile('Chess', WEB.chess, 'Play the classic strategy game', 'play games দাবা nearby offline wifi hotspot local network no internet nfc tap phones computer online', menu('ChessGame', { gameId: null })),
  tile('carrom', WEB.carrom, 'Flick, bounce and pocket the pieces', 'play games nearby offline wifi hotspot local network no internet nfc tap phones computer online', menu('CarromGame', { gameId: null })),
  tile('chorpolice', WEB.chorpolice, 'Four chits, one thief', 'play games nearby offline wifi hotspot local network no internet nfc tap phones computer online', menu('ChorPoliceGame', { gameId: null })),
  tile('callbreak', WEB.callbreak, 'Bid your tricks, spades are trump', 'play games nearby offline wifi hotspot local network no internet nfc tap phones computer online', menu('CallBreakGame', { gameId: null }), { after: true }),
  tile('pool', WEB.pool, 'Sink your balls, then the black', 'play games nearby offline wifi hotspot local network no internet nfc tap phones computer online', menu('PoolGame', { gameId: null })),
  tile('cricbuzz', APP.cricbuzz, 'Live scores', 'match ক্রিকেট খেলা', menu('Cricbuzz')),
  tile('notes', WEB.notes, 'Quickly write down ideas', 'note নোট', menu('Notes')),
  tile('tasks', WEB.tasks, 'Plan your day', 'task work plan কাজ', menu('Tasks')),
  tile('timer', WEB.timer, 'Timed study sessions', 'countdown study টাইমার', menu('FocusTimer')),
  tile('calendar-events', WEB.calendar, 'Your plans and events', 'calendar ক্যালেন্ডার', menu('MyCalendar')),
  tile('habits', WEB.habits, 'Build steady routines', 'habit daily অভ্যাস', menu('Habits')),
  tile('flashcards', WEB.flashcards, 'Remember what you study', 'cards', menu('Flashcards')),
  tile('fitness', WEB.health, 'Food, workouts and weight', 'diet calories স্বাস্থ্য', menu('FitnessDashboard')),
  tile('emotion-detector', WEB['emotion-detector'], 'See your mood live with the camera', 'happy sad', menu('EmotionDetector')),
  tile('heart-rate', WEB['heart-rate'], 'Check your pulse with the camera', 'heartbeat', menu('HeartRate')),
  tile('blood-pressure', WEB['blood-pressure'], 'Track it from your cuff', 'রক্তচাপ প্রেশার', menu('BloodPressure')),
  tile('recovery', WEB.recovery, 'Support to stay off drugs and smoking', 'addiction sober quit', menu('RecoveryHome'), {
    flag: 'recoveryEnabled',
    private: true,
  }),
  tile('wallet', WEB.wallet, 'Your coins', 'coin balance কয়েন টাকা', menu('Wallet'), { flag: 'walletEnabled' }),
  tile('personal-ai', WEB['personal-ai'], "Your assistant's name, memory and voice", 'assistant agent memory remember memories voice clone my voice talk সহকারী স্মৃতি মনে রাখো কণ্ঠ', menu('Settings', { tab: 'assistant' }), { flag: 'personalAi' }),
  tile('settings', WEB.settings, 'Change how Connect works', '', menu('Settings'), {
    // Not the Menu's words (theme, password…): those find the setting itself here.
    words: 'setting preferences options control সেটিংস',
  }),
  tile('facebook', APP.facebook, 'Facebook inside Connect', 'ফেসবুক', menu('Facebook')),
  tile('privateBrowser', APP.privateBrowser, 'A new identity for every visit', 'incognito anonymous', menu('PrivateBrowser')),
  tile('vpnBrowser', APP.vpnBrowser, 'Browse the web privately', 'vpn browser', menu('VpnBrowser')),
  tile('adBlocker', APP.adBlocker, 'Blocks ads on the whole phone', 'advert', menu('AdBlocker'), { androidOnly: true }),
  tile('maps', APP.maps, 'Google Maps', 'map ম্যাপ', menu('GoogleMaps')),
  tile('contacts', APP.contacts, 'Google Contacts', 'contact', menu('GoogleContacts')),
  tile('gmail', APP.gmail, 'Your email', 'ইমেইল', menu('GoogleMail')),
  tile('calendar', APP.calendar, 'Your Google events', 'google', menu('GoogleCalendar')),
  tile('drive', APP.drive, 'Google Drive', 'backup', menu('GoogleDrive')),
  tile('photos', APP.photos, 'Google Photos', 'photo picture', menu('GooglePhotos')),
  tile('about', APP.about, 'Version and updates', 'connect help', menu('About')),
];

const screen = (
  id: string,
  label: string,
  hint: string,
  faIcon: string,
  colors: [string, string],
  target: AppSearchTarget,
  words: string,
  extra?: Extra,
): AppSearchItem => ({ id: `screen:${id}`, kind: 'Screen', label, hint, faIcon, colors, target, words, ...extra });

const health = (id: string, label: string, hint: string, faIcon: string, name: string, words: string) =>
  screen(`health-${id}`, label, hint, faIcon, DEEP, menu(name), words, {
    section: 'Health fitness',
    tile: 'fitness',
  });

const recovery = (id: string, label: string, hint: string, faIcon: string, name: string, words: string) =>
  screen(`recovery-${id}`, label, hint, faIcon, DEEP, menu(name), words, {
    section: 'Recovery rehab',
    tile: 'recovery',
    flag: 'recoveryEnabled',
    private: true,
  });

const SCREENS: AppSearchItem[] = [
  screen('home', 'Home', 'News feed', 'home', MID, ['Home', { screen: 'HomeMain' }], 'feed news timeline posts হোম'),
  screen('menu', 'Menu', 'All apps', 'th', DARK, ['Menu', { screen: 'MenuHome' }], 'apps everything মেনু'),
  screen('stories', 'Stories', 'At the top of Home', 'photo-video', DEEP, ['Home', { screen: 'HomeMain' }], 'story status স্টোরি'),
  screen('requests', 'Connect requests', 'People who asked to connect', 'user-check', MID, connects, 'friend request accept pending রিকোয়েস্ট অনুরোধ'),
  screen('sent-requests', 'Sent requests', 'Requests you are waiting on', 'paper-plane', MID, connects, 'friend request pending connect'),
  screen('find-friends', 'Find friends', 'Suggestions for new connects', 'user-plus', MID, connects, 'add people suggestions know বন্ধু খুঁজুন'),
  screen('my-profile', 'My profile', 'Your page, as others see it', 'user', MID, menu('MyProfile'), 'me account page photo picture cover bio প্রোফাইল'),
  screen('my-posts', 'My posts', 'On your profile', 'stream', MID, menu('MyProfile', { tab: 'Posts' }), 'profile post'),
  screen('my-about', 'About me', 'Your details on your profile', 'id-card', MID, menu('MyProfile', { tab: 'About' }), 'bio details info profile'),
  screen('my-photos', 'My photos', 'On your profile', 'images', MID, menu('MyProfile', { tab: 'Images' }), 'pictures images album profile ছবি'),
  screen('my-videos', 'My videos', 'On your profile', 'video', MID, menu('MyProfile', { tab: 'Videos' }), 'clips profile'),
  screen('my-connects', 'My connects', 'Everyone you are connected with', 'user-friends', MID, menu('MyProfile', { tab: 'Connects' }), 'friends list profile'),
  // Any game's room ID works in any game's menu.
  screen('game-room', 'Join a game room', 'Type the room ID a friend gave you', 'key', MID, menu('LudoGame', { gameId: null, room: '' }), 'game room id code join play ludo chess carrom chor police call break 8 ball pool রুম আইডি'),
  screen('device-videos', 'Videos on this phone', 'Play your own videos', 'video', DEEP, menu('VideoLibrary'), 'device library files local gallery'),
  screen('subscription', 'Connect Plus', 'Your subscription', 'star', DEEP, menu('Subscriptions'), 'subscription subscribe premium plan upgrade', {
    tile: 'wallet',
    flag: 'subscriptionEnabled',
  }),

  health('meal', 'Log food', 'Health › meals and calories', 'utensils', 'FitnessMeal', 'meal eat calorie diet nutrition breakfast lunch dinner'),
  health('workout', 'Log workout', 'Health › exercise', 'dumbbell', 'FitnessWorkout', 'exercise gym run walk training'),
  health('weight', 'Log weight', 'Health › weight trend', 'weight', 'FitnessWeight', 'kg scale bmi'),
  health('progress', 'Fitness progress', 'Health › trends and insights', 'chart-line', 'FitnessProgress', 'stats chart report'),
  health('reminders', 'Fitness reminders', 'Health › water, meals, workouts', 'bell', 'FitnessReminders', 'water drink alarm'),
  health('coach', 'Fitness coach', 'Health › ask the AI coach', 'comment-dots', 'FitnessCoach', 'ai trainer advice'),
  health('ideas', 'Meal ideas', 'Health › food that fits your day', 'lightbulb', 'FitnessRecommendations', 'recipes food suggestions diet'),
  health('setup', 'Fitness plan', 'Health › your goal and targets', 'flag', 'FitnessOnboarding', 'goal target calories height age'),

  recovery('sos', 'Craving SOS', 'Recovery › help right now', 'life-ring', 'RecoverySos', 'urge emergency'),
  recovery('checkin', 'Daily check-in', 'Recovery › how today went', 'clipboard-check', 'RecoveryCheckIn', 'checkin sober'),
  recovery('coach', 'Recovery coach', 'Recovery › talk to Sathi', 'comments', 'RecoveryCoach', 'sathi counseling ai'),
  recovery('plan', 'Recovery plan', 'Recovery › my plan', 'map', 'RecoveryPlan', 'triggers reasons'),
  recovery('progress', 'Recovery progress', 'Recovery › days and money saved', 'chart-line', 'RecoveryProgress', 'streak sober days'),
  recovery('help', 'Get help', 'Recovery › helplines', 'hands-helping', 'RecoveryHelp', 'helpline emergency suicide doctor'),
  recovery('settings', 'Recovery settings', 'Recovery › reminders and language', 'cog', 'RecoverySettings', 'reminder'),
];

const feature = (
  id: string,
  label: string,
  hint: string,
  faIcon: string,
  colors: [string, string],
  words: string,
  opens: AppSearchAction | AppSearchTarget,
): AppSearchItem => ({
  id: `feature:${id}`,
  kind: 'Feature',
  label,
  hint,
  faIcon,
  colors,
  words,
  ...(typeof opens === 'string' ? { action: opens } : { target: opens }),
});

const FEATURES: AppSearchItem[] = [
  feature('create-post', 'Create post', 'Write something for your feed', 'pen', DEEP, 'new post write share status photo পোস্ট', 'create-post'),
  feature('create-story', 'Add to story', 'Share a photo for 24 hours', 'plus-circle', DEEP, 'new create story status স্টোরি', 'create-story'),
  feature('notifications', 'Notifications', 'See what is new', 'bell', DEEP, 'notification alerts bell নোটিফিকেশন', 'notifications'),
  feature('ai-agent', 'AI Agent', 'Ask anything, or tell it what to do', 'magic', DARK, 'assistant chatbot bot help এআই', 'ai-agent'),
  feature('ai-voice', 'Ask by voice', 'Talk to the AI Agent', 'microphone', DARK, 'speak talk assistant ai voice কথা', 'ai-voice'),
  feature('switch-account', 'Switch account', 'Or add another one', 'user-friends', MID, 'accounts change login multiple second অ্যাকাউন্ট', 'switch-account'),
  feature('logout', 'Log out', 'Leave this account on this phone', 'sign-out-alt', RED, 'logout sign out signout exit লগ আউট', 'logout'),
  // Things done inside a chat: they open Messages, and the hint says the rest.
  feature('calls', 'Voice and video calls', 'Open a chat, then tap the phone or the camera', 'phone', DEEP, 'call calling ring audio phone কল', chats),
  feature('call-captions', 'Live captions in calls', 'In a call, tap Captions to read what they say', 'closed-captioning', DEEP, 'caption captions subtitle subtitles transcript text deaf hearing call ক্যাপশন', chats),
  feature('secure-message', 'Secure message', "In a chat: vanishes after it's read", 'lock', DEEP, 'secret disappearing vanish private hidden', chats),
  feature('shared-media', 'Shared media', 'Open a chat, then User info', 'photo-video', DEEP, 'photos files links sent chat', chats),
  feature('person-sounds', 'Sounds for one person', 'Open a chat, then User info', 'music', DEEP, 'ringtone tone custom contact message sound', chats),
];

// Settings section -> icon (the same as on the website) and other words.
const SECTION_EXTRAS: Record<SettingsSectionId, { faIcon: string; words: string }> = {
  profile: { faIcon: 'user', words: 'edit details about me' },
  account: { faIcon: 'lock', words: 'security login sign' },
  privacy: { faIcon: 'shield-alt', words: 'safety private hide' },
  feed: { faIcon: 'stream', words: 'home posts' },
  notification: { faIcon: 'bell', words: 'notification alert alerts নোটিফিকেশন' },
  message: { faIcon: 'comments', words: 'chat message messages' },
  preference: { faIcon: 'sliders-h', words: 'preferences appearance language sounds' },
  permissions: { faIcon: 'key', words: 'allow access' },
  assistant: { faIcon: 'magic', words: 'ai agent assistant memory remember voice clone elevenlabs talk সহকারী স্মৃতি কণ্ঠ' },
  storage: { faIcon: 'hdd', words: 'space cache' },
};

const SECTIONS: AppSearchItem[] = SETTINGS_SECTIONS.map(({ id, title, hint }) => ({
  id: `settings:${id}`,
  kind: 'Settings',
  label: `${title} settings`,
  hint,
  faIcon: SECTION_EXTRAS[id].faIcon,
  colors: DARK,
  words: `${SECTION_EXTRAS[id].words} setting সেটিংস`,
  target: menu('Settings', { tab: id }),
  ...(id === 'assistant' ? { flag: 'personalAi' as const } : null),
}));

type SettingRow = [
  section: SettingsSectionId,
  /** Its row or card on the page. */
  focus: string,
  /** Its name in the search, where the page's own is too short to stand alone. */
  label: string,
  words: string,
  extra?: Extra,
];

const ANDROID: Extra = { androidOnly: true };
const IPHONE: Extra = { iosOnly: true };

const SETTING_ROWS: SettingRow[] = [
  ['profile', 'First name', 'First name', 'name change নাম'],
  ['profile', 'Surname', 'Surname', 'last family name নাম'],
  ['profile', 'Username', 'Username', 'user handle id link address'],
  ['profile', 'Nickname', 'Nickname', 'nick short name'],
  ['profile', 'Display name', 'Display name', 'comment name'],
  ['profile', 'Name in Bangla', 'Name in Bangla', 'bengali বাংলা নাম'],
  ['profile', 'Where you live now', 'Where you live now', 'present address city location home ঠিকানা'],
  ['profile', 'Home address', 'Home address', 'permanent village ঠিকানা'],
  ['profile', 'Education', 'Education', 'school college university degree study শিক্ষা'],
  ['profile', 'Work', 'Work', 'job company workplace office career কাজ চাকরি'],

  ['account', 'Accounts on this phone', 'Accounts on this phone', 'log out all multiple switch signed in'],
  ['account', 'Add another account', 'Add another account', 'second multiple switch new login'],
  ['account', 'Email', 'Email', 'e-mail mail address change ইমেইল'],
  ['account', 'Password', 'Password', 'pass code change reset পাসওয়ার্ড'],
  ['account', 'Face login', 'Face login', 'face id sign in camera recognition unlock'],
  ['account', 'Lock Connect', 'Lock Connect', 'app lock fingerprint pin passcode biometric security লক'],
  // An iPhone always uses Face ID or Touch ID, so it has no such row.
  ['account', 'Unlock', 'Unlock with fingerprint or face', 'biometric finger pin passcode screen lock', ANDROID],
  ['account', 'Phone lock sign-in', "Sign in with this phone's lock", 'fingerprint face pin passkey biometric login without password'],
  ['account', 'Delete account', 'Delete account', 'remove close deactivate erase ডিলিট মুছুন'],

  ['privacy', 'Who can see your posts', 'Who can see your posts', 'post visibility audience public private hide everyone only me stories videos'],
  ['privacy', 'Who can send you connect requests', 'Who can send you connect requests', 'friend request visibility block strangers'],
  ['privacy', 'Share my location', 'Share my location', 'location gps where hide map লোকেশন'],
  ['privacy', 'People nearby', 'People nearby', 'nearby near around close discover meet new popup কাছাকাছি আশেপাশে', { after: true }],
  ['privacy', 'Works without internet', 'Works without internet', 'offline no internet same wifi hotspot local network nearby chat call message walkie talkie ইন্টারনেট ছাড়া অফলাইন ওয়াইফাই', { after: true }],
  ['privacy', 'Call recording requests', 'Call recording requests', 'record recording call consent allow decline ask রেকর্ড কল', { after: true }],

  ['feed', 'Show posts', 'Show posts', 'feed order sort newest first best ranking recent videos watch'],
  ['feed', 'Topics you like', 'Topics you like', 'interests interest personalise personalize'],
  ['feed', 'Snoozed people', 'Snoozed people', 'snooze mute hide unfollow'],
  ['feed', 'Hidden posts', 'Hidden posts', 'hide unhide restore fewer videos not interested'],

  ['notification', 'New messages', 'New message alerts', 'notification push message mute'],
  ['notification', 'Connect requests', 'Connect request alerts', 'notification push friend'],
  ['notification', 'Accepted requests', 'Accepted request alerts', 'notification push friend'],
  ['notification', 'Emails', 'Emails from Connect', 'email notification unread unsubscribe stop'],
  ['notification', 'Other devices', 'Stop alerts on other devices', 'notification lost phone sold unregister remove'],
  ['notification', 'Stay connected in the background', 'Stay connected in the background', 'iphone background battery messages calls keep running sideload', { flag: 'iosStayConnected' }],

  ['message', "Show when I'm typing", "Show when I'm typing", 'typing indicator status'],
  ['message', 'Face mode', 'Face mode', 'emotion expression mood share camera auto react reaction'],
  ['message', 'Chat background', 'Chat background', 'wallpaper theme picture image'],

  ['preference', 'Theme', 'Theme', 'dark light mode night day black white blue green purple automatic appearance color colour থিম ডার্ক'],
  ['preference', 'Voice language', 'Voice language', 'language bangla bengali english speech typing ভাষা বাংলা'],
  ['preference', 'Ringtone', 'Ringtone', 'ring tone sound call music রিংটোন'],
  ['preference', 'Home screen widgets', 'Home screen widgets', 'widget connect ai assistant ask bar talk notes health ludo music shortcut add phone launcher উইজেট নোট স্বাস্থ্য লুডু গান', { flag: 'assistantWidgets' }],

  ['permissions', 'Microphone', 'Microphone permission', 'mic allow blocked voice not working মাইক্রোফোন'],
  ['permissions', 'Camera', 'Camera permission', 'allow blocked video not working ক্যামেরা'],
  ['permissions', 'Notifications', 'Notification permission', 'notifications allow blocked alerts not working'],
  ['permissions', 'Location', 'Location permission', 'gps allow blocked'],
  ['permissions', 'Photos and videos', 'Photos and videos permission', 'gallery media files allow blocked'],
  ['permissions', 'Full-screen call', 'Full-screen call', 'incoming call lock screen ring', ANDROID],
  ['permissions', 'Show over other apps', 'Show over other apps', 'incoming call overlay popup display on top', ANDROID],
  ['permissions', 'Background activity', 'Background activity', 'battery optimization unrestricted calls late missed not ringing', ANDROID],

  ['assistant', "Your assistant's name", "Your assistant's name", 'rename ai agent call me language style নাম', { flag: 'personalAi' }],
  ['assistant', 'Voice', "Your assistant's voice", 'clone my voice ready made phone speak allow connect কণ্ঠ', { flag: 'personalAi' }],
  ['assistant', 'Memory', "Your assistant's memory", 'memories remember forget delete pin search স্মৃতি মনে', { flag: 'personalAi' }],
  ['storage', 'Google Drive', 'Google Drive', 'backup chat files cloud keep connect disconnect'],
  ['storage', 'Use less data', 'Use less data', 'mobile data saver internet usage mb megabytes cellular low save package ইন্টারনেট ডাটা এমবি', IPHONE],
  ['storage', 'Temporary files', 'Clear temporary files', 'cache free space stuck refresh reload slow old'],
];

const SETTINGS: AppSearchItem[] = SETTING_ROWS.map(([section, focus, label, words, extra]) => {
  const title = SETTINGS_SECTIONS.find(({ id }) => id === section)!.title;
  return {
    id: `setting:${section}:${focus}`,
    kind: 'Setting',
    label,
    hint: `Settings › ${title}`,
    faIcon: SECTION_EXTRAS[section].faIcon,
    colors: DARK,
    words,
    section: `${title} settings`,
    target: menu('Settings', { tab: section, focus }),
    ...extra,
  };
});

export const APP_SEARCH_ITEMS: AppSearchItem[] = [
  ...TILES,
  ...SCREENS,
  ...FEATURES,
  ...SECTIONS,
  ...SETTINGS,
];

// Search entries of what the Google Play version leaves out, besides the Menu
// tiles in config/playLeftOut.ts (docs/google-play/README.md).
const LEFT_OUT_OF_PLAY = new Set([
  'screen:device-videos',
  'setting:privacy:Share my location',
  'setting:privacy:People nearby',
  'setting:permissions:Location',
  'setting:permissions:Photos and videos',
  'setting:permissions:Show over other apps',
]);

const isLeftOutOfPlay = (item: AppSearchItem): boolean =>
  PLAY_STORE && (LEFT_OUT_OF_PLAY.has(item.id) || Boolean(item.tile && isTileLeftOut(item.tile)));

/** What this phone, with these features switched on, can open. */
export const availableAppSearchItems = (
  os: string,
  flags: Partial<Record<AppSearchFlag, boolean>>,
): AppSearchItem[] =>
  APP_SEARCH_ITEMS.filter(
    (item) =>
      !isLeftOutOfPlay(item) &&
      !(item.androidOnly && os !== 'android') &&
      !(item.iosOnly && os !== 'ios') &&
      (!item.flag || Boolean(flags[item.flag])),
  );
