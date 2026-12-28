import { useEffect } from 'react';
import { Alert, DeviceEventEmitter, Linking, NativeModules, Platform } from 'react-native';
import { getAccounts } from './accountVault';
import { takeRestartMark } from './accountOpen';
import api from './api';
import { APP_LINK_OPENS, requestSearch } from './appLinkSignals';
import { isAppLockClear, subscribeAppLockState } from './appLockState';
import { appLinkTarget, isAppLink, webAddress, type ProfileTab } from './appLinkTargets';
import { navigate } from './navigationService';

// Links to the website open here instead of in the browser.
//   Android: AppLinkActivity (android/.../links) gets them and keeps the last
//            one until it is taken here.
//   iPhone:  "universal links" (associatedDomains in app.json), which need the
//            app to be signed by a paid Apple account, and connect:// links.
// Which screen belongs to which address: appLinkTargets.ts.

type AndroidLinks = {
  take(): Promise<string | null>;
  openInBrowser(link: string): Promise<boolean>;
};
const android: AndroidLinks | null = Platform.OS === 'android' ? NativeModules.AppLinks || null : null;

const openInBrowser = async (link: string) => {
  const address = webAddress(link);
  try {
    if (!(await android?.openInBrowser(address))) await Linking.openURL(address);
  } catch {
    Alert.alert('Link unavailable', 'Connect could not open this link.');
  }
};

// Looking a person up takes a moment: only the last link that was opened counts.
let lastOpened = 0;

const openPerson = async (link: string, who: string, chat: boolean, tab?: ProfileTab) => {
  const opened = lastOpened;
  let person: any;
  try {
    person = (await api.get('/profile', { params: { profileId: who, lite: 1 } })).data;
  } catch (error: any) {
    if (opened !== lastOpened) return;
    if (error?.response?.status !== 404) {
      Alert.alert('Link not opened', 'Check your internet connection and try again.');
      return;
    }
  }
  if (opened !== lastOpened) return;
  if (!person?._id) {
    // Nobody has that name: it may be a page the website got after this
    // version of the app was made.
    void openInBrowser(link);
    return;
  }
  const id = String(person._id);
  if (id === getAccounts().active?.profileId) {
    if (chat) navigate('Message', { screen: 'MessageList' });
    else navigate('Menu', { screen: 'MyProfile', initial: false, ...(tab ? { params: { tab } } : {}) });
  } else if (chat) {
    navigate('Message', {
      screen: 'SingleMessage',
      initial: false,
      params: { connect: { _id: id, fullName: person.fullName || '', profilePic: person.profilePic || '' } },
    });
  } else {
    navigate('Home', { screen: 'ConnectProfile', initial: false, params: { connectId: id } });
  }
};

/** Opens a link to our website in the app; false when it is another link. */
export function openAppLink(link: string): boolean {
  const target = appLinkTarget(link);
  if (!target) return false;
  lastOpened += 1;
  // Whatever covers the page: the search, a story, the assistant.
  if (target.kind !== 'browser') DeviceEventEmitter.emit(APP_LINK_OPENS);
  if (target.kind === 'screen') navigate(target.tab, target.params);
  else if (target.kind === 'person') void openPerson(link, target.who, target.chat, target.tab);
  else if (target.kind === 'search') {
    // The search belongs to the header, which not every page has. Where there is
    // one, stay: the header of a page that is being left would open it unseen.
    if (!requestSearch(target.text)) navigate('Home', { screen: 'HomeMain' });
  }
  else void openInBrowser(link);
  return true;
}

// A link that waits here: always on the iPhone; on Android only when the app
// locked just after it was taken from the native side.
let held: { link: string; since: number } | null = null;
const MAX_AGE_MS = 10 * 60_000;
const hold = (link: string) => {
  held = { link, since: Date.now() };
};
const takeHeld = () => {
  const waiting = held;
  held = null;
  return waiting && Date.now() - waiting.since < MAX_AGE_MS ? waiting.link : null;
};

const takeLink = async (): Promise<string | null> => {
  try {
    return (await android?.take()) || takeHeld();
  } catch {
    return takeHeld();
  }
};

let askedForFirstLink = false;
/** iPhone: the link that started the app. It stays the same until the app is closed. */
const holdFirstLink = async () => {
  if (askedForFirstLink) return;
  askedForFirstLink = true;
  const link = await Linking.getInitialURL().catch(() => null);
  // Switching accounts starts the app's code again; the link was used before.
  if (await takeRestartMark()) return;
  if (link && isAppLink(link) && !held) hold(link);
};

/**
 * Opens links once someone is signed in and the app is not locked (or about to
 * be: see appLockState.ts). Until then the last one waits, for ten minutes.
 */
export function useAppLinks(signedIn: boolean): void {
  // Also while signed out: the iPhone tells about a link only once.
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const links = Linking.addEventListener('url', ({ url }) => {
      if (!url || !isAppLink(url)) return;
      hold(url);
      DeviceEventEmitter.emit('AppLinkReceived');
    });
    return () => links.remove();
  }, []);

  useEffect(() => {
    if (!signedIn || Platform.OS === 'web') return undefined;
    let active = true;
    const open = async () => {
      if (!isAppLockClear()) return;
      const link = await takeLink();
      if (!link) return;
      if (active && isAppLockClear()) openAppLink(link);
      else hold(link);
    };
    const received = DeviceEventEmitter.addListener('AppLinkReceived', open);
    // Unlocked, or back in front.
    const unlocked = subscribeAppLockState(open);
    if (Platform.OS === 'ios') void holdFirstLink().then(open);
    else void open();
    return () => {
      active = false;
      received.remove();
      unlocked();
    };
  }, [signedIn]);
}
