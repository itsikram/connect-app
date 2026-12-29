import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import { SEAT_THEME, THEME } from './constants';
import { getBoardSeatIndex } from './helpers';
import type { useHostTap } from './lan';
import { levelOf } from './lan/rules';
import { LEVEL_NAMES } from './levels';
import { LudoIcon } from './LudoIcons';
import type { ServerPlayer } from './types';

interface LudoLobbyProps {
  nearby: boolean;
  isHost: boolean;
  players: ServerPlayer[];
  playerCount: number;
  busy: boolean;
  /** Room number of a nearby game, shown on the host's phone. */
  nearbyCode?: string | null;
  hostTap: ReturnType<typeof useHostTap>;
  /** ID and password of a game on the server. */
  room?: React.ReactNode;
  onStart: () => void;
  onInviteSeat: (index: number) => void;
  onMenu: () => void;
}

const textOf = ({ nearby, isHost, players, hostTap }: LudoLobbyProps) => {
  if (nearby) {
    if (!isHost) return 'The host starts the match when everyone is in.';
    return hostTap.mode === 'ready'
      ? 'Friends on the same Wi-Fi open Ludo, tap Nearby and pick your game, or hold their phone against yours.'
      : 'Friends on the same Wi-Fi open Ludo, tap Nearby and pick your game.';
  }
  if (!isHost) return 'The match starts when all players have joined.';
  return players.some((seat) => seat.kind === 'open' && !seat.invited)
    ? 'Share the room ID. The match starts when everyone joins.'
    : 'The match starts as soon as everyone you invited accepts.';
};

/** The waiting room, over the board and everything around it. */
export const LudoLobby: React.FC<LudoLobbyProps> = (props) => {
  const { nearby, isHost, players, playerCount, busy, nearbyCode, hostTap, room, onStart, onInviteSeat, onMenu } = props;
  const joined = players.filter((seat) => seat.kind !== 'open').length;
  return (
    <View style={styles.cover} testID="ludo-lobby">
      <KeyboardSafeView nested extraOffset={56}>
        {/* Moves only when the keyboard or large system text leaves too little room. */}
        <ScrollView contentContainerStyle={styles.in} bounces={false} overScrollMode="never" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            {nearby && isHost && (nearbyCode || hostTap.mode) ? (
              <View style={styles.roomRow}>
                {nearbyCode ? (
                  <View style={styles.roomBadge} testID="ludo-room-code">
                    <Text style={styles.roomLabel}>Room</Text>
                    <Text style={styles.roomCode}>{nearbyCode}</Text>
                  </View>
                ) : null}
                {hostTap.mode === 'ready' ? (
                  <View style={styles.tapChip} testID="ludo-room-tap">
                    <LudoIcon name="tap" size={17} color={THEME.accent} />
                    <Text style={styles.tapChipText}>Tap to join</Text>
                  </View>
                ) : hostTap.mode ? (
                  <TouchableOpacity
                    style={[styles.tapChip, styles.tapChipButton, hostTap.scanning && { opacity: 0.5 }]}
                    onPress={hostTap.mode === 'off' ? hostTap.openSettings : hostTap.invite}
                    disabled={hostTap.scanning}
                    testID="ludo-room-tap"
                  >
                    <LudoIcon name="tap" size={17} color={THEME.onAccent} />
                    <Text style={[styles.tapChipText, { color: THEME.onAccent }]}>{hostTap.mode === 'off' ? 'Turn on NFC' : 'Invite by tap'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            <Text style={styles.title} accessibilityRole="header">
              {isHost ? 'Waiting for players…' : 'Waiting for others…'} {joined}/{playerCount}
            </Text>
            <Text style={styles.text}>{textOf(props)}</Text>
            {room ? <View style={styles.room}>{room}</View> : null}
            <View style={styles.seatList}>
              {players.map((seat, i) => {
                const taken = seat.kind !== 'open';
                const canInvite = isHost && !nearby && !taken;
                const label = seat.kind === 'bot' ? `Computer · ${LEVEL_NAMES[levelOf(seat.level)]}` : taken ? 'Joined' : seat.invited ? 'Invited' : 'Open';
                const Chip: any = canInvite ? TouchableOpacity : View;
                return (
                  <Chip
                    key={`seat-${i}`}
                    style={[styles.seat, taken && styles.seatTaken]}
                    {...(canInvite ? { onPress: () => onInviteSeat(i), accessibilityRole: 'button', testID: `lobby-seat-invite-${i}` } : {})}
                  >
                    <View style={[styles.seatDot, { backgroundColor: SEAT_THEME[getBoardSeatIndex(i, playerCount)].base }]} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.seatName} numberOfLines={1}>
                        {(!taken && seat.invited?.name) || seat.name || `Seat ${i + 1}`}
                      </Text>
                      <Text style={[styles.seatState, taken && { color: THEME.success }]} numberOfLines={1}>
                        {label}
                        {canInvite ? (seat.invited ? ' · Change' : ' · Invite') : ''}
                      </Text>
                    </View>
                  </Chip>
                );
              })}
            </View>
            {isHost && (
              <TouchableOpacity testID="waiting-replace-bot" style={[styles.start, busy && { opacity: 0.6 }]} disabled={busy} onPress={onStart} accessibilityRole="button">
                <Text style={styles.startText}>{busy ? 'Starting game…' : joined < playerCount ? 'Start with computer players' : 'Start game'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.menu} onPress={onMenu} accessibilityRole="button" testID="ludo-lobby-menu">
              <Text style={styles.menuText}>Wait in the Ludo menu</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardSafeView>
    </View>
  );
};

const CHIP = {
  borderRadius: 14,
  marginBottom: 8,
  backgroundColor: 'rgba(18, 200, 234, 0.12)',
  borderWidth: 1,
  borderColor: 'rgba(18, 200, 234, 0.45)',
} as const;

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, zIndex: 100, elevation: 20, backgroundColor: 'rgba(6, 11, 18, 0.82)' },
  in: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 14 },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    backgroundColor: THEME.bgElevated,
  },
  title: { color: THEME.text, fontWeight: '800', fontSize: 16.5, marginBottom: 4, textAlign: 'center' },
  text: { color: THEME.muted, fontSize: 13, lineHeight: 18, textAlign: 'center', marginBottom: 10 },
  room: { alignSelf: 'stretch', marginBottom: 10 },
  roomRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 8, maxWidth: '100%' },
  roomBadge: { ...CHIP, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 4 },
  roomLabel: { color: THEME.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
  roomCode: { color: THEME.text, fontSize: 26, fontWeight: '900', letterSpacing: 1 },
  tapChip: { ...CHIP, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 12 },
  tapChipButton: { backgroundColor: THEME.accent, borderColor: THEME.accent },
  tapChipText: { color: THEME.text, fontSize: 12.5, fontWeight: '800' },
  seatList: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6, marginBottom: 10 },
  seat: {
    width: '48.6%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: THEME.radiusSm,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  seatTaken: { borderColor: 'rgba(52, 211, 153, 0.4)' },
  seatDot: { width: 12, height: 12, borderRadius: 6 },
  seatName: { color: THEME.text, fontSize: 12.5, fontWeight: '700' },
  seatState: { color: THEME.warn, fontSize: 11, fontWeight: '700', marginTop: 1 },
  start: { width: '100%', minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: THEME.accent },
  startText: { color: THEME.onAccent, fontWeight: '800', fontSize: 15 },
  menu: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, marginTop: 4, marginBottom: -6 },
  menuText: { color: THEME.muted, fontWeight: '700', fontSize: 13 },
});
