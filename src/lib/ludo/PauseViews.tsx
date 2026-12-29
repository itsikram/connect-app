import React, { useEffect, useRef } from 'react';
import { Animated, Easing, ScrollView, View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { SEAT_THEME, THEME } from './constants';
import type { GameSummary, LudoInvite } from './types';
import { LudoIcon, type LudoIconName } from './LudoIcons';
import { TokenArt } from './Token';
import { computerGameName } from './levels';
import { JoinRoomRow } from '../gameRoom';

export interface PauseInfo {
  profileId?: string;
  name?: string;
  at?: number;
  pending?: boolean;
}

interface PausedOverlayProps {
  pause: PauseInfo | null;
  isMine: boolean;
  canResume: boolean;
  onlineMode: boolean;
  /** A match on the local network lives on the host's phone, not on the server. */
  nearby?: boolean;
  onResume: () => void;
  onSaveAndExit: () => void;
}

/**
 * Shown over the board while a match is paused. The game (and every seat) is
 * kept; any player in it can resume, and everyone can leave the board and
 * pick the game up again from "Your games".
 */
export const PausedOverlay: React.FC<PausedOverlayProps> = ({
  pause,
  isMine,
  canResume,
  onlineMode,
  nearby,
  onResume,
  onSaveAndExit,
}) => {
  if (!pause) return null;
  const who = isMine ? 'You' : pause.name || 'A player';
  const subtitle = nearby
    ? "The match waits on the host's phone. Keep Ludo open there."
    : onlineMode
      ? canResume
        ? "Everyone's progress is saved. Resume when you're all ready."
        : 'Progress is saved. A player resumes the match.'
      : 'Your progress is saved. Resume any time.';
  return (
    <View style={styles.overlay} testID="ludo-paused">
      <View style={styles.card}>
        <View style={styles.pauseBadge}>
          <LudoIcon name="pause" size={24} color={THEME.onAccent} />
        </View>
        <Text style={styles.title}>Game paused</Text>
        <Text style={styles.by}>{pause.pending ? 'Pausing…' : `${who} paused the game`}</Text>
        <Text style={styles.copy}>{subtitle}</Text>
        <View style={styles.actions}>
          {canResume ? (
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary, pause.pending && styles.btnDisabled]}
              onPress={onResume}
              disabled={Boolean(pause.pending)}
              testID="ludo-resume"
            >
              <LudoIcon name="play" size={16} color={THEME.onAccent} />
              <Text style={styles.btnPrimaryText}>Resume</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.copy}>Waiting for a player to resume…</Text>
          )}
          <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onSaveAndExit} testID="ludo-save-exit">
            <Text style={styles.btnGhostText}>{nearby ? 'Back to menu' : 'Save & exit'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

export type LudoMode = 'computer' | 'local' | 'online' | 'nearby';

export interface NearbyGameRow {
  gameId: string;
  code: string | null;
  role: 'host' | 'guest';
  status: 'lobby' | 'playing' | 'ended';
  playerCount: number;
}

interface GamesPanelProps {
  games: GameSummary[];
  invites: LudoInvite[];
  connected: boolean;
  /** Pass & play, the plain new game. */
  onStartNew: () => void;
  onPickMode?: (mode: LudoMode) => void;
  onResume: (game: GameSummary) => void;
  onRemove: (game: GameSummary) => void;
  onRefresh: () => void;
  onAcceptInvite: (invite: LudoInvite) => void;
  onDeclineInvite: (invite: LudoInvite) => void;
  /** The match this phone is hosting or has joined on the local network. */
  nearbyGame?: NearbyGameRow | null;
  onResumeNearby?: () => void;
  onEndNearby?: () => void;
  onJoinRoom?: () => void;
  /** Shown under the lists. */
  children?: React.ReactNode;
}

const statusOf = (game: GameSummary) => {
  if (game.paused) return 'Paused';
  if (game.status === 'lobby') return 'Waiting';
  return 'In progress';
};

const labelOf = (game: GameSummary) => {
  if (game.mode === 'computer') return computerGameName(game.players);
  if (game.mode === 'local') return 'Pass & play';
  const others = (game.players || [])
    .filter((p) => p.seat !== game.mySeat && p.kind === 'human')
    .map((p) => p.name)
    .filter(Boolean);
  return others.join(', ') || 'Online match';
};

const MODES: { mode: LudoMode; title: string; sub: string; icon: LudoIconName; seat: number; testID: string }[] = [
  { mode: 'computer', title: 'Vs Computer', sub: 'Easy, medium or hard', icon: 'computer', seat: 0, testID: 'ludo-mode-computer' },
  { mode: 'local', title: 'Pass & Play', sub: 'One phone, 2 to 4 players', icon: 'people', seat: 1, testID: 'ludo-start-new' },
  { mode: 'online', title: 'Online', sub: 'Invite or share an ID', icon: 'globe', seat: 2, testID: 'ludo-mode-online' },
  { mode: 'nearby', title: 'Nearby', sub: 'Same Wi-Fi, no internet', icon: 'nearby', seat: 3, testID: 'ludo-mode-nearby' },
];

/** Fades and slides its children in, a little later for each next item. */
const Rise: React.FC<{ index: number; style?: any; children: React.ReactNode }> = ({ index, style, children }) => {
  const shown = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(shown, {
      toValue: 1,
      duration: 360,
      delay: 60 + index * 70,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [shown, index]);
  return (
    <Animated.View
      style={[
        style,
        { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
};

const GAME_ICON: Record<string, LudoIconName> = { computer: 'computer', local: 'people', online: 'globe' };

/** The Ludo menu: pick how to play, answer invitations, resume a saved game. */
export const GamesPanel: React.FC<GamesPanelProps> = ({
  games,
  invites,
  connected,
  onStartNew,
  onPickMode,
  onResume,
  onRemove,
  onRefresh,
  onAcceptInvite,
  onDeclineInvite,
  nearbyGame,
  onResumeNearby,
  onEndNearby,
  onJoinRoom,
  children,
}) => {
  const short = useWindowDimensions().height < 700;
  return (
    <View style={styles.panel} testID="ludo-your-games">
      {!short && (
        <Rise index={0} style={styles.hero}>
          <View style={styles.heroPins}>
            {[0, 1, 3, 2].map((seat, i) => (
              <View key={seat} style={{ marginLeft: i ? -8 : 0, transform: [{ rotate: `${(i - 1.5) * 9}deg` }, { translateY: Math.abs(i - 1.5) * 5 }] }}>
                <TokenArt seat={seat} width={38} />
              </View>
            ))}
          </View>
          <Text style={styles.heroTitle}>Play Ludo</Text>
          <Text style={styles.heroCopy}>Roll the dice, race your four tokens home and send the others back.</Text>
        </Rise>
      )}

      <View style={styles.modes}>
        {MODES.map((item, i) => {
          const theme = SEAT_THEME[item.seat];
          return (
            <Rise key={item.mode} index={i + 1} style={styles.modeCell}>
              <TouchableOpacity
                style={[styles.mode, short && styles.modeShort]}
                activeOpacity={0.85}
                onPress={() => (item.mode === 'local' || !onPickMode ? onStartNew() : onPickMode(item.mode))}
                testID={item.testID}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}. ${item.sub}`}
              >
                <View style={[styles.modeGlow, { backgroundColor: theme.base }]} />
                <View style={[styles.modeIcon, short && styles.modeIconShort, { backgroundColor: theme.base }]}>
                  <LudoIcon name={item.icon} size={24} color={theme.ink} />
                </View>
                <Text style={styles.modeTitle}>{item.title}</Text>
                <Text style={styles.modeSub} numberOfLines={2}>
                  {item.sub}
                </Text>
              </TouchableOpacity>
            </Rise>
          );
        })}
      </View>

      {!connected && (
        <Text style={styles.offline}>
          No internet: online games are back when it returns. Computer, Pass & play and Nearby work without it.
        </Text>
      )}

      {/* The page stands still. Only a list too long for the screen moves, in its own box. */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listIn}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        testID="ludo-menu-list"
      >
        {invites.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Invitations</Text>
            {invites.map((invite) => (
              <View key={`${invite.gameId}-${invite.inviteId || ''}`} style={[styles.row, styles.rowMain]}>
                <View style={[styles.rowIcon, { backgroundColor: 'rgba(18, 200, 234, 0.16)' }]}>
                  <LudoIcon name="dice" size={18} color={THEME.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {invite.name || 'A connect'} invited you
                  </Text>
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {invite.playerCount || 2} players{invite.reinvite ? ' · come back to your seat' : ''}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => onDeclineInvite(invite)} style={styles.smallBtn}>
                  <Text style={styles.btnGhostText}>Dismiss</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onAcceptInvite(invite)}
                  style={[styles.smallBtn, styles.btnPrimary]}
                  testID={`ludo-invite-accept-${invite.gameId}`}
                >
                  <Text style={styles.btnPrimaryText}>Join</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {onJoinRoom ? <JoinRoomRow game="ludo" onPress={onJoinRoom} /> : null}

        {(games.length > 0 || nearbyGame) && (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Your games</Text>
              <TouchableOpacity onPress={onRefresh} style={styles.refresh} accessibilityLabel="Refresh your games" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <LudoIcon name="refresh" size={16} color={THEME.muted} />
              </TouchableOpacity>
            </View>
            {nearbyGame ? (
              <View style={styles.row}>
                <TouchableOpacity style={styles.rowMain} onPress={onResumeNearby} testID={`ludo-game-${nearbyGame.gameId}`}>
                  <View style={[styles.rowIcon, { backgroundColor: 'rgba(245, 184, 31, 0.18)' }]}>
                    <LudoIcon name="nearby" size={18} color={THEME.warn} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      Nearby match · {nearbyGame.playerCount} players
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {nearbyGame.role === 'host' ? 'Hosted on this phone' : "On the host's phone"}
                      {nearbyGame.code ? ` · Room ${nearbyGame.code}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.cta}>{nearbyGame.status === 'lobby' ? 'Waiting' : 'Playing'}</Text>
                  <LudoIcon name="next" size={16} color={THEME.accent} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.delete}
                  onPress={onEndNearby}
                  accessibilityLabel={nearbyGame.role === 'host' ? 'End nearby match' : 'Leave nearby match'}
                  testID={`ludo-game-remove-${nearbyGame.gameId}`}
                >
                  <LudoIcon name="close" size={18} color={THEME.danger} />
                </TouchableOpacity>
              </View>
            ) : null}
            {games.map((game) => {
              const turn = game.players?.[game.currentPlayer];
              return (
                <View key={game.gameId} style={styles.row}>
                  <TouchableOpacity style={styles.rowMain} onPress={() => onResume(game)} testID={`ludo-game-${game.gameId}`}>
                    <View style={styles.rowIcon}>
                      <LudoIcon name={GAME_ICON[game.mode] || 'dice'} size={18} color={THEME.text} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {labelOf(game)} · {game.playerCount} players
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {game.progress || 0}% done
                        {turn && game.status === 'playing' ? ` · ${turn.name}'s turn` : ''}
                        {game.updatedAt ? ` · ${new Date(game.updatedAt).toLocaleDateString()}` : ''}
                      </Text>
                      <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${Math.max(3, Math.min(100, game.progress || 0))}%` }]} />
                      </View>
                    </View>
                    <Text style={styles.cta}>{statusOf(game)}</Text>
                    <LudoIcon name="next" size={16} color={THEME.accent} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.delete}
                    onPress={() => onRemove(game)}
                    accessibilityLabel={game.isHost ? 'Delete game' : 'Leave game'}
                    testID={`ludo-game-remove-${game.gameId}`}
                  >
                    <LudoIcon name="close" size={18} color={THEME.danger} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
        {children}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 120,
    elevation: 20,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    backgroundColor: 'rgba(6, 11, 18, 0.72)',
  },
  card: {
    width: '100%',
    maxWidth: 300,
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    backgroundColor: THEME.bgElevated,
    alignItems: 'center',
  },
  pauseBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: THEME.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  title: { fontSize: 20, fontWeight: '800', color: THEME.text },
  by: { marginTop: 4, fontWeight: '600', color: THEME.accent },
  copy: { marginTop: 6, fontSize: 13, lineHeight: 18, color: THEME.muted, textAlign: 'center' },
  actions: { marginTop: 14, alignSelf: 'stretch', gap: 8 },
  btn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: { backgroundColor: THEME.accent, borderColor: THEME.accent },
  btnPrimaryText: { color: THEME.onAccent, fontWeight: '800' },
  btnDisabled: { opacity: 0.5 },
  btnGhost: { borderWidth: 1, borderColor: THEME.border, backgroundColor: THEME.surface },
  btnGhostText: { color: THEME.text, fontWeight: '700' },
  panel: { flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12 },
  list: { flex: 1, marginTop: 6 },
  listIn: { paddingBottom: 20 },
  hero: { alignItems: 'center', paddingTop: 10, paddingBottom: 18 },
  heroPins: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 10 },
  heroTitle: { fontSize: 28, fontWeight: '800', color: THEME.text, letterSpacing: -0.5 },
  heroCopy: { marginTop: 6, fontSize: 14, lineHeight: 20, color: THEME.muted, textAlign: 'center', maxWidth: 320 },
  modes: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  modeCell: { width: '50%', padding: 5 },
  mode: {
    minHeight: 132,
    padding: 14,
    borderRadius: 22,
    backgroundColor: THEME.bgElevated,
    borderWidth: 1,
    borderColor: THEME.border,
    overflow: 'hidden',
  },
  modeShort: { minHeight: 112, padding: 12, borderRadius: 20 },
  modeIconShort: { width: 36, height: 36, borderRadius: 12, marginBottom: 8 },
  modeGlow: { position: 'absolute', width: 130, height: 130, borderRadius: 65, right: -50, top: -56, opacity: 0.2 },
  modeIcon: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  modeTitle: { color: THEME.text, fontWeight: '800', fontSize: 16 },
  modeSub: { color: THEME.muted, fontSize: 12.5, lineHeight: 17, marginTop: 3 },
  offline: { marginTop: 12, fontSize: 12.5, color: THEME.muted, textAlign: 'center' },
  section: { marginTop: 14, gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: THEME.muted, letterSpacing: 0.8, textTransform: 'uppercase' },
  refresh: { padding: 4 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.bgElevated,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surfaceHover,
  },
  rowTitle: { color: THEME.text, fontWeight: '700', fontSize: 14 },
  rowSub: { color: THEME.muted, fontSize: 12, marginTop: 2 },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: THEME.surfaceHover, marginTop: 7, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: THEME.accent },
  cta: { color: THEME.accent, fontWeight: '800', fontSize: 12 },
  delete: {
    width: 44,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(240, 97, 109, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
