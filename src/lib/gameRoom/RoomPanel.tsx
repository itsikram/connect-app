import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from '../chess/icons';
import { Field } from '../chess/pickers';
import { C } from '../chess/theme';
import { Btn } from '../chess/ui';
import { gameAddress, shareText, spacedCode } from './roomCode';
import type { GameRoomInfo, RoomAnswer } from './useGameRoom';

const MIN = 4;
const MAX = 32;

/** In the waiting room: the ID to join by, and for the host an optional password. */
export const RoomPanel: React.FC<{
  room: GameRoomInfo | null;
  /** The game as people call it, and its page on the website. */
  name: string;
  path: string;
  setPassword: (password: string) => Promise<RoomAnswer>;
}> = ({ room, name, path, setPassword }) => {
  const [copied, setCopied] = useState(false);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!room?.code) return null;
  const { code, locked, isHost, gameId, password: kept } = room;

  const copy = async () => {
    try {
      await require('expo-clipboard').setStringAsync(code);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setProblem("Couldn't copy. Type the ID instead.");
    }
  };
  const share = async () => {
    try {
      // The address is in the text, as in every other share here: Android ignores `url`.
      await Share.share({ message: `${shareText({ name, code, locked })}\n${gameAddress(path, gameId)}`, title: `${name} on Connect` });
    } catch {
      setProblem("Couldn't share the room.");
    }
  };
  const save = async (password: string) => {
    if (saving) return;
    setSaving(true);
    setProblem('');
    const result = await setPassword(password);
    setSaving(false);
    if (!result?.ok) {
      setProblem(result?.message || "Couldn't save the password. Try again.");
      return;
    }
    setTyped('');
  };
  const set = () => {
    const password = typed.trim();
    if (password.length < MIN) setProblem(`Use at least ${MIN} characters.`);
    else save(password);
  };

  return (
    <View style={styles.panel} testID="room-panel">
      <View style={styles.row}>
        <Pressable style={styles.code} onPress={copy} accessibilityRole="button" accessibilityLabel={`Copy room ID ${spacedCode(code)}`} testID="room-copy">
          <Text style={styles.label}>{copied ? 'Copied' : 'Room ID, tap to copy'}</Text>
          <Text style={styles.digits} testID="room-code" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
            {spacedCode(code)}
          </Text>
        </Pressable>
        <Btn small tone="main" label="Share" onPress={share} testID="room-share" style={styles.button} />
      </View>
      {isHost && !locked && (
        <View style={styles.row}>
          <View style={styles.field}>
            <Field
              voiceEnabled={false}
              value={typed}
              onChangeText={(text: string) => {
                setTyped(text);
                setProblem('');
              }}
              placeholder="Password (optional)"
              accessibilityLabel="Room password, optional"
              maxLength={MAX}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={set}
              testID="room-password"
            />
          </View>
          <Btn small label="Set" onPress={set} busy={saving} disabled={!typed.trim()} testID="room-password-set" style={styles.button} />
        </View>
      )}
      {locked && (
        <View style={styles.row} testID="room-locked">
          <ChessIcon name="lock" size={18} color={C.accent} />
          <Text style={styles.locked} numberOfLines={2}>
            {isHost && kept ? `Password: ${kept}` : 'This room has a password'}
          </Text>
          {isHost && <Btn small label="Remove" onPress={() => save('')} busy={saving} testID="room-password-remove" style={styles.button} />}
        </View>
      )}
      {Boolean(problem) && (
        <Text style={styles.problem} accessibilityRole="alert" testID="room-problem">
          {problem}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { alignSelf: 'stretch', gap: 8, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: C.line2, backgroundColor: 'rgba(18, 200, 234, 0.08)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  code: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  label: { color: C.muted, fontSize: 12, fontWeight: '700' },
  digits: { color: C.text, fontSize: 24, fontWeight: '800', letterSpacing: 1 },
  field: { flex: 1, minWidth: 0 },
  button: { minHeight: 44 },
  locked: { flex: 1, minWidth: 0, color: C.text, fontSize: 14, fontWeight: '700' },
  problem: { color: '#FFB3B3', fontSize: 13 },
});
