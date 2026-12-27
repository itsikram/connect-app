import { sizedImage } from '../lib/imageUrl';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  Image,
  Modal,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSocket } from '../contexts/SocketContext';
import { useAppLockShown } from '../lib/appLockState';
import { emitStartAudioCall } from '../lib/callEvents';
import { isCallBusy, newCallChannelName } from '../lib/callSession';
import {
  SCREEN_SHARE_EVENTS,
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  ScreenShareRequestDetail,
  canShareScreen,
  expectScreenShareCall,
  findScreenShareCallWith,
  setPendingShare,
} from '../lib/screenShare';

type IncomingRequest = {
  requestId: string;
  from: string;
  fromName?: string;
  fromProfilePic?: string;
  channelName?: string;
  localExpiresAt: number;
};

type Outgoing = { peerId: string; name: string; requestId: string | null };

// Android: a toast. iOS has none, so only the messages that matter alert.
function notify(message: string, important = false) {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.LONG);
  else if (important) Alert.alert('Screen sharing', message);
}

/**
 * "Request screen share" both ways, and "Share screen" from the chat menu,
 * for the whole app (mounted next to AudioCall / VideoCall).
 *  - Being asked: "<name> is asking you to share your screen" with Accept /
 *    Decline. Accept shares into the call with them, starting a voice call
 *    if there is none.
 *  - Asking: sends the request; tells me when it is declined or unanswered.
 */
