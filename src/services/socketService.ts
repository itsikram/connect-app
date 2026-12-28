import { initializeSocket, getSocket, disconnectSocket } from '../socket/socket';
import { thisPhonesPushToken } from '../lib/pushTokenStorage';

const CALL_REPLIES = ['answer-call', 'audio-call-reject', 'video-call-reject'];

type Pending = { event: string; data: any; ack?: (...args: any[]) => void };

/** Phones on the same network (lib/lan): takes what the server cannot pass on now. */
export interface LocalLink {
  /** True when it took the event; false leaves it to the server. */
  emit(event: string, data: any, ack?: (...args: any[]) => void): boolean;
}

class SocketService {
  private socket: any = null;
  private localLink: LocalLink | null = null;
  private isConnecting: boolean = false;
  // Read ahead: a call must not wait for it when it is answered.
  private pushToken = '';

  constructor() {
    this.readPushToken();
  }

  private readPushToken(): void {
    thisPhonesPushToken().then((token) => { this.pushToken = token; });
  }

  private pendingEmits: Pending[] = [];
  private registeredListeners: { event: string; callback: (...args: any[]) => void }[] = [];

  private attachRegisteredListeners = (): void => {
    if (!this.socket) return;
    this.registeredListeners.forEach(({ event, callback }) => {
      try {
        this.socket.off(event, callback);
        this.socket.on(event, callback);
      } catch (e) {
        console.warn('Failed to attach listener for event:', event, e);
      }
    });
  };

  // Send everything queued while offline, in order.
  private flushPendingEmits = (): void => {
    if (!this.socket || !this.socket.connected || this.pendingEmits.length === 0) return;
    const toFlush = [...this.pendingEmits];
    this.pendingEmits = [];
    toFlush.forEach(({ event, data, ack }) => {
      try {
        if (typeof ack === 'function') {
          this.socket.emit(event, data, ack);
        } else {
          this.socket.emit(event, data);
        }
      } catch (e) {
        console.warn('Failed to emit queued event:', event, e);
      }
    });
  };

  private handleSocketConnect = (): void => {
    this.readPushToken(); // it can have changed since
    this.attachRegisteredListeners();
    this.flushPendingEmits();
  };

  // Take ownership of the underlying socket.io client. Called on success AND
  // on an initial connect timeout: socket.io keeps retrying in the background,
  // and previously the service never picked that socket up, so listeners were
  // never attached and queued messages were never sent until an app restart.
  private adoptSocket = (s: any): void => {
    if (!s) return;
    if (this.socket !== s) {
      this.socket = s;
    }
    this.attachRegisteredListeners();
    this.socket.off('connect', this.handleSocketConnect);
    this.socket.on('connect', this.handleSocketConnect);
  };

