import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSocket } from '../contexts/SocketContext';

type CallTranscriptProps = {
  enabled: boolean;
  channelName?: string | null;
  peerId?: string | null;
  myId: string;
};

type TranscriptLine = {
  id: string;
  senderId: string;
  text: string;
  final: boolean;
};

const MAX_LINES = 8;

/**
 * The other side's live captions during a call (sent over the socket as
 * "call-transcript"). This device does not caption its own speech: that
 * needed a second microphone recorder next to the call's (Agora runs in a
 * WebView and owns the microphone), which on Android could take the
 * microphone from the call or leave the other side hearing silence.
 */
const CallTranscript: React.FC<CallTranscriptProps> = ({ enabled, channelName, myId }) => {
  const { on, off } = useSocket();
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [interim, setInterim] = useState('');
  const sequenceRef = useRef(0);

  useEffect(() => {
    setLines([]);
    setInterim('');
  }, [channelName]);

  useEffect(() => {
    if (!enabled || !channelName) return;
    const onTranscript = (payload: any) => {
      if (String(payload?.channelName || '') !== String(channelName) || String(payload?.senderId || '') === String(myId)) return;
      const value = String(payload?.text || '').trim();
      if (!value) return;
      if (!payload.isFinal) {
        setInterim(value);
        return;
      }
      setInterim('');
      setLines(previous => [
        ...previous,
        { id: `${Date.now()}-${sequenceRef.current++}`, senderId: String(payload.senderId), text: value, final: true },
      ].slice(-MAX_LINES));
    };
    on('call-transcript', onTranscript);
    return () => off('call-transcript', onTranscript);
  }, [channelName, enabled, myId, on, off]);

  if (!enabled || !channelName || (lines.length === 0 && !interim)) return null;

  return (
    <View style={styles.container} pointerEvents="none">
      <View style={styles.panel}>
        {lines.map(line => (
          <Text key={line.id} style={styles.line}>
            <Text style={styles.sender}>Friend: </Text>
            {line.text}
          </Text>
        ))}
        {interim ? <Text style={styles.interim}>Friend: {interim}</Text> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignItems: 'center', width: '100%', gap: 8 },
  panel: { width: '92%', maxHeight: 150, padding: 10, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.72)' },
  line: { color: '#fff', fontSize: 13, marginBottom: 3 },
  interim: { color: '#b9f2ee', fontSize: 13, fontStyle: 'italic' },
  sender: { fontWeight: '700' },
});

export default CallTranscript;
