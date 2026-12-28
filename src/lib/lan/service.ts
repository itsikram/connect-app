// Connect without internet, put together for this phone: the hub (who is on
// this network), the relay (what goes to them), and the app's live events
// (services/socketService). One account at a time, the one in use.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import socketService from '../../services/socketService';
import { getActiveChat } from '../activeChat';
import api from '../api';
import { onChatForgotten } from '../chatRowActions';
import { native as phone } from '../connectShare/native';
import { uploadChatFile } from '../chatUpload';
import { lanAddresses } from '../ludo/lan/network';
import { createLanFiles } from './files';
import { createLanHub, type LanHub, type LanHubStatus, type LanPerson } from './hub';
import { setLanLine } from './line';
import { lanLinkNative } from './native';
import { loadKeys, loadPeople, savePeople, secureRandom } from './people';
import { phoneFiles, placeNow } from './phoneFiles';
import { createLanRelay, type LanRelay } from './relay';
import { createLanStore, type LanMessage, type LanStore, type MessageRef } from './store';

interface Running {
  me: LanPerson;
  people: Map<string, LanPerson>;
  store: LanStore;
  relay: LanRelay;
}

const NOTHING: LanHubStatus = { on: false, network: false, searching: false, remotes: [] };
const chatKey = (a: string, b: string) => `@chat_messages_${[a, b].sort().join('_')}`;

let running: Running | null = null;
let run = 0;
let blocked = new Set<string>();
let hub: LanHub | null = null;

const theHub = () => {
  hub ??= createLanHub({
    native: lanLinkNative,
    addresses: lanAddresses,
    random: secureRandom,
    onKnown: (key, person) => {
      if (!running) return;
      running.people.set(key, person);
      void savePeople(running.me.profileId, running.people).catch(() => {});
    },
    onMessage: (from, message) => running?.relay.receive(from, message),
    onLink: (person, linked) => {
      running?.relay.link(person, linked);
    },
  });
  return hub;
};

// -------------------------------------------------- the chats on this phone

const savedChat = async (me: string, peer: string): Promise<any[]> => {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(chatKey(me, peer))) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const is = (ref: MessageRef) => (message: any) =>
  Boolean(message && ((ref.id && String(message._id) === ref.id) || (ref.tempId && message.tempId === ref.tempId)));

const findMessage = async (me: string, store: LanStore, ref: MessageRef, peer?: string) => {
  // The saved chat first: it has the server's version when there is one.
  const chat = peer || getActiveChat();
  const saved = chat ? (await savedChat(me, chat)).find(is(ref)) : null;
  return saved || store.get(ref) || null;
};
const changeSaved = async (me: string, peer: string, ref: MessageRef, change: object | null) => {
  const list = await savedChat(me, peer);
  if (!list.some(is(ref))) return;
  const next = change ? list.map((message) => (is(ref)(message) ? { ...message, ...change } : message)) : list.filter((message) => !is(ref)(message));
  await AsyncStorage.setItem(chatKey(me, peer), JSON.stringify(next));
};

const uploadLater = async (uri: string, message: LanMessage): Promise<string> => {
  const name = uri.split('/').pop() || 'file';
  if (message.messageType === 'audio') {
    const form: any = new FormData();
    form.append('file', { uri, name, type: 'audio/mp4' });
    form.append('recipient', message.receiverId);
    const response = await api.post('/upload/chat/voice', form);
    const url = response?.data?.secure_url || response?.data?.url;
    if (!url) throw new Error('Upload failed');
    return String(url);
  }
  return uploadChatFile(/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(name) ? 'image' : 'file', { uri, name }, message.receiverId);
};

// ------------------------------------------------------------- the service

const learn = (data: any) => running?.relay.learn(data?.updatedMessage || data);
/** Also after a break too short for the app to notice: what was kept for the server goes now. */
const serverBack = () => void running?.relay.serverChanged();

const stop = () => {
  run += 1;
  const old = running;
  running = null;
  socketService.setLocalLink(null);
  ['newMessage', 'newMessageToUser', 'messageSent'].forEach((event) => socketService.off(event, learn));
  socketService.off('connect', serverBack);
  hub?.stop();
  old?.relay.stop();
  void old?.store.flush();
  lanLinkNative.keepAlive(false);
};

