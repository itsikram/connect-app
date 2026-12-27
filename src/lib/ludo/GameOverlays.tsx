import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Modal from '../../components/SystemBarsModal';
import { COLORS, SEAT_THEME, THEME } from './constants';
import type { LudoInvite, Player } from './types';
import ProfileImage from '../../components/ProfileImage';
import { LudoIcon } from './LudoIcons';

/** The board corner a colour belongs to (winners arrive with their colour). */
const seatOfColor = (color?: string) => Math.max(0, COLORS.indexOf(String(color || '') as (typeof COLORS)[number]));

/** A card that springs up from slightly below when it appears. */
const PopCard: React.FC<{ children: React.ReactNode; style?: any }> = ({ children, style }) => {
  const shown = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(shown, { toValue: 1, friction: 7, tension: 120, useNativeDriver: true }).start();
  }, [shown]);
  return (
    <Animated.View
      style={[
        styles.card,
        style,
        {
          opacity: shown.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
            { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
};

/** Twelve thin wedges round the medal, like light behind a trophy. */
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const at = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  };
  const mid = i * 30;
  return `M ${at(mid - 3, 22)} L ${at(mid - 6, 49)} L ${at(mid + 6, 49)} L ${at(mid + 3, 22)} Z`;
});

const Medal: React.FC<{ color: string; size?: number }> = ({ color, size = 84 }) => {
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 9000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [turn]);
  return (
    <View style={{ width: size * 1.36, height: size * 1.36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
      <Animated.View
        style={[
          styles.rays,
          {
            width: size * 1.36,
            height: size * 1.36,
            transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
          },
        ]}
      >
        <Svg width={size * 1.36} height={size * 1.36} viewBox="-50 -50 100 100">
          {RAYS.map((d, i) => (
            <Path key={i} d={d} fill={color} />
          ))}
        </Svg>
      </Animated.View>
      <View style={[styles.medal, { width: size * 0.78, height: size * 0.78, borderRadius: size * 0.39 }]}>
        <LudoIcon name="trophy" size={size * 0.42} color="#7A4E00" />
      </View>
    </View>
  );
};

interface WinnerModalProps {
  winner: Player | null;
  /** Board corner of the winner (for the colour); worked out from the colour when missing. */
  seat?: number;
  gameEnded: boolean;
  onContinueGame: () => void;
  onEndGame: () => void;
}

export const WinnerModal: React.FC<WinnerModalProps> = ({ winner, seat, gameEnded, onContinueGame, onEndGame }) => {
  if (!winner) return null;
  const theme = SEAT_THEME[seat ?? seatOfColor(winner.color)] || SEAT_THEME[0];
  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <PopCard>
          <Medal color={theme.base} />
          <Text style={styles.kicker}>First home</Text>
          <Text style={styles.title}>{winner.name} wins!</Text>
          <Text style={styles.muted}>
            {gameEnded ? 'The match is over.' : 'The others can keep playing for second place.'}
          </Text>
          <View style={styles.actions}>
            {!gameEnded && (
              <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={onContinueGame}>
                <Text style={styles.btnDark}>Keep playing</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onEndGame}>
              <Text style={styles.btnLight}>Back to Ludo</Text>
            </TouchableOpacity>
          </View>
        </PopCard>
      </View>
    </Modal>
  );
};

interface GameEndedScreenProps {
  winners: Player[];
  onResetGame: () => void;
}

const PLACES = ['1st', '2nd', '3rd', '4th'];

export const GameEndedScreen: React.FC<GameEndedScreenProps> = ({ winners, onResetGame }) => {
  const first = winners[0];
  return (
    <View style={styles.ended}>
      <Medal color={SEAT_THEME[first ? Number(first.id) || 0 : 0]?.base || THEME.accent} size={104} />
      <Text style={styles.kicker}>Game over</Text>
      <Text style={styles.title}>{first?.name ? `${first.name} wins!` : 'Match finished'}</Text>
      <Text style={styles.muted}>Final standings</Text>
      <View style={styles.standings}>
        {winners.map((w, i) => {
          const theme = SEAT_THEME[Number(w.id)] || SEAT_THEME[0];
          return (
            <View key={String(w.id)} style={[styles.row, i === 0 && styles.rowFirst]}>
              <Text style={[styles.place, i === 0 && { color: '#FFD75E' }]}>{PLACES[i] || `${i + 1}th`}</Text>
              {w.avatar ? (
                <ProfileImage uri={w.avatar} pixelSize={72} style={[styles.rowAvatar, { borderColor: theme.base }]} />
              ) : (
                <View
                  style={[
                    styles.rowAvatar,
                    { borderColor: theme.base, backgroundColor: theme.base, alignItems: 'center', justifyContent: 'center' },
                  ]}
                >
                  {(w as any).isBot || /^computer/i.test(String(w.name || '')) ? (
                    <LudoIcon name="computer" size={18} color={theme.ink} />
                  ) : (
                    <Text style={{ color: theme.ink, fontWeight: '800', fontSize: 15 }}>
                      {String(w.name || theme.name).slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
              )}
              <Text style={styles.rowName} numberOfLines={1}>
                {w.name || theme.name}
              </Text>
              {i === 0 ? <LudoIcon name="crown" size={18} color="#FFD75E" /> : null}
            </View>
          );
        })}
      </View>
      <TouchableOpacity style={[styles.btn, styles.btnPrimary, styles.btnWide]} onPress={onResetGame}>
        <Text style={styles.btnDark}>Play again</Text>
      </TouchableOpacity>
    </View>
  );
};

interface IncomingInviteModalProps {
  inviteRequest: LudoInvite | null;
  onAccept: () => void;
  onDecline: () => void;
}

export const IncomingInviteModal: React.FC<IncomingInviteModalProps> = ({ inviteRequest, onAccept, onDecline }) => {
  if (!inviteRequest) return null;
  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <PopCard style={{ maxWidth: 400 }}>
          <View style={styles.inviteHead}>
            {inviteRequest.avatar ? (
              <ProfileImage uri={inviteRequest.avatar} pixelSize={112} style={styles.inviteAvatar} />
            ) : (
              <View style={[styles.inviteAvatar, styles.inviteAvatarFallback]}>
                <LudoIcon name="dice" size={26} color={THEME.onAccent} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>Ludo invite</Text>
              <Text style={[styles.title, { textAlign: 'left', fontSize: 19, marginBottom: 2 }]} numberOfLines={2}>
                {inviteRequest.name || 'A connect'} wants to play
              </Text>
              <Text style={[styles.muted, { textAlign: 'left', marginBottom: 0 }]}>
                {inviteRequest.playerCount || 2} players · seat {(inviteRequest.slotIndex ?? 0) + 1}
              </Text>
            </View>
          </View>
          <View style={styles.actionsRow}>
            <TouchableOpacity style={[styles.btn, styles.btnGhost, { flex: 1 }]} onPress={onDecline}>
              <Text style={styles.btnLight}>Not now</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary, { flex: 1 }]} onPress={onAccept}>
              <Text style={styles.btnDark}>Join game</Text>
            </TouchableOpacity>
          </View>
        </PopCard>
      </View>
    </Modal>
  );
};

interface PlayerDockProps {
  currentPlayer?: Player;
  turnHint: string;
  renderPlayerOrder: number[];
  players: Player[];
  currentPlayerIndex: number;
  soundsEnabled: boolean;
  onToggleSounds: () => void;
  onOpenPlayerEditor?: (idx: number) => void;
  /** The hint is something this player should do now. */
  urgent?: boolean;
  /** Board corner of the current player (for the colour). */
  seat?: number;
  /** Lower, for a short screen. */
  slim?: boolean;
}

/** The line under the board that says whose turn it is and what to do. */
export const PlayerDock: React.FC<PlayerDockProps> = ({ currentPlayer, turnHint, urgent, seat, slim }) => {
  const theme = SEAT_THEME[seat ?? seatOfColor(currentPlayer?.color)] || SEAT_THEME[0];
  return (
    <View style={[styles.dock, slim && styles.slimDock, urgent && { borderColor: theme.base }]}>
      <View style={[styles.dockDot, { backgroundColor: theme.base }]} />
      <Text style={styles.dockName} numberOfLines={1}>
        {currentPlayer?.name || 'Player'}
      </Text>
      <Text style={[styles.dockHint, urgent && { color: THEME.onAccent, backgroundColor: THEME.accent }]} numberOfLines={1}>
        {turnHint}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 8, 14, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: THEME.bgElevated,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 26,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
  },
  rays: { position: 'absolute', opacity: 0.42 },
  medal: {
    backgroundColor: '#FFD75E',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFF1BD',
  },
  kicker: {
    color: THEME.accent,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  title: { color: THEME.text, fontSize: 25, fontWeight: '800', textAlign: 'center', marginBottom: 6, letterSpacing: -0.3 },
  muted: { color: THEME.muted, fontSize: 14, textAlign: 'center', marginBottom: 18, lineHeight: 20 },
  actions: { width: '100%', gap: 10 },
  actionsRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 18 },
  btn: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnWide: { width: '100%', maxWidth: 340, marginTop: 20 },
  btnPrimary: { backgroundColor: THEME.accent },
  btnDark: { color: THEME.onAccent, fontWeight: '800', fontSize: 15 },
  btnLight: { color: THEME.text, fontWeight: '700', fontSize: 15 },
  btnGhost: { backgroundColor: THEME.surface, borderWidth: 1, borderColor: THEME.border },
  ended: { flex: 1, backgroundColor: THEME.bg, alignItems: 'center', justifyContent: 'center', padding: 24 },
  standings: { width: '100%', maxWidth: 340, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  rowFirst: { borderColor: 'rgba(255, 215, 94, 0.55)', backgroundColor: 'rgba(255, 215, 94, 0.1)' },
  place: { width: 34, color: THEME.muted, fontWeight: '800', fontSize: 13 },
  rowAvatar: { width: 32, height: 32, borderRadius: 16, borderWidth: 2 },
  rowName: { flex: 1, color: THEME.text, fontWeight: '700', fontSize: 15 },
  inviteHead: { flexDirection: 'row', alignItems: 'center', gap: 14, width: '100%' },
  inviteAvatar: { width: 60, height: 60, borderRadius: 30, borderWidth: 2.5, borderColor: THEME.accent },
  inviteAvatarFallback: { backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  dock: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: THEME.bgPanel,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  slimDock: { minHeight: 42 },
  dockDot: { width: 12, height: 12, borderRadius: 6 },
  dockName: { flex: 1, color: THEME.text, fontWeight: '700', fontSize: 14 },
  dockHint: {
    color: THEME.text,
    fontWeight: '800',
    fontSize: 12.5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: THEME.surfaceHover,
  },
});
