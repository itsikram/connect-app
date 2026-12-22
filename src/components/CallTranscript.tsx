import React, { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSocket } from '../contexts/SocketContext';
import { useSettings } from '../contexts/SettingsContext';
import { CALL_CAPTIONS_PREF_KEY, CaptionStatus, createCallCaptions } from '../lib/callCaptions';
import type { AgoraWebEngineHandle } from './AgoraWebEngine';

type CaptionLine = { id: string; text: string };

export type CallCaptionsState = {
  on: boolean;
  status: CaptionStatus;
  lines: CaptionLine[];
  interim: string;
  notice: string;
  speaker: string;
  toggle: () => void;
};

// Finished sentences kept on screen (plus the one being spoken).
const MAX_LINES = 3;
const NOTICE_MS = 4000;
// The call page forgets "captions on" if it reloads: say it again this often.
const REPEAT_ON_MS = 4000;

const firstName = (name?: string | null) => String(name || '').trim().split(/\s+/)[0] || '';

/**
 * Live captions in a call: what the other person says, as text.
 *
 * The call page taps the audio it already plays for them (lib/callCaptions),
 * so turning captions on needs nothing from the other person and opens no
 * second microphone next to the call's. Older Connect versions sent their own
 * words as "call-transcript" when their user turned captions on; those still
 * show while captions are off here (while on, the same words would come twice).
 *
 * The state lives in the call screen (a hook) so that switching between its
 * layouts (an audio call's shared-screen view) keeps the captions running.
 */
