import React, { useEffect, useRef, useState } from 'react';
import { Modal, Settings, StyleSheet, Text, View } from 'react-native';
import Now from './src/components/AgoraWebEngine';
import Fixed from './src/components/AgoraWebEngineFixed';

// One arrangement per launch: xcrun simctl launch booted com.connect.calllab -labcase before
const which = String(Settings.get('labcase') || 'before');
// What the call does, by second: idle, call (ringing first, connected 5 s later), min(imized).
type Step = [number, 'idle' | 'call' | 'min'];
const CASES: Record<string, { engine: any; audio?: boolean; steps: Step[] }> = {
  before: { engine: Now, steps: [[9, 'call']] },
  'before-reopened': { engine: Now, steps: [[9, 'call'], [16, 'min'], [19, 'call']] },
  fixed: { engine: Fixed, steps: [[9, 'call']] },
  'fixed-second': { engine: Fixed, steps: [[7, 'call'], [11, 'idle'], [14, 'call']] },
  'fixed-reopened': { engine: Fixed, steps: [[9, 'call'], [16, 'min'], [19, 'call']] },
  'fixed-early': { engine: Fixed, steps: [[1, 'call']] },
  'fixed-audio-screen': { engine: Fixed, audio: true, steps: [[9, 'call']] },
};
const c = CASES[which] || CASES.before;

export default function App() {
  const engine = useRef<any>(null);
  const [t, setT] = useState(0);
  const [diag, setDiag] = useState('no word from the page yet');
  useEffect(() => { const id = setInterval(() => setT(n => n + 1), 1000); return () => clearInterval(id); }, []);
  const state = c.steps.reduce((s: string, [at, next]) => (t >= at ? next : s), 'idle');
  const active = state !== 'idle';
  const call = state === 'call';
  useEffect(() => {
    if (!active) return;
    engine.current?.send({ type: 'lab-ring' });
    engine.current?.send({ type: 'diag', on: true });
    const id = setTimeout(() => engine.current?.send({ type: 'lab-connect' }), 5000);
    return () => clearTimeout(id);
  }, [active]);
  const Engine = c.engine;
  const page = (
    <Engine ref={engine} visible={active} isAudio={!!c.audio} showsVideo={!!c.audio} prewarm foreground={call}
      onEvent={(e: any) => { if (e.type === 'diag') setDiag(e.text); }} style={call ? s.engine : s.engineFill} />
  );
  const screen = (
    <View style={s.screen}>
      <View style={s.shade} />
      <Text style={s.text}>{`${which} (${state}) t=${t}s\n${diag}`}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Text style={{ marginTop: 90, textAlign: 'center' }}>{`app content, ${which}, t=${t}`}</Text>
      <View style={[StyleSheet.absoluteFill, call && s.layer]} pointerEvents="box-none">
        {page}
                  <Modal visible={call} animationType="fade" transparent presentationStyle="overFullScreen" statusBarTranslucent>
            {screen}
          </Modal>
      </View>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none"><Now visible={false} isAudio prewarm /></View>
    </View>
  );
}
const s = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000, backgroundColor: '#0b141a' },
  engine: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  engineFill: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  screen: { ...StyleSheet.absoluteFill, zIndex: 1, backgroundColor: 'transparent' },
  shade: { position: 'absolute', top: 0, left: 0, right: 0, height: 130, backgroundColor: 'rgba(0,0,0,0.25)' },
  text: { position: 'absolute', top: 60, left: 12, right: 12, color: '#b6ffb0', fontSize: 9, fontFamily: 'Menlo' },
});
