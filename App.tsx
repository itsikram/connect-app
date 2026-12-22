import React, { useEffect, useRef, useState } from 'react';
import { Modal, Settings, StyleSheet, Text, View } from 'react-native';
import Now from './src/components/AgoraWebEngine';
import Full from './src/components/AgoraWebEngineFull';

// One arrangement per launch: xcrun simctl launch booted com.connect.calllab -labcase asnow
const which = String(Settings.get('labcase') || 'asnow');
const CASES: Record<string, { engine: any; park: boolean; modal: boolean; inside?: boolean }> = {
  asnow: { engine: Now, park: true, modal: true },
  nomodal: { engine: Now, park: true, modal: false },
  fresh: { engine: Now, park: false, modal: true },
  fullpark: { engine: Full, park: true, modal: true },
  inside: { engine: Now, park: false, modal: true, inside: true },
};
const c = CASES[which] || CASES.asnow;

export default function App() {
  const engine = useRef<any>(null);
  const [t, setT] = useState(0);
  const [diag, setDiag] = useState('no word from the page yet');
  useEffect(() => { const id = setInterval(() => setT(n => n + 1), 1000); return () => clearInterval(id); }, []);
  const call = t >= 9;
  useEffect(() => {
    if (!call) return;
    engine.current?.send({ type: 'lab-ring' });
    engine.current?.send({ type: 'diag', on: true });
    const id = setTimeout(() => engine.current?.send({ type: 'lab-connect' }), 6000);
    return () => clearTimeout(id);
  }, [call]);
  const Engine = c.engine;
  const page = (c.park || call) ? (
    <Engine ref={engine} visible={call} isAudio={false} prewarm={c.park} foreground={call}
      onEvent={(e: any) => { if (e.type === 'diag') setDiag(e.text); }} style={s.engine} />
  ) : null;
  const screen = (
    <View style={s.screen}>
      <View style={s.shade} />
      <Text style={s.text}>{`${which}  t=${t}s\n${diag}`}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Text style={{ marginTop: 90, textAlign: 'center' }}>{`app content, ${which}, t=${t}`}</Text>
      <View style={[StyleSheet.absoluteFill, call && s.layer]} pointerEvents="box-none">
        {c.inside ? null : page}
        {c.modal ? (
          <Modal visible={call} animationType="fade" transparent presentationStyle="overFullScreen" statusBarTranslucent>
            {c.inside ? page : null}
            {screen}
          </Modal>
        ) : call ? screen : null}
      </View>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none"><Now visible={false} isAudio prewarm /></View>
    </View>
  );
}
const s = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000, backgroundColor: '#0b141a' },
  engine: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  screen: { ...StyleSheet.absoluteFill, zIndex: 1, backgroundColor: 'transparent' },
  shade: { position: 'absolute', top: 0, left: 0, right: 0, height: 130, backgroundColor: 'rgba(0,0,0,0.25)' },
  text: { position: 'absolute', top: 60, left: 12, right: 12, color: '#b6ffb0', fontSize: 9, fontFamily: 'Menlo' },
});