export function useCallCaptions({
  active,
  channelName,
  myId,
  peerName,
  engineRef,
}: {
  active: boolean;
  channelName?: string | null;
  myId: string;
  peerName?: string | null;
  engineRef: RefObject<AgoraWebEngineHandle | null>;
}): CallCaptionsState {
  const { on: onSocket, off: offSocket } = useSocket();
  const { settings } = useSettings();
  const [on, setOn] = useState(false);
  const onRef = useRef(on);
  onRef.current = on;
  const [status, setStatus] = useState<CaptionStatus>('off');
  const [lines, setLines] = useState<CaptionLine[]>([]);
  const [interim, setInterim] = useState('');
  const [notice, setNotice] = useState('');
  const sequenceRef = useRef(0);
  const hint: 'bn' | 'en' = settings?.language === 'bn' ? 'bn' : 'en';
  const hintRef = useRef(hint);
  hintRef.current = hint;
  const running = Boolean(active && channelName);

  // Each call starts the way the last one was left (audio and video calls
  // keep their own hook, so it is read again for every call).
  const toggledRef = useRef(0);
  useEffect(() => {
    if (!running) return undefined;
    let cancelled = false;
    const toggledBefore = toggledRef.current;
    AsyncStorage.getItem(CALL_CAPTIONS_PREF_KEY)
      .then(value => {
        // A tap while it was being read wins.
        if (cancelled || toggledRef.current !== toggledBefore) return;
        const stored = value === '1';
        onRef.current = stored;
        setOn(stored);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [running]);

  const addLine = useCallback((text: string) => {
    const value = String(text || '').trim();
    if (!value) return;
    setInterim('');
    setLines(previous => [...previous, { id: `${Date.now()}-${sequenceRef.current++}`, text: value }].slice(-MAX_LINES));
  }, []);

  useEffect(() => {
    setLines([]);
    setInterim('');
  }, [channelName]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Captions from this phone.
  useEffect(() => {
    if (!running || !on) return undefined;
    const captions = createCallCaptions({
      hint: hintRef.current,
      onPartial: text => setInterim(text),
      onFinal: addLine,
      onStatus: next => {
        setStatus(next);
        if (next === 'failed') {
          setOn(false);
          setNotice('Captions are not available right now');
        }
      },
    });
    captions.start();
    const tellPage = () => engineRef.current?.send({ type: 'captions', on: true });
    tellPage();
    const repeat = setInterval(tellPage, REPEAT_ON_MS);
    return () => {
      clearInterval(repeat);
      engineRef.current?.send({ type: 'captions', on: false });
      captions.stop();
      setStatus('off');
      setInterim('');
    };
  }, [running, on, channelName, engineRef, addLine]);

  // Captions an older Connect version sends of its own speech.
  useEffect(() => {
    if (!running || on) return undefined;
    const onTranscript = (payload: any) => {
      if (String(payload?.channelName || '') !== String(channelName)) return;
      if (String(payload?.senderId || '') === String(myId)) return;
      if (payload?.isFinal) addLine(String(payload.text || ''));
      else setInterim(String(payload?.text || '').trim());
    };
    onSocket('call-transcript', onTranscript);
    return () => offSocket('call-transcript', onTranscript);
  }, [running, on, channelName, myId, onSocket, offSocket, addLine]);

  const toggle = useCallback(() => {
    const next = !onRef.current;
    onRef.current = next;
    toggledRef.current += 1;
    if (next) AsyncStorage.setItem(CALL_CAPTIONS_PREF_KEY, '1').catch(() => {});
    else AsyncStorage.removeItem(CALL_CAPTIONS_PREF_KEY).catch(() => {});
    if (!next) {
      setLines([]);
      setInterim('');
    }
    setNotice('');
    setOn(next);
  }, []);

  return { on, status, lines, interim, notice, speaker: firstName(peerName) || 'Them', toggle };
}

type Rect = { x: number; y: number; width: number; height: number };

/**
 * The captions and their on/off button, right above the call buttons.
 * avoidRect: my own camera's small box (video calls); the captions keep to
 * the side of it instead of covering it.
 */
const CallTranscript: React.FC<{ captions: CallCaptionsState; avoidRect?: Rect | null }> = ({ captions, avoidRect }) => {
  const { width: screenWidth } = useWindowDimensions();
  const [box, setBox] = useState<{ y: number; height: number } | null>(null);
  const { on, status, lines, interim, notice, speaker, toggle } = captions;

  const onLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setBox(previous => (previous && previous.y === y && previous.height === height ? previous : { y, height }));
  };

  let insetLeft = 0;
  let insetRight = 0;
  if (avoidRect && box && avoidRect.y < box.y + box.height && avoidRect.y + avoidRect.height > box.y) {
    const gap = 8;
    if (avoidRect.x + avoidRect.width / 2 >= screenWidth / 2) insetRight = Math.max(0, screenWidth - avoidRect.x + gap);
    else insetLeft = Math.max(0, avoidRect.x + avoidRect.width + gap);
    // Too narrow beside it: cover it rather than squeeze the words.
    if (screenWidth - insetLeft - insetRight < 180) {
      insetLeft = 0;
      insetRight = 0;
    }
  }

  const waiting = on && !lines.length && !interim;
  const hint = status === 'reconnecting'
    ? 'Captions reconnecting…'
    : status === 'on'
      ? `Captions will appear when ${speaker} speaks`
      : 'Starting captions…';
  const showPanel = lines.length > 0 || Boolean(interim) || waiting || Boolean(notice);

  return (
    <View style={[styles.container, { paddingLeft: 16 + insetLeft, paddingRight: 16 + insetRight }]} onLayout={onLayout} pointerEvents="box-none">
      {showPanel ? (
        <View style={styles.panel} pointerEvents="none" accessibilityLiveRegion="polite" accessibilityLabel="Live captions">
          {lines.map(line => (
            <Text key={line.id} style={styles.line}>
              <Text style={styles.sender}>{speaker}: </Text>
              {line.text}
            </Text>
          ))}
          {interim ? (
            <Text style={[styles.line, styles.interim]}>
              <Text style={styles.sender}>{speaker}: </Text>
              {interim}
            </Text>
          ) : null}
          {waiting && !notice ? <Text style={styles.hint}>{hint}</Text> : null}
          {notice ? <Text style={styles.hint}>{notice}</Text> : null}
        </View>
      ) : null}
      <TouchableOpacity
        accessibilityRole="switch"
        accessibilityState={{ checked: on }}
        accessibilityLabel={on ? 'Turn captions off' : `Show what ${speaker} says as text`}
        style={[styles.button, on && styles.buttonOn]}
        onPress={toggle}
      >
        <Icon name="closed-caption" size={18} color="#fff" />
        <Text style={styles.buttonText}>{on ? 'Captions on' : 'Captions'}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignItems: 'center', width: '100%', gap: 8 },
  panel: {
    alignSelf: 'stretch',
    maxHeight: 132,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(8,18,27,0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  line: { color: '#fff', fontSize: 15, lineHeight: 21, marginBottom: 3 },
  interim: { color: '#cbf1fa' },
  sender: { color: '#9be6f6', fontWeight: '700' },
  hint: { color: 'rgba(255,255,255,0.72)', fontSize: 13, textAlign: 'center' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(8,18,27,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  buttonOn: { backgroundColor: '#057a97', borderColor: '#58d8f0' },
  buttonText: { color: '#fff', fontSize: 13, fontWeight: '600' },
});

export default CallTranscript;
