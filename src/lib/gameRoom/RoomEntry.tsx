import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Field } from '../chess/pickers';
import { C } from '../chess/theme';
import { Btn } from '../chess/ui';
import type { GameId } from '../games';
import { codeDigits, isWholeCode, spacedCode } from './roomCode';
import { useRoomRequest } from './useGameRoom';

/**
 * Takes a seat in somebody's game: with the room ID, or, when `target` says
 * which game, with only the password. Any game's ID works in any game's menu.
 */
export const RoomEntry: React.FC<{
  emit: Parameters<typeof useRoomRequest>[0];
  connected: boolean;
  target?: { game: GameId; gameId: string } | null;
  code?: string;
  /** The seat is taken. */
  onEntered: (game: GameId, gameId: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
}> = ({ emit, connected, target = null, code: given = '', onEntered, onCancel, cancelLabel = 'Cancel' }) => {
  const request = useRoomRequest(emit);
  const [code, setCode] = useState(codeDigits(given));
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<{ error?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const wantsPassword = problem?.error === 'password' || problem?.error === 'wrong_password';
  const ready = connected && !busy && (target ? Boolean(password.trim()) : isWholeCode(code));

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setProblem(null);
    const typed = password.trim();
    const result = await request('room:enter', { ...(target || { code }), ...(typed ? { password: typed } : {}) });
    if (!alive.current) return;
    setBusy(false);
    if (result?.ok && result.game && result.gameId) onEntered(result.game, result.gameId);
    else setProblem({ error: result?.error, message: result?.message || "Couldn't join. Try again." });
  };

  const note = problem?.message || (connected ? '' : 'No connection to Connect. Rooms need the internet.');
  return (
    <View style={styles.form} testID="room-entry">
      {!target && (
        <View>
          <Text style={styles.label}>Room ID</Text>
          <Field
            voiceEnabled={false}
            value={spacedCode(code)}
            onChangeText={(text: string) => {
              setCode(codeDigits(text));
              setProblem(null);
            }}
            placeholder="1234 5678"
            accessibilityLabel="Room ID"
            keyboardType="number-pad"
            autoFocus
            testID="room-entry-code"
            style={styles.digits}
          />
        </View>
      )}
      <View>
        <Text style={styles.label}>{target || wantsPassword ? 'Password' : 'Password (if it has one)'}</Text>
        <Field
          voiceEnabled={false}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          accessibilityLabel="Room password"
          maxLength={32}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={Boolean(target)}
          returnKeyType="go"
          onSubmitEditing={submit}
          testID="room-entry-password"
        />
      </View>
      {Boolean(note) && (
        <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="room-entry-problem">
          {note}
        </Text>
      )}
      <View style={styles.buttons}>
        <Btn label={cancelLabel} onPress={onCancel} style={styles.half} testID="room-entry-cancel" />
        <Btn tone="main" label="Join game" onPress={submit} busy={busy} disabled={!ready} style={styles.half} testID="room-entry-join" />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  form: { alignSelf: 'stretch', gap: 12 },
  label: { color: C.muted, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  digits: { fontSize: 21, fontWeight: '800', letterSpacing: 1 },
  problem: { color: '#FFB3B3', fontSize: 14, lineHeight: 19 },
  buttons: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  half: { width: '48.6%' },
});