    async connect(profileId: string): Promise<void> {
    if (this.socket && this.socket.connected) {
      if (__DEV__) {
        console.log('✅ Socket already connected');
      }
      this.attachRegisteredListeners();
      return;
    }

    if (this.isConnecting) {
      if (__DEV__) {
        console.log('⏳ Socket connection already in progress');
      }
      return;
    }

    try {
      this.isConnecting = true;
      if (__DEV__) {
        console.log('🔌 Starting socket connection with profileId:', profileId);
      }
      const connectedSocket = await initializeSocket(profileId);
      if (__DEV__) {
        console.log('✅ Socket connected successfully in socketService');
      }

      this.adoptSocket(connectedSocket);
      // Then flush any queued emits
      this.flushPendingEmits();
    } catch (error) {
      // Always log connection failures as they're important
      console.error('Failed to connect socket:', error);
      // The socket.io client keeps reconnecting on its own; adopt it so the
      // app recovers (listeners + queued emits) as soon as it connects.
      const pendingSocket = getSocket();
      if (pendingSocket) this.adoptSocket(pendingSocket);
      throw error;
    } finally {
      this.isConnecting = false;
    }
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.off('connect', this.handleSocketConnect);
      disconnectSocket();
      this.socket = null;
      console.log('Socket disconnected');
    }
    this.pendingEmits = [];
  }

  emit(event: string, data: any, ack?: (...args: any[]) => void): void {
    if (this.localLink) {
      let taken = false;
      try {
        taken = this.localLink.emit(event, data, ack);
      } catch (e) {
        console.warn('Local network: could not send', event, e);
      }
      if (taken) return;
    }
    // Which phone answered or declined, so that my others stop ringing.
    if (CALL_REPLIES.includes(event)) data = { ...data, pushToken: this.pushToken };
    if (this.socket && this.socket.connected) {
      if (event === 'emotion_change') {
        console.log('[SocketService] 📡 Sending emotion_change on connected socket', {
          socketId: this.socket.id,
          profileId: data?.profileId,
          connectId: data?.connectId,
          emotion: data?.emotion,
          expression: data?.expression,
        });
      }
      if (typeof ack === 'function') {
        this.socket.emit(event, data, ack);
      } else {
        this.socket.emit(event, data);
      }
      return;
    }

    // Queue the emit and attempt to flush on next connect
    if (event === 'emotion_change') {
      console.warn('[SocketService] ⏳ Queuing emotion_change because application socket is disconnected', {
        hasSocket: Boolean(this.socket),
        socketId: this.socket?.id,
        profileId: data?.profileId,
        connectId: data?.connectId,
        emotion: data?.emotion,
        expression: data?.expression,
        queuedEvents: this.pendingEmits.length + 1,
      });
    }
    // Flushed by handleSocketConnect on the next (re)connect.
    this.pendingEmits.push({ event, data, ack });
  }

  on(event: string, callback: (...args: any[]) => void): void {
    const already = this.registeredListeners.some(
      (l) => l.event === event && l.callback === callback,
    );
    if (!already) {
      this.registeredListeners.push({ event, callback });
    }
    if (this.socket) {
      this.socket.on(event, callback);
    }
  }

  off(event: string, callback?: (...args: any[]) => void): void {
    if (callback) {
      this.registeredListeners = this.registeredListeners.filter(
        (l) => !(l.event === event && l.callback === callback),
      );
      this.socket?.off(event, callback);
    } else {
      this.registeredListeners = this.registeredListeners.filter((l) => l.event !== event);
      this.socket?.off(event);
    }
  }

  setLocalLink(link: LocalLink | null): void {
    this.localLink = link;
  }

  // An event for the app's own listeners, as if the server had sent it.
  deliver(event: string, ...payload: any[]): void {
    this.registeredListeners
      .filter((l) => l.event === event)
      .forEach(({ callback }) => {
        try {
          callback(...payload);
        } catch (e) {
          console.warn('Listener failed for event:', event, e);
        }
      });
  }

  // What still waits for the server and can go another way now.
  takePending(wanted: (one: Pending) => boolean): Pending[] {
    const taken = this.pendingEmits.filter(wanted);
    if (taken.length) this.pendingEmits = this.pendingEmits.filter((one) => !taken.includes(one));
    return taken;
  }

  // The network under the socket is gone, but it has not noticed yet (that can
  // take 45 s): close it, so the app knows, and let it reconnect by itself.
  dropDeadConnection(): void {
    try {
      this.socket?.io?.engine?.close();
    } catch (e) {
      console.warn('Could not close the dead connection', e);
    }
  }

  isSocketConnected(): boolean {
    return this.socket ? this.socket.connected : false;
  }

  joinChat(user1: string, user2: string): void {
    const room = [user1, user2].sort().join('_');
    this.emit('startChat', { user1, user2 });
    this.emit('joinRoom', room);
  }

  joinRoom(roomId: string): void {
    this.emit('joinRoom', roomId);
  }

  sendMessage(room: string, senderId: string, receiverId: string, message: string, attachment?: any, parent?: string): void {
    this.emit('sendMessage', {
      room,
      senderId,
      receiverId,
      message,
      attachment,
      parent,
      messageType: 'text',
    });
  }

  loadMessages(myId: string, connectId: string, skip: number): void {
    this.emit('loadMessages', { myId, connectId, skip });
  }

  markMessageAsSeen(message: any): void {
    this.emit('seenMessage', message);
  }

  setTyping(room: string, isTyping: boolean, type: string, receiverId: string, senderId?: string): void {
    this.emit('typing', { room, isTyping, type, receiverId, senderId });
  }

  fetchMessages(profileId: string): void {
    this.emit('fetchMessages', profileId);
  }

  updateCallStatus(to: string, status: string): void {
    this.emit('update-call-status', { to: String(to), status });
  }

  updateLastLogin(userId: string): void {
    this.emit('update-last-login', { userId });
  }

  // The server answers with 'is_active' (isActive, lastSeen, profileId).
  checkUserActive(profileId: string, myId: string): void {
    this.emit('is_active', { profileId, myId });
  }

  // Send only on a live connection (never queued): used for presence, where a
  // stale "away"/"active" replayed on reconnect would be wrong.
  emitIfConnected(event: string, data?: any, ack?: (...args: any[]) => void): boolean {
    if (!this.socket || !this.socket.connected) return false;
    if (typeof ack === 'function') this.socket.emit(event, data, ack);
    else this.socket.emit(event, data);
    return true;
  }

  // Reconnect now (e.g. app came to the foreground) instead of waiting for
  // socket.io's backoff.
  reconnectNow(): void {
    const s = this.socket || getSocket();
    if (s && !s.connected) {
      try {
        s.connect();
      } catch (e) {
        console.warn('Socket reconnect failed', e);
      }
    }
  }

  // Video call methods
  startVideoCall(to: string, channelName: string): void {
    this.emit('video-call', { to: String(to), channelName, isAudio: false });
  }

  answerVideoCall(to: string, channelName: string): void {
    this.emit('answer-call', { to: String(to), channelName, isAudio: false });
  }


  endAudioCall(connectId: string, channelName?: string, action?: string): void {
    if(action === 'reject') {
      this.emit('audio-call-reject', { to: connectId, channelName: channelName || '' });
    } else if(action === 'cancel') {
      this.emit('audio-call-cancel', { to: connectId, channelName: channelName || '' });
    }else {
      this.emit('audio-call-end', { to: connectId, channelName: channelName || '' });
    }
  }

  endVideoCall(connectId: string, channelName?: string, action?: string): void {
    if(action === 'reject') {
      this.emit('video-call-reject', { to: connectId, channelName: channelName || '' });
    } else if(action === 'cancel') {
      this.emit('video-call-cancel', { to: connectId, channelName: channelName || '' });
    }else {
      this.emit('video-call-end', { to: connectId, channelName: channelName || '' });
    }
  }

  // Audio call methods
  startAudioCall(to: string, channelName: string): void {
    this.emit('audio-call', { to: String(to), channelName, isAudio: true });
  }

  answerAudioCall(to: string, channelName: string): void {
    this.emit('answer-call', { to: String(to), channelName, isAudio: true });
  }



  // Filter methods
  applyVideoFilter(to: string, filter: string): void {
    this.emit('filter-video', { to, filter });
  }
}

export default new SocketService();