export default function ScreenShareRequests({ myId }: { myId: string }) {
  const { emit, on, off } = useSocket();
  const [incoming, setIncoming] = useState<IncomingRequest[]>([]);
  const [outgoing, setOutgoing] = useState<Record<string, Outgoing>>({});
  const outgoingRef = useRef(outgoing);
  outgoingRef.current = outgoing;
  const supported = canShareScreen();
  const appLocked = useAppLockShown();

  const removeOutgoing = useCallback((peerId: string) => {
    setOutgoing((prev) => {
      if (!prev[peerId]) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  /** Share my screen with peer: into our call, or a new voice call. */
  const shareWith = useCallback((detail: ScreenShareRequestDetail) => {
    const peerId = String(detail.peerId);
    if (!canShareScreen()) {
      Alert.alert('Screen sharing', SCREEN_SHARE_UNSUPPORTED_MESSAGE);
      return false;
    }
    const call = findScreenShareCallWith(peerId);
    if (call) {
      call.share();
      return true;
    }
    if (isCallBusy()) {
      Alert.alert('Screen sharing', 'Finish your current call to share your screen with someone else.');
      return false;
    }
    // AudioCall registers the call, takes this and shares once connected.
    setPendingShare(peerId);
    emitStartAudioCall({
      to: peerId,
      channelName: newCallChannelName(myId, peerId),
      calleeName: detail.peerName || 'Connect',
      calleeProfilePic: detail.peerPic,
    });
    return true;
  }, [myId]);

  useEffect(() => {
    const onShareWith = (detail: ScreenShareRequestDetail) => {
      if (detail?.peerId) shareWith(detail);
    };
    const onRequest = (detail: ScreenShareRequestDetail) => {
      if (!detail?.peerId) return;
      const peerId = String(detail.peerId);
      const name = detail.peerName || 'them';
      if (outgoingRef.current[peerId]) {
        notify(`You already asked ${name}. Waiting for an answer…`);
        return;
      }
      setOutgoing((prev) => ({ ...prev, [peerId]: { peerId, name: detail.peerName || '', requestId: null } }));
      emit('screen-share-request', { to: peerId, channelName: detail.channelName || undefined });
    };
    const subShare = DeviceEventEmitter.addListener(SCREEN_SHARE_EVENTS.SHARE_WITH, onShareWith);
    const subRequest = DeviceEventEmitter.addListener(SCREEN_SHARE_EVENTS.REQUEST, onRequest);
    return () => {
      subShare.remove();
      subRequest.remove();
    };
  }, [emit, shareWith]);

  useEffect(() => {
    const nameOf = (peerId: string) => outgoingRef.current[peerId]?.name || 'They';

    const onStatus = ({ to, requestId, status }: any = {}) => {
      if (!to) return;
      const peerId = String(to);
      if (status === 'sent' || status === 'pending') {
        setOutgoing((prev) => ({
          ...prev,
          [peerId]: { ...(prev[peerId] || { peerId, name: '' }), requestId: requestId || null },
        }));
        if (status === 'sent') notify(`Asked ${outgoingRef.current[peerId]?.name || 'them'} to share their screen`);
        else notify(`You already asked ${outgoingRef.current[peerId]?.name || 'them'}. Waiting for an answer…`);
      } else if (status === 'offline') {
        notify(`${nameOf(peerId)} isn't online right now.`, true);
        removeOutgoing(peerId);
      } else {
        removeOutgoing(peerId);
      }
    };
    const onResponse = ({ from, status }: any = {}) => {
      if (!from) return;
      const peerId = String(from);
      if (!outgoingRef.current[peerId]) return; // I did not ask
      const name = nameOf(peerId);
      removeOutgoing(peerId);
      if (status === 'accepted') {
        if (!findScreenShareCallWith(peerId)) expectScreenShareCall(peerId);
        notify(`${name} accepted. Their screen will appear shortly.`);
      } else if (status === 'declined') {
        Alert.alert('Request declined', `${name} didn't share their screen.`);
      } else if (status === 'timeout') {
        notify(`${name} didn't answer your screen share request.`, true);
      }
    };
    const onIncomingRequest = (req: any = {}) => {
      if (!req.requestId || !req.from) return;
      setIncoming((prev) => [
        ...prev.filter((r) => r.requestId !== req.requestId && r.from !== String(req.from)),
        {
          requestId: String(req.requestId),
          from: String(req.from),
          fromName: req.fromName,
          fromProfilePic: req.fromProfilePic,
          channelName: req.channelName,
          localExpiresAt: Date.now() + 32000,
        },
      ]);
    };
    const onCancelled = ({ requestId }: any = {}) => {
      if (!requestId) return;
      setIncoming((prev) => prev.filter((r) => r.requestId !== String(requestId)));
    };
    on('screen-share-request-status', onStatus);
    on('screen-share-request-response', onResponse);
    on('screen-share-request', onIncomingRequest);
    on('screen-share-request-cancelled', onCancelled);
    return () => {
      off('screen-share-request-status', onStatus);
      off('screen-share-request-response', onResponse);
      off('screen-share-request', onIncomingRequest);
      off('screen-share-request-cancelled', onCancelled);
    };
  }, [on, off, removeOutgoing]);

  // A popup whose cancel never arrived (offline meanwhile) goes away anyway.
  useEffect(() => {
    if (!incoming.length) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      setIncoming((prev) => prev.filter((r) => r.localExpiresAt > now));
    }, 2000);
    return () => clearInterval(timer);
  }, [incoming.length]);

  const current = incoming[0] || null;

  const respond = (req: IncomingRequest, accepted: boolean, reason?: string) => {
    emit('screen-share-response', {
      to: req.from,
      requestId: req.requestId,
      accepted,
      ...(reason ? { reason } : {}),
    });
    setIncoming((prev) => prev.filter((r) => r.requestId !== req.requestId));
  };

  const accept = () => {
    if (!current) return;
    if (!supported) {
      Alert.alert('Screen sharing', SCREEN_SHARE_UNSUPPORTED_MESSAGE);
      return;
    }
    const req = current;
    respond(req, true);
    shareWith({ peerId: req.from, peerName: req.fromName, peerPic: req.fromProfilePic });
  };

  const decline = () => {
    if (!current) return;
    respond(current, false, supported ? undefined : 'unsupported');
  };

  const cancelOutgoing = (peerId: string) => {
    const entry = outgoingRef.current[peerId];
    emit('screen-share-request-cancel', { to: peerId, ...(entry?.requestId ? { requestId: entry.requestId } : {}) });
    removeOutgoing(peerId);
  };

  const waiting = Object.values(outgoing);

  return (
    <>
      {waiting.length ? (
        <View style={styles.waitingWrap} pointerEvents="box-none">
          {waiting.map((w) => (
            <View key={w.peerId} style={styles.waiting} accessibilityLiveRegion="polite">
              <Text style={styles.waitingText} numberOfLines={1}>
                Waiting for {w.name || 'them'} to share their screen…
              </Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => cancelOutgoing(w.peerId)}>
                <Text style={styles.cancel}>Cancel</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}
      <Modal visible={!!current && !appLocked} transparent animationType="fade" onRequestClose={decline} statusBarTranslucent>
        <View style={styles.backdrop}>
          {current ? (
            <View style={styles.card} accessibilityRole="alert">
              <View style={styles.row}>
                {current.fromProfilePic ? (
                  <Image source={{ uri: sizedImage(current.fromProfilePic, 48) }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatar, styles.avatarEmpty]} />
                )}
                <Text style={styles.title}>
                  <Text style={styles.bold}>{current.fromName || 'Someone'}</Text> is asking you to share your screen
                </Text>
              </View>
              {!supported ? <Text style={styles.note}>{SCREEN_SHARE_UNSUPPORTED_MESSAGE}</Text> : null}
              <View style={styles.actions}>
                <TouchableOpacity accessibilityRole="button" style={[styles.btn, styles.decline]} onPress={decline}>
                  <Text style={styles.declineText}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !supported }}
                  style={[styles.btn, styles.accept, !supported && styles.disabled]}
                  onPress={accept}
                >
                  <Text style={styles.acceptText}>Accept</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 16,
    paddingBottom: 48,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  card: {
    backgroundColor: '#1f2c34',
    borderRadius: 18,
    padding: 18,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  avatarEmpty: { backgroundColor: '#3b4a54' },
  title: { flex: 1, color: '#e7eef1', fontSize: 16, lineHeight: 22 },
  bold: { fontWeight: '700' },
  note: { color: '#aebac1', fontSize: 13, marginTop: 10, lineHeight: 18 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 18 },
  btn: { borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10 },
  decline: { backgroundColor: 'rgba(255,255,255,0.1)' },
  declineText: { color: '#e7eef1', fontWeight: '600', fontSize: 15 },
  accept: { backgroundColor: '#00a884' },
  acceptText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  disabled: { opacity: 0.45 },
  waitingWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 96,
    zIndex: 20000,
    elevation: 20000,
    alignItems: 'center',
  },
  waiting: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    backgroundColor: '#1f2c34',
    borderRadius: 999,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    marginTop: 8,
    gap: 10,
  },
  waitingText: { color: '#e7eef1', fontSize: 14, flexShrink: 1 },
  cancel: { color: '#12c8ea', fontWeight: '700', fontSize: 14, paddingHorizontal: 6 },
});