export const lan = {
  supported: lanLinkNative.supported && Platform.OS !== 'web',

  async start(me: LanPerson) {
    if (!lan.supported || !me.profileId) return;
    if (running?.me.profileId === me.profileId) return lan.updateMe(me);
    stop();
    const mine = run;
    const [keys, people] = await Promise.all([loadKeys(me.profileId).catch(() => null), loadPeople(me.profileId)]);
    if (!keys || mine !== run) return undefined;
    const store = createLanStore({ storage: AsyncStorage, profileId: me.profileId, placeOf: placeNow });
    const theirHub = theHub();
    const files = createLanFiles({
      fs: phoneFiles,
      send: theirHub.send,
      newId: () => phone.randomText(20) || `${Date.now()}${Math.random().toString(36).slice(2)}`,
    });
    const now: Running = {
      me,
      people,
      store,
      relay: createLanRelay({
        me: () => now.me,
        hub: theirHub,
        store,
        files,
        serverOnline: () => socketService.isSocketConnected(),
        deliver: (event, ...payload) => socketService.deliver(event, ...payload),
        toServer: (event, data, ack) => void socketService.emitIfConnected(event, data, ack),
        findMessage: (ref, peer) => findMessage(me.profileId, store, ref, peer),
        changeSaved: (peer, ref, change) => changeSaved(me.profileId, peer, ref, change),
        upload: uploadLater,
        isBlocked: (profileId) => blocked.has(profileId),
        takeWaiting: (profileId) =>
          socketService.takePending((one) => one.event === 'sendMessage' && !one.data?.secure && String(one.data?.receiverId) === profileId),
      }),
    };
    running = now;
    socketService.setLocalLink(now.relay);
    ['newMessage', 'newMessageToUser', 'messageSent'].forEach((event) => socketService.on(event, learn));
    socketService.on('connect', serverBack);
    theirHub.setServerOnline(socketService.isSocketConnected());
    await store.loaded;
    if (mine !== run) return undefined;
    await theirHub.start({ me, keys, known: people });
    if (mine === run) void now.relay.serverChanged();
    return undefined;
  },
  stop,

  updateMe(me: LanPerson) {
    if (!running || running.me.profileId !== me.profileId) return;
    if (running.me.name === me.name && running.me.pic === me.pic) return;
    running.me = me;
    hub?.updateMe(me);
  },
  setBlocked(ids: string[]) {
    blocked = new Set(ids.map(String));
  },
  /** The Connect server is reachable, or not. */
  setServerOnline(online: boolean) {
    hub?.setServerOnline(online);
    void running?.relay.serverChanged();
  },
  setShown: (on: boolean) => hub?.setShown(on),
  /** Stays reachable for friends on this network while the app is off the screen (Android). */
  keepReachable(on: boolean) {
    hub?.setKeptAlive(on);
    lanLinkNative.keepAlive(on, theHub().people().length > 0, 'Connect works without internet', 'Friends on this Wi-Fi can call and message you');
  },
  setBrowsing: (on: boolean) => hub?.setBrowsing(on),
  networkChanged: () => hub?.networkChanged(),

  getStatus: (): LanHubStatus => hub?.getStatus() || NOTHING,
  subscribe: (fn: () => void) => theHub().subscribe(fn),
  ask: (key: string) => hub?.ask(key) || false,
  answer: (key: string, same: boolean) => hub?.answer(key, same),
  forget(profileId: string) {
    if (!running) return;
    [...running.people].filter(([, person]) => person.profileId === profileId).forEach(([key]) => running!.people.delete(key));
    void savePeople(running.me.profileId, running.people).catch(() => {});
    hub?.knownChanged();
  },
  knownPeople: () => (running ? [...new Map([...running.people.values()].map((person) => [person.profileId, person])).values()] : []),

  /** Their phone is on this network and linked. */
  isLinked: (profileId: string) => Boolean(hub?.isLinked(profileId)),
  /** Linked, and the server cannot connect the two of us. */
  viaLan: (profileId: string) => Boolean(running?.relay.viaLan(String(profileId))),
  /** A call that runs between the two phones only; never one that the server rang. */
  isLanCall: (channelName: string) => Boolean(running?.relay.calls.isLanCall(channelName)),
  sendRtc(channelName: string, data: unknown) {
    const peer = running?.relay.calls.peerOf(channelName);
    if (peer) void running!.relay.rtc(peer, channelName, data);
  },
  messagesWith: async (profileId: string): Promise<LanMessage[]> => {
    if (!running) return [];
    await running.store.loaded;
    return running.store.of(profileId);
  },
  /** The server's version of a chat came in: what the phones had is the same message. */
  learnAll: (messages: any[]) => messages.forEach((message) => running?.relay.learn(message)),
  /** This message went over the local network already, under this name. */
  had: (tempId?: string) => Boolean(tempId && running?.store.has(String(tempId))),
  /** ...and it was read then. */
  sawIt: (tempId?: string) => Boolean(tempId && running?.store.wasRead(String(tempId))),
};
onChatForgotten((profileId) => running?.store.clear(profileId));
setLanLine({
  viaLan: lan.viaLan,
  subscribe: lan.subscribe,
  isLocalCall: lan.isLanCall,
  sendSignal: lan.sendRtc,
  onSignal(fn) {
    socketService.on('lan:rtc', fn);
    return () => socketService.off('lan:rtc', fn);
  },
});
