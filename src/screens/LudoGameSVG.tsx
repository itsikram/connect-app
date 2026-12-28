import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import GamePage from '../components/GamePage';
import { useSelector } from 'react-redux';
import { useLudoGame } from '../contexts/LudoGameContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../lib/api';
import { SITE } from '../config/legalLinks';
import { RootState } from '../store';
import ProfileImage from '../components/ProfileImage';
import {
  BOARD_CELLS,
  CENTER_DICE_CELLS,
  COLORS,
  DICE_FACE_CELLS,
  DICE_PAD_CELLS,
  FINISHED_TOKEN_BAND_CELLS,
  FINISHED_TOKEN_GAP_CELLS,
  HOME_POSITIONS,
  PLAYER_NAMES,
  SEAT_THEME,
  START_CELLS,
  THEME,
} from '../lib/ludo/constants';
import { Dice3D } from '../lib/ludo/DiceSVG';
import { GameBoard } from '../lib/ludo/GameBoard';
import { GameHeader } from '../lib/ludo/GameHeader';
import { GamesPanel, PausedOverlay, type LudoMode } from '../lib/ludo/PauseViews';
import { GameEndedScreen, IncomingInviteModal, PlayerDock, WinnerModal } from '../lib/ludo/GameOverlays';
import {
  cellFor,
  getBoardSeatIndex,
  getPlayerIndexForBoardSeat,
  getRenderPlayerOrder,
  getTokenOffset,
} from '../lib/ludo/helpers';
import { PlayerSelectionModal } from '../lib/ludo/PlayerSelectionModal';
import { PlayerEditorModal } from '../lib/ludo/PlayerEditorModal';
import { useLudoAudio, type PlayOptions } from '../lib/ludo/useLudoAudio';
import { useConnectionHealth } from '../lib/ludo/useConnectionHealth';
import { useConnectSearch } from '../lib/ludo/useConnectSearch';
import { useLudoRequest, useServerGame } from '../lib/ludo/useServerGame';
import { FunFxLayer, createBurst, type FxBurst } from '../lib/ludo/FunFxLayer';
import { LudoIcon } from '../lib/ludo/LudoIcons';
import { NearbySheet } from '../lib/ludo/NearbySheet';
import { useBoardRoom } from '../lib/ludo/useBoardRoom';
import { SeatPanel } from '../lib/ludo/SeatPanel';
import { TokenView, type TokenPlace } from '../lib/ludo/Token';
import { LUDO_DEVICE, useLudoLink } from '../lib/ludo/device';
import { getLanSession, isLanGameId, useHostTap, useLanStatus, type LanIdentity } from '../lib/ludo/lan';
import { allGames, isDeviceSetup, useDeviceGames } from '../lib/deviceGame';
import type { FeedEvent } from '../lib/ludo/stateFeed';
import type { ConnectUser, GameSummary, LudoInvite, Player, ServerPlayer, ServerState } from '../lib/ludo/types';
import { keepAskingGameServer } from '../lib/keepAskingGameServer';

const DICE_TUMBLE_MS = 450;
const NOTICE_MS = 3500;
// The dark tray the board sits in.
const FRAME = 7;
// Height of a row of name plates, and of a lower one on a short screen.
const PLATES = 61;
const SLIM_PLATES = 53;
const PLACES = ['1st', '2nd', '3rd', '4th'];

export interface LudoGameSVGProps {
  /** The game on screen (the navigation route's param); none = the Ludo menu. */
  gameId?: string | null;
  /** Opened from an invite: take the seat once the game is loaded. */
  acceptInvite?: { slotIndex?: number } | null;
  /** The screen in front. The menu stays open underneath a game. */
  focused?: boolean;
  /** Show another game (or a new one). */
  onOpenGame?: (gameId: string, options?: { acceptInvite?: { slotIndex?: number }; replace?: boolean }) => void;
  /** Back to the Ludo menu. */
  onShowMenu?: () => void;
  /** Close Ludo entirely. */
  onExit?: () => void;
}

const canControlSeat = (state: ServerState | null, me: string, index: number) => {
  const seat = state?.players?.[index];
  if (!seat || !me) return false;
  if (seat.kind === 'human') return String(seat.profileId) === String(me);
  if (seat.kind === 'local') return String(state?.hostId) === String(me);
  return false;
};

const asPlayers = (players: ServerPlayer[]) => players as unknown as Player[];

// ------------------------------------------------------------- sound + fx

const useSoundFx = () => {
  const { soundsEnabled, playSound: playAudio, toggleSounds } = useLudoAudio();
  const [fxBursts, setFxBursts] = useState<FxBurst[]>([]);
  const boardShake = useRef(new Animated.Value(0)).current;
  const boardBounce = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const reduceMotionRef = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotionRef.current = Boolean(enabled);
        setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
  }, []);
  const removeFxBurst = useCallback((id: string) => {
    setFxBursts((prev) => prev.filter((b) => b.id !== id));
  }, []);
  /** Sparks (and for big moments a caption) over the board. */
  const burst = useCallback((kind: string, scale = 1, at: { x?: number; y?: number; color?: string } = {}) => {
    const next = createBurst(kind, scale, at);
    if (next) setFxBursts((prev) => [...prev.slice(-4), next]);
  }, []);
  /** A hit: the board jolts sideways. */
  const shake = useCallback(() => {
    if (reduceMotionRef.current) return;
    boardShake.setValue(0);
    Animated.timing(boardShake, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: true }).start();
  }, [boardShake]);
  /** Good news: the board gives a small bounce. */
  const bounce = useCallback(() => {
    if (reduceMotionRef.current) return;
    boardBounce.setValue(0);
    Animated.timing(boardBounce, { toValue: 1, duration: 520, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [boardBounce]);
  const playSound = useCallback((kind: string, options?: PlayOptions) => playAudio(kind, options), [playAudio]);
  return { soundsEnabled, toggleSounds, playSound, burst, shake, bounce, fxBursts, removeFxBurst, boardShake, boardBounce, reduceMotion };
};

// ---------------------------------------------------------------- invites

const useInvites = (me: string) => {
  const { emit, on, off, isConnected } = useSocket();
  const [invites, setInvites] = useState<LudoInvite[]>([]);
  // The newest invite that arrived live (shown as a dialog).
  const [latest, setLatest] = useState<LudoInvite | null>(null);
  useEffect(() => {
    if (!me) return undefined;
    const normalize = (invite: LudoInvite): LudoInvite => ({
      ...invite,
      from: invite.from || invite.by,
      by: invite.by || invite.from,
    });
    const onList = (payload: { invites?: LudoInvite[] }) =>
      setInvites((Array.isArray(payload?.invites) ? payload.invites : []).map(normalize));
    const onOne = (payload: LudoInvite) => {
      if (!payload?.gameId) return;
      if (payload.to && String(payload.to) !== String(me)) return;
      const invite = normalize(payload);
      setInvites((prev) => [invite, ...prev.filter((i) => i.gameId !== invite.gameId)]);
      setLatest(invite);
    };
    on('ludo:invites', onList);
    on('ludo:invite', onOne);
    return () => {
      off('ludo:invites', onList);
      off('ludo:invite', onOne);
    };
  }, [me, on, off]);
  useEffect(() => {
    if (me && isConnected) emit('ludo:invites:get', {});
  }, [me, isConnected, emit]);
  const decline = useCallback(
    (invite: LudoInvite) => {
      setInvites((prev) => prev.filter((i) => i.gameId !== invite.gameId));
      setLatest((prev) => (prev?.gameId === invite.gameId ? null : prev));
      emit('ludo:invites:dismiss', { gameId: invite.gameId, by: invite.from });
      api.post('/notification/resolve-ludo-invite', { gameId: invite.gameId, inviterId: invite.from }).catch(() => null);
    },
    [emit],
  );
  const forget = useCallback((gameId: string) => {
    setInvites((prev) => prev.filter((i) => i.gameId !== gameId));
    setLatest((prev) => (prev?.gameId === gameId ? null : prev));
  }, []);
  return { invites, latest, decline, forget };
};

// =================================================================== menu

interface ScreenProps extends LudoGameSVGProps {
  me: string;
  myProfile: any;
  fx: ReturnType<typeof useSoundFx>;
  invites: ReturnType<typeof useInvites>;
  notice: string;
  setNotice: (text: string) => void;
}

const LudoMenu: React.FC<ScreenProps> = ({ me, myProfile, fx, invites, notice, setNotice, focused = true, onOpenGame, onExit }) => {
  const { emit, on, off, isConnected } = useSocket();
  const request = useLudoRequest(emit);
  const { pendingLudoInvite, consumeLudoInvite } = useLudoGame();
  const [serverGames, setGames] = useState<GameSummary[]>([]);
  // Against the computer and passing one phone: those matches live on this phone.
  const here = useDeviceGames<GameSummary>(LUDO_DEVICE, me, focused);
  const askHere = useLudoRequest(here.games.emit);
  const games = allGames(here.list, serverGames) || [];
  const [showSelection, setShowSelection] = useState(false);
  const [showNearby, setShowNearby] = useState(false);
  const [creating, setCreating] = useState(false);
  const lanStatus = useLanStatus();
  const lanIdentity = useMemo<LanIdentity>(
    () => ({ profileId: me, name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic }),
    [me, myProfile?.fullName, myProfile?.profilePic, myProfile?.coverPic],
  );

  const [playerCount, setPlayerCount] = useState(4);
  const [onlineMode, setOnlineMode] = useState(false);
  const [playWithComputer, setPlayWithComputer] = useState(false);
  const [selectedConnects, setSelectedConnects] = useState<ConnectUser[]>([]);
  const [invitedSlots, setInvitedSlots] = useState<Record<string, number>>({});
  const [localSeats, setLocalSeats] = useState<Record<number, { name?: string; avatar?: string; cover?: string; profileId?: string }>>({});
  const search = useConnectSearch(me, showSelection);

  const refreshGames = useCallback(async () => {
    const result = await request('ludo:games:get', {});
    if (result?.ok) setGames(Array.isArray(result.games) ? result.games : []);
    return result;
  }, [request]);

  // Also on the way back from a game: it may be saved, or over.
  useEffect(() => {
    return isConnected && focused ? keepAskingGameServer(refreshGames) : undefined;
  }, [isConnected, focused, refreshGames]);

  // A live invite opens its own dialog; two modals at once don't show on iOS.
  useEffect(() => {
    if (!invites.latest) return;
    setShowSelection(false);
    setShowNearby(false);
  }, [invites.latest]);

  useEffect(() => {
    const onGames = (payload: { games?: GameSummary[] }) => setGames(Array.isArray(payload?.games) ? payload.games : []);
    // A seat handed to the computer is no longer this player's game.
    const onSeatReplaced = () => {
      refreshGames();
    };
    on('ludo:games', onGames);
    on('ludo:seat:replaced', onSeatReplaced);
    return () => {
      off('ludo:games', onGames);
      off('ludo:seat:replaced', onSeatReplaced);
    };
  }, [on, off, refreshGames]);

  const seatName = (index: number) => PLAYER_NAMES[getBoardSeatIndex(index, playerCount)];
  const connectById = (id: string) =>
    [...selectedConnects, ...search.list, ...search.results].find((c) => String(c?._id) === String(id));

  const nextOpenSlot = () => {
    const taken = new Set(Object.values(invitedSlots).map(Number));
    Object.entries(localSeats).forEach(([slot, seat]) => {
      if (seat?.profileId) taken.add(Number(slot));
    });
    for (let i = 1; i < playerCount; i++) if (!taken.has(i)) return i;
    return null;
  };

  const draftPlayers = useMemo(() => {
    const slotOwner: Record<number, ConnectUser | undefined> = {};
    Object.entries(invitedSlots).forEach(([id, slot]) => {
      slotOwner[slot] = connectById(id);
    });
    return Array.from({ length: playerCount }, (_, i) => {
      const color = COLORS[getBoardSeatIndex(i, playerCount)];
      const base = { id: i, color, pieces: [], isActive: true } as unknown as Player;
      if (i === 0) return { ...base, name: myProfile?.fullName || 'You', avatar: myProfile?.profilePic, profileId: me };
      const invited = onlineMode ? slotOwner[i] : undefined;
      if (invited) return { ...base, name: invited.fullName || 'Invited', avatar: invited.profilePic };
      const local = localSeats[i];
      if (local?.profileId || (!onlineMode && local)) {
        return { ...base, name: local.name || seatName(i), avatar: local.avatar, profileId: local.profileId };
      }
      if (playWithComputer || onlineMode) return { ...base, name: `Computer ${i}`, isBot: playWithComputer };
      return { ...base, name: seatName(i) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerCount, invitedSlots, localSeats, onlineMode, playWithComputer, myProfile, me, selectedConnects, search.list, search.results]);

  const invitedStatusByConnectId = useMemo(() => {
    const status: Record<string, string> = {};
    if (onlineMode) Object.keys(invitedSlots).forEach((id) => (status[id] = 'invited'));
    return status;
  }, [invitedSlots, onlineMode]);

  const inviteConnect = (connect: ConnectUser) => {
    if (!connect?._id) return;
    setOnlineMode(true);
    setPlayWithComputer(false);
    if (invitedSlots[connect._id] != null) return;
    const slot = nextOpenSlot();
    if (slot == null) return;
    setInvitedSlots((prev) => ({ ...prev, [connect._id]: slot }));
    setSelectedConnects((prev) => (prev.some((c) => c._id === connect._id) ? prev : [...prev, connect]));
  };

  const assignConnectOffline = (connect: ConnectUser, slotIndex?: number) => {
    if (!connect?._id) return;
    const slot = Number.isInteger(slotIndex) && (slotIndex as number) > 0 ? (slotIndex as number) : nextOpenSlot();
    if (slot == null) return;
    setLocalSeats((prev) => ({
      ...prev,
      [slot]: { name: connect.fullName, avatar: connect.profilePic, cover: connect.coverPic || connect.cover, profileId: connect._id },
    }));
    setSelectedConnects((prev) => (prev.some((c) => c._id === connect._id) ? prev : [...prev, connect]));
  };

  const create = useCallback(
    async (count: number, seats: any[]) => {
      setCreating(true);
      const result = await (isDeviceSetup({ seats }) ? askHere : request)('ludo:create', {
        playerCount: count,
        seats,
        host: { name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic },
      });
      setCreating(false);
      if (!result?.ok || !result.gameId) {
        setNotice(result?.message || "Couldn't start the game. Try again.");
        return;
      }
      setShowSelection(false);
      onOpenGame?.(result.gameId);
    },
    [request, askHere, myProfile, setNotice, onOpenGame],
  );

  // "Invite X to Ludo" from elsewhere in the app (header, assistant).
  useEffect(() => {
    if (!pendingLudoInvite?.id || pendingLudoInvite.gameId || !isConnected) return;
    const target = pendingLudoInvite;
    consumeLudoInvite();
    create(2, [{ kind: 'invite', profileId: target.id, name: target.name, avatar: target.profilePic }]);
  }, [pendingLudoInvite, isConnected, consumeLudoInvite, create]);

  const confirmPlayerCount = async () => {
    if (creating) return;
    fx.playSound('buttonClick');
    const slots: Record<string, number> = { ...invitedSlots };
    if (onlineMode) {
      const taken = new Set(Object.values(slots).map(Number));
      selectedConnects.forEach((connect) => {
        if (slots[connect._id] != null) return;
        for (let i = 1; i < playerCount; i++) {
          if (!taken.has(i)) {
            slots[connect._id] = i;
            taken.add(i);
            break;
          }
        }
      });
    }
    const bySlot: Record<number, string> = {};
    Object.entries(slots).forEach(([id, slot]) => {
      bySlot[slot] = id;
    });
    const seats: any[] = [];
    for (let i = 1; i < playerCount; i++) {
      const local = localSeats[i];
      if (onlineMode && bySlot[i]) {
        const connect = connectById(bySlot[i]);
        seats.push({ kind: 'invite', profileId: bySlot[i], name: connect?.fullName, avatar: connect?.profilePic });
      } else if (onlineMode || (playWithComputer && !local?.profileId)) {
        seats.push({ kind: 'bot' });
      } else {
        seats.push({ kind: 'local', name: local?.name || seatName(i), avatar: local?.avatar, cover: local?.cover });
      }
    }
    await create(playerCount, seats);
  };

  const pickMode = (mode: LudoMode) => {
    fx.playSound('buttonClick');
    if (mode === 'nearby') {
      setShowNearby(true);
      return;
    }
    setOnlineMode(mode === 'online');
    setPlayWithComputer(mode === 'computer');
    setShowSelection(true);
  };

  // The match this phone hosts or joined on the local network, if any.
  const nearbyGame =
    lanStatus.role !== 'none' && lanStatus.gameId
      ? {
          gameId: lanStatus.gameId,
          code: lanStatus.code,
          role: lanStatus.role,
          status: lanStatus.lastState?.status || ('lobby' as const),
          playerCount: lanStatus.lastState?.playerCount || 2,
        }
      : null;
  const endNearbyGame = () => {
    if (!nearbyGame) return;
    const hosting = nearbyGame.role === 'host';
    Alert.alert(
      hosting ? 'End this nearby match?' : 'Leave this nearby match?',
      hosting ? 'It runs on this phone, so it ends for everyone in it.' : 'A computer takes over your seat.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: hosting ? 'End match' : 'Leave',
          style: 'destructive',
          onPress: () => getLanSession().emit('ludo:leave', { gameId: nearbyGame.gameId }, () => {}),
        },
      ],
    );
  };

  const removeGame = (game: GameSummary) => {
    Alert.alert(
      game.isHost ? 'Delete this game?' : 'Leave this game?',
      game.isHost ? "It ends for everyone in it and can't be resumed." : 'A computer takes over your seat.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: game.isHost ? 'Delete' : 'Leave',
          style: 'destructive',
          onPress: async () => {
            const mine = here.games.isMine(game.gameId);
            const result = await (mine ? askHere : request)('ludo:leave', { gameId: game.gameId });
            if (!result?.ok && result?.error !== 'not_found') setNotice(result?.message || "Couldn't remove the game.");
            if (mine) here.refresh();
            else refreshGames();
          },
        },
      ],
    );
  };

  return (
    <GamePage style={styles.root}>
      {focused && <StatusBar barStyle="light-content" />}
      <View style={styles.bgBlobA} />
      <View style={styles.bgBlobB} />
      <GameHeader
        gameStarted={false}
        playWithComputer={false}
        gameId={null}
        onStartGame={() => pickMode('local')}
        onExitGame={() => onExit?.()}
        soundsEnabled={fx.soundsEnabled}
        onToggleSounds={fx.toggleSounds}
      />
      {notice ? (
        <Text style={styles.notice} testID="ludo-notice">
          {notice}
        </Text>
      ) : null}
      <GamesPanel
        games={games}
        invites={invites.invites}
        connected={isConnected}
        onStartNew={() => pickMode('local')}
        onPickMode={pickMode}
        nearbyGame={nearbyGame}
        onResumeNearby={() => nearbyGame && onOpenGame?.(nearbyGame.gameId)}
        onEndNearby={endNearbyGame}
        onResume={(game) => onOpenGame?.(game.gameId)}
        onRemove={removeGame}
        onRefresh={refreshGames}
        onAcceptInvite={(invite) => {
          invites.forget(invite.gameId);
          onOpenGame?.(invite.gameId, { acceptInvite: { slotIndex: invite.slotIndex } });
        }}
        onDeclineInvite={invites.decline}
      >
        <TouchableOpacity style={styles.closeLink} onPress={() => onExit?.()} testID="ludo-close">
          <Text style={styles.closeLinkText}>Close Ludo</Text>
        </TouchableOpacity>
      </GamesPanel>

      <NearbySheet
        visible={showNearby}
        me={lanIdentity}
        onClose={() => setShowNearby(false)}
        onOpenGame={(id, take) => {
          setShowNearby(false);
          onOpenGame?.(id, take ? { acceptInvite: {} } : undefined);
        }}
        playSound={fx.playSound}
      />

      <PlayerSelectionModal
        show={showSelection}
        selectedPlayerCount={playerCount}
        onlineMode={onlineMode}
        playWithComputer={playWithComputer}
        connectSearchQuery={search.query}
        loadingSearch={search.loading}
        searchResults={search.results}
        connectList={search.list}
        selectedConnects={selectedConnects}
        invitedStatusByConnectId={invitedStatusByConnectId}
        players={draftPlayers}
        myProfile={myProfile}
        onPlayerCountChange={(count) => {
          setPlayerCount(count);
          setInvitedSlots((prev) => {
            const next: Record<string, number> = {};
            Object.entries(prev).forEach(([id, slot]) => {
              if (slot < count) next[id] = slot;
            });
            return next;
          });
        }}
        onOnlineModeToggle={() =>
          setOnlineMode((prev) => {
            if (!prev) setPlayWithComputer(false);
            return !prev;
          })
        }
        onPlayWithComputerToggle={() =>
          setPlayWithComputer((prev) => {
            if (!prev) setOnlineMode(false);
            return !prev;
          })
        }
        onConnectSearchChange={search.onChange}
        onConnectSelect={(connect, isSelected) => {
          if (isSelected) {
            setSelectedConnects((prev) => prev.filter((c) => c._id !== connect._id));
            setInvitedSlots((prev) => {
              const next = { ...prev };
              delete next[connect._id];
              return next;
            });
            return;
          }
          setSelectedConnects((prev) => [...prev, connect].slice(0, Math.max(0, playerCount - 1)));
        }}
        onInviteConnect={inviteConnect}
        onAssignConnectOffline={(connect) => assignConnectOffline(connect)}
        onGetNextOpenSlot={nextOpenSlot}
        onCancel={() => setShowSelection(false)}
        onConfirmPlayerCount={confirmPlayerCount}
      />

      {creating && (
        <View style={styles.overlay} testID="ludo-creating">
          <View style={styles.card}>
            <ActivityIndicator color={THEME.accent} size="large" />
            <Text style={[styles.cardTitle, { marginTop: 12 }]}>Starting game…</Text>
          </View>
        </View>
      )}
    </GamePage>
  );
};

// ================================================================== board

const LudoBoard: React.FC<ScreenProps & { gameId: string }> = ({
  gameId,
  acceptInvite,
  me,
  myProfile,
  fx,
  invites,
  notice,
  setNotice,
  focused = true,
  onOpenGame,
  onShowMenu,
  onExit,
}) => {
  // The Connect server for an online game, the host's phone for a nearby one.
  const link = useLudoLink(gameId, me);
  const { emit, on, off, isConnected, nearby } = link;
  // The page never scrolls, so the board takes what the name plates, the hint
  // and the tools leave. On a short screen those get lower (`slim`) first.
  const room = useBoardRoom();
  const padding = Math.min(20, Math.max(10, room.width * 0.035));
  const wide = Math.min(room.width - padding * 2 - FRAME * 2, room.width <= 768 ? 520 : 600);
  const slim = room.height - PLATES - (PLATES + 48 + 36) - 4 * 10 - 2 * 12 - FRAME * 2 < wide;
  const gap = slim ? 6 : 10;
  const edge = slim ? 6 : 12;
  const plates = slim ? SLIM_PLATES : PLATES;
  const tall = room.heightLeft({ above: plates, below: plates + (slim ? 42 + 34 : 48 + 36) + 2 * gap }, 2 * gap + 2 * edge) - FRAME * 2;
  const BOARD_SIZE = Math.floor(Math.max(150, Math.min(wide, tall)));
  const CELL_SIZE = BOARD_SIZE / BOARD_CELLS;
  const tokenSize = Math.max(14, Math.round(CELL_SIZE));
  const finishedTokenSize = Math.max(10, Math.round(CELL_SIZE * 0.6));
  const fxScale = Math.min(1.1, Math.max(0.7, BOARD_SIZE / 420));

  const [removedReason, setRemovedReason] = useState<string | null>(null);
  const [winnerToShow, setWinnerToShow] = useState<number | null>(null);
  const [pendingMove, setPendingMove] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [inviteCopied, setInviteCopied] = useState(false);
  const autoAcceptRef = useRef(false);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const boardIn = useRef(new Animated.Value(0)).current;
  const viewRef = useRef<{ state: ServerState | null }>({ state: null });

  /** Where a square is, in pixels from the middle of the board. */
  const spotOf = (seat: number, steps: number) => {
    const view = viewRef.current.state;
    const pos = cellFor(seat, steps, view?.playerCount || 4, view?.pathLength);
    return { x: (pos.x + 0.5 - BOARD_CELLS / 2) * CELL_SIZE, y: (pos.y + 0.5 - BOARD_CELLS / 2) * CELL_SIZE, cell: pos };
  };

  // Each moment of play gets its sound, and the big ones an effect.
  const onFeedEvent = (kind: FeedEvent, detail: any = {}) => {
    const view = viewRef.current.state;
    const seat = Number(detail.seat) || 0;
    const tint = SEAT_THEME[getBoardSeatIndex(seat, view?.playerCount || 4)]?.light;
    switch (kind) {
      case 'diceRoll':
      case 'diceLand':
        fx.playSound(kind);
        break;
      case 'rolledSix':
        fx.playSound('rolledSix');
        fx.burst('rolledSix', fxScale);
        fx.bounce();
        break;
      case 'threeSixes':
        fx.playSound('threeSixes');
        fx.burst('threeSixes', fxScale);
        fx.shake();
        break;
      case 'pieceOut':
        fx.playSound('pieceOut');
        fx.burst('pieceOut', fxScale, { ...spotOf(seat, 1), color: tint });
        break;
      case 'pieceMove':
        // Each step a little higher, like counting the squares out loud.
        fx.playSound('pieceMove', { rate: 1 + Math.min(Number(detail.index) || 0, 6) * 0.045 });
        break;
      case 'pieceLand': {
        const spot = spotOf(seat, Number(detail.to) || 1);
        if (START_CELLS.some((cell) => cell.x === spot.cell.x && cell.y === spot.cell.y)) {
          fx.playSound('safeSpot');
          fx.burst('safeSpot', fxScale, spot);
        }
        break;
      }
      case 'pieceHome':
        fx.playSound('pieceHome');
        fx.burst('pieceHome', fxScale, { color: tint });
        break;
      case 'capture':
        fx.playSound('capture');
        fx.burst('capture', fxScale, spotOf(seat, Number(detail.to) || 1));
        fx.shake();
        break;
      case 'win':
        fx.playSound(view?.mode === 'local' || canControlSeat(view, me, seat) ? 'win' : 'lose');
        fx.burst('win', fxScale);
        fx.bounce();
        setWinnerToShow(seat);
        break;
      case 'turnChange':
        fx.playSound(view?.mode !== 'local' && canControlSeat(view, me, seat) ? 'yourTurn' : 'turnChange');
        break;
      default:
        break;
    }
  };

  const { snapshot, joinInfo, actions, request } = useServerGame({
    emit,
    on,
    off,
    isConnected,
    gameId,
    onEvent: onFeedEvent,
    onRemoved: (payload) => setRemovedReason(payload?.reason || 'removed'),
    onSeatReplaced: () => setRemovedReason('replaced'),
  });
  const { state, pieces, moving, dice } = snapshot;
  viewRef.current.state = state;
  const animating = Boolean(moving);

  const players = state?.players || [];
  const playerCount = state?.playerCount || 4;
  const pathLength = state?.pathLength;
  const maxSteps = state?.maxSteps || 57;
  const stepMs = state?.stepMs || 150;
  const isHost = Boolean(state && String(state.hostId) === String(me));
  const mySeat = players.findIndex((p) => p.kind === 'human' && String(p.profileId) === String(me));
  const isMember = mySeat >= 0 || isHost;
  const myIndex = mySeat >= 0 ? mySeat : 0;
  const current = state?.currentPlayer ?? 0;
  const controlsCurrent = canControlSeat(state, me, current);
  const otherHumans = players.some((p, i) => i !== mySeat && p.kind === 'human');
  const isOnlineGame = state?.mode === 'online' || otherHumans;
  const paused = Boolean(state?.paused);
  const ended = Boolean(state?.gameEnded);
  const lobby = state?.status === 'lobby';
  // Nearby host: friends can also join by holding their phone against this one (NFC).
  const hostTap = useHostTap({
    active: nearby && isHost && lobby,
    name: myProfile?.fullName,
    status: link.status,
    onNote: setNotice,
  });
  const playing = state?.status === 'playing';
  const renderOrder = useMemo(() => getRenderPlayerOrder(playerCount), [playerCount]);
  const connectionHealth = useConnectionHealth(true, isConnected, emit, isMember ? gameId : null);
  const connectionReady = connectionHealth === 'ok';
  const canTapDice =
    playing &&
    state?.phase === 'roll' &&
    controlsCurrent &&
    !paused &&
    connectionReady &&
    !dice.rolling &&
    !animating &&
    !busyAction;
  const myMovable =
    playing && state?.phase === 'move' && controlsCurrent && !paused && connectionReady && !animating && !pendingMove
      ? new Set(state?.movable || [])
      : new Set<number>();
  const search = useConnectSearch(me, editing != null);
  const joinedCount = players.filter((p) => p.kind !== 'open').length;

  // One shared beat for everything that pulses (movable tokens, the dice ring).
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  // The board settles into place when it opens.
  const hasState = Boolean(state);
  useEffect(() => {
    if (!hasState) return;
    Animated.spring(boardIn, { toValue: 1, friction: 8, tension: 70, useNativeDriver: true }).start();
  }, [hasState, boardIn]);

  // The screen stays on while a board is open.
  useEffect(() => {
    let keepAwake: any = null;
    try {
      keepAwake = require('expo-keep-awake');
      Promise.resolve(keepAwake.activateKeepAwakeAsync?.('ludo')).catch(() => {});
    } catch {
      keepAwake = null;
    }
    return () => {
      try {
        Promise.resolve(keepAwake?.deactivateKeepAwake?.('ludo')).catch(() => {});
      } catch {
        // Not available here.
      }
    };
  }, []);

  // A chime when someone takes a seat in the waiting room.
  const joinedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!lobby) {
      joinedRef.current = null;
      return;
    }
    if (joinedRef.current != null && joinedCount > joinedRef.current) fx.playSound('join');
    joinedRef.current = joinedCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby, joinedCount]);

  const report = useCallback(
    (result: any) => {
      if (result && !result.ok && result.error !== 'wrong_phase') {
        fx.playSound('error');
        setNotice(result.message || 'Something went wrong.');
      }
      return result;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setNotice, fx.playSound],
  );

  // Opened from an invite (or by joining a nearby game): take the seat once
  // the game is loaded.
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current) return;
    if (joinInfo.status !== 'ready' || !state) return;
    autoAcceptRef.current = true;
    invites.forget(gameId);
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice(lobby ? 'That seat was taken.' : 'This match has already started.');
      return;
    }
    if (!nearby) api.post('/notification/resolve-ludo-invite', { gameId, inviterId: state.hostId }).catch(() => null);
    actions.accept(acceptInvite.slotIndex).then(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptInvite, joinInfo.status, joinInfo.canJoin, state, isMember]);

  const roll = async () => {
    if (!canTapDice) return;
    report(await actions.roll(current));
  };
  const movePiece = async (pieceIndex: number) => {
    if (pendingMove) return;
    setPendingMove(true);
    const result = await actions.move(pieceIndex);
    setPendingMove(false);
    report(result);
  };
  const pauseGame = async () => {
    fx.playSound('buttonClick');
    report(await actions.pause(myProfile?.fullName || players[myIndex]?.name));
  };
  const resumeGame = async () => {
    fx.playSound('buttonClick');
    report(await actions.resume());
  };
  const saveAndExit = async () => {
    fx.playSound('buttonClick');
    if (!paused && playing) await actions.pause(myProfile?.fullName || players[myIndex]?.name);
    onShowMenu?.();
  };

  const leaveGame = () => {
    Alert.alert(
      'Leave this game?',
      !isMember
        ? "You'll stop watching this game."
        : isHost
          ? nearby
            ? 'The match runs on this phone, so it ends for everyone who joined.'
            : isOnlineGame
              ? "You're the host — the match ends for everyone who joined. To finish it later, use Pause → Save & exit."
              : 'This game will be deleted. To finish it later, use Pause → Save & exit.'
          : "You'll leave the match; a computer takes over your seat.",
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            if (isMember) {
              setBusyAction(true);
              await actions.leave();
              setBusyAction(false);
            }
            onExit?.();
          },
        },
      ],
    );
  };

  const restartGame = () => {
    Alert.alert('Restart from the beginning?', 'This game is replaced by a new one with the same players.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restart',
        style: 'destructive',
        onPress: async () => {
          if (!state) return;
          setBusyAction(true);
          const seats = players
            .slice(1)
            .map((p) => (p.kind === 'local' ? { kind: 'local', name: p.name, avatar: p.avatar, cover: p.cover } : { kind: 'bot' }));
          const created = await request('ludo:create', {
            playerCount,
            seats,
            host: { name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic },
          });
          if (created?.ok && created.gameId) {
            await actions.leave();
            setBusyAction(false);
            onOpenGame?.(created.gameId, { replace: true });
            return;
          }
          setBusyAction(false);
          report(created);
        },
      },
    ]);
  };

  const copyInviteLink = async () => {
    try {
      const url = `${SITE}/ludo-game/${encodeURIComponent(gameId)}`;
      const result = await Share.share({
        message: `${myProfile?.fullName || 'A connect'} invited you to play Ludo on Connect.\n${url}`,
        url,
        title: 'Ludo Invitation',
      });
      if (result.action !== Share.dismissedAction) {
        setInviteCopied(true);
        setTimeout(() => setInviteCopied(false), 2000);
      }
    } catch {
      setInviteCopied(false);
    }
  };

  const openEditor = (index: number) => {
    if (!players[index]) return;
    setEditing(index);
    setEditName(players[index]?.name || '');
    setEditAvatar(players[index]?.avatar || '');
    fx.playSound('buttonClick');
  };
  const closeEditor = () => {
    setEditing(null);
    setEditName('');
    setEditAvatar('');
  };
  const saveEditor = async () => {
    const seat = editing != null ? players[editing] : null;
    if (isHost && seat && editing != null && (seat.kind === 'local' || seat.kind === 'bot' || seat.kind === 'open')) {
      const avatar = editAvatar.trim();
      report(await actions.updateSeat(editing, { name: editName.trim(), avatar: avatar && !avatar.startsWith('data:') ? avatar : undefined }));
    }
    closeEditor();
  };
  const replaceWithComputer = async (index: number) => {
    fx.playSound('buttonClick');
    closeEditor();
    report(await actions.replaceWithComputer(index));
  };

  // --------------------------------------------------------------- views

  // A nearby match lives on a phone; once that session is over it is gone.
  const lostNearby = nearby && link.gone && !state;
  if (removedReason || joinInfo.status === 'not_found' || lostNearby) {
    const text =
      removedReason === 'host_left'
        ? 'The host ended this game.'
        : removedReason === 'replaced'
          ? 'The host gave your seat to the computer.'
          : lostNearby
            ? "This nearby game is over, or the host's phone is out of reach."
            : 'This game has ended or no longer exists.';
    return (
      <GamePage style={styles.root}>
        <View style={styles.centered} testID="ludo-game-gone">
          <View style={styles.goneBadge}>
            <LudoIcon name="dice" size={30} color={THEME.muted} />
          </View>
          <Text style={styles.cardTitle}>Game unavailable</Text>
          <Text style={styles.cardBody}>{text}</Text>
          <TouchableOpacity style={[styles.primaryBtn, { maxWidth: 280 }]} onPress={() => onShowMenu?.()} testID="ludo-back-to-menu">
            <Text style={styles.primaryBtnText}>Back to Ludo</Text>
          </TouchableOpacity>
        </View>
      </GamePage>
    );
  }

  if (ended && state) {
    const standings = (state.standings?.length ? state.standings : state.winners).map((w) => ({
      ...w,
      id: getBoardSeatIndex(w.seat ?? w.id, playerCount),
    }));
    return (
      <GamePage style={styles.root}>
        {focused && <StatusBar barStyle="light-content" />}
        <GameEndedScreen winners={standings as unknown as Player[]} onResetGame={() => onShowMenu?.()} />
      </GamePage>
    );
  }

  if (!state) {
    return (
      <GamePage style={styles.root}>
        <View style={styles.centered}>
          <ActivityIndicator color={THEME.accent} size="large" />
          <Text style={styles.cardBody}>
            {joinInfo.status === 'error' ? joinInfo.message || "Couldn't open the game. Retrying…" : 'Opening game…'}
          </Text>
          <TouchableOpacity style={styles.ghostBtn} onPress={() => onShowMenu?.()}>
            <Text style={styles.ghostBtnText}>Back to Ludo</Text>
          </TouchableOpacity>
        </View>
      </GamePage>
    );
  }

  const showJoinPrompt = !isMember && joinInfo.canJoin && !acceptInvite;
  const currentSeat = players[current];
  const pickToken = state.phase === 'move' && controlsCurrent && !animating;
  const turnHint = lobby
    ? 'Waiting…'
    : paused
      ? 'Paused'
      : !controlsCurrent
        ? currentSeat?.isBot
          ? 'Computer turn'
          : 'Opponent turn'
        : canTapDice
          ? 'Tap dice to roll'
          : pickToken
            ? 'Tap a glowing piece'
            : 'Wait…';

  const occupancy = new Map<string, { seat: number; piece: number }[]>();
  renderOrder.forEach((seat) => {
    (pieces[seat] || []).forEach((steps, piece) => {
      if (steps <= 0 || steps >= maxSteps) return;
      const pos = cellFor(seat, steps, playerCount, pathLength);
      const key = `${pos.x},${pos.y}`;
      if (!occupancy.has(key)) occupancy.set(key, []);
      occupancy.get(key)!.push({ seat, piece });
    });
  });

  const renderToken = (seat: number, piece: number, steps: number) => {
    const player = players[seat];
    const corner = getBoardSeatIndex(seat, playerCount);
    const place: TokenPlace = steps <= 0 ? 'yard' : steps >= maxSteps ? 'done' : 'track';
    const size = place === 'done' ? finishedTokenSize : tokenSize;
    let x: number;
    let y: number;
    let crowd = 1;
    if (place === 'yard') {
      const pos = HOME_POSITIONS[corner][piece];
      x = pos.x * CELL_SIZE + CELL_SIZE / 2 - size / 2;
      // A little lower, so the pin stands in the middle of its spot.
      y = pos.y * CELL_SIZE + CELL_SIZE / 2 - size / 2 + size * 0.2;
    } else if (place === 'done') {
      const end = cellFor(seat, maxSteps, playerCount, pathLength);
      const dirX = Math.sign(end.x - 7);
      const dirY = Math.sign(end.y - 7);
      const done = (pieces[seat] || []).map((s, i) => (s >= maxSteps ? i : -1)).filter((i) => i >= 0);
      const slot = Math.max(0, done.indexOf(piece));
      const spread = (slot - (done.length - 1) / 2) * FINISHED_TOKEN_GAP_CELLS;
      x = (7.5 + dirX * FINISHED_TOKEN_BAND_CELLS + (dirX === 0 ? spread : 0)) * CELL_SIZE - size / 2;
      y = (7.5 + dirY * FINISHED_TOKEN_BAND_CELLS + (dirY === 0 ? spread : 0)) * CELL_SIZE - size / 2;
    } else {
      const pos = cellFor(seat, steps, playerCount, pathLength);
      x = pos.x * CELL_SIZE + CELL_SIZE / 2 - size / 2;
      y = pos.y * CELL_SIZE + CELL_SIZE / 2 - size / 2;
      const group = occupancy.get(`${pos.x},${pos.y}`) || [];
      const at = group.findIndex((g) => g.seat === seat && g.piece === piece);
      const offset = getTokenOffset(at >= 0 ? at : group.length, group.length, CELL_SIZE);
      x += offset.x;
      y += offset.y;
      if (group.length > 1) crowd = 0.74;
    }
    const canMove = seat === current && myMovable.has(piece);
    const isMoving = Boolean(moving && moving.seat === seat && moving.piece === piece);
    return (
      <TokenView
        key={`token-${seat}-${piece}`}
        tokenId={`ludo-token-${seat}-${piece}`}
        x={Math.round(x)}
        y={Math.round(y)}
        size={size}
        seat={corner}
        place={place}
        avatar={player?.avatar}
        board={BOARD_SIZE}
        canMove={canMove}
        // Tokens lower on the board stand in front of the ones above.
        zIndex={(isMoving ? 4000 : canMove ? 2000 : 10) + Math.round(y)}
        stepMs={stepMs}
        scale={crowd}
        pulse={pulseAnim}
        reduceMotion={fx.reduceMotion}
        onSelect={() => {
          if (canMove) movePiece(piece);
        }}
      />
    );
  };

  const offlinePeers = playing
    ? players.map((seat, index) => ({ seat, index })).filter(({ seat, index }) => index !== mySeat && seat.kind === 'human' && seat.isOffline)
    : [];
  const diceHit = Math.round(CELL_SIZE * CENTER_DICE_CELLS);
  const dicePad = Math.round(CELL_SIZE * DICE_PAD_CELLS);
  const diceFace = Math.round(CELL_SIZE * DICE_FACE_CELLS);
  const diceOwner = dice.showing ? dice.seat : current;
  const diceTheme = SEAT_THEME[getBoardSeatIndex(diceOwner, playerCount)] || SEAT_THEME[0];
  const editingSeat = editing != null ? players[editing] : null;
  const winnerPlayer = winnerToShow != null ? players[winnerToShow] : null;
  const subtitle = nearby
    ? `Nearby match${link.status.code ? ` · Room ${link.status.code}` : ''}`
    : state.mode === 'computer'
      ? 'Vs computer'
      : state.mode === 'local'
        ? 'Pass & play'
        : 'Online match';

  // The name plate beside each corner of the board.
  const seatPlate = (corner: number, right: boolean) => {
    const index = getPlayerIndexForBoardSeat(corner, playerCount);
    const player = index == null ? null : players[index];
    if (index == null || !player) return <View key={`plate-${corner}`} style={styles.plateGap} />;
    const mine = canControlSeat(state, me, index);
    const active = playing && !paused && index === current;
    const home = (pieces[index] || []).filter((steps) => steps >= maxSteps).length;
    const status =
      player.kind === 'open'
        ? player.invited
          ? 'Invited'
          : 'Open seat'
        : player.rank
          ? `Finished ${PLACES[player.rank - 1] || ''}`.trim()
          : lobby
            ? 'Ready'
            : player.kind === 'human' && player.isOffline
              ? 'Away'
              : active
                ? dice.rolling
                  ? 'Rolling…'
                  : mine
                    ? state.phase === 'roll'
                      ? 'Your turn'
                      : 'Your move'
                    : 'Playing…'
                : player.kind === 'bot'
                  ? 'Computer'
                  : index === mySeat
                    ? 'You'
                    : player.kind === 'human'
                      ? nearby
                        ? 'Nearby'
                        : 'Online'
                      : 'Player';
    return (
      <SeatPanel
        key={`plate-${corner}`}
        seat={corner}
        name={player.name || PLAYER_NAMES[corner]}
        avatar={player.avatar || player.invited?.avatar}
        status={status}
        home={home}
        active={active}
        isBot={player.kind === 'bot'}
        away={player.kind === 'open' || (player.kind === 'human' && Boolean(player.isOffline))}
        rank={player.rank}
        right={right}
        reduceMotion={fx.reduceMotion}
        slim={slim}
        onPress={() => openEditor(index)}
      />
    );
  };

  const outerWidth = BOARD_SIZE + FRAME * 2;
  // The names stay readable beside a small board.
  const rowWidth = Math.max(outerWidth, Math.min(340, room.width - padding * 2));

  return (
    <GamePage style={styles.root}>
      {focused && <StatusBar barStyle="light-content" />}
      <View style={styles.bgBlobA} />
      <View style={styles.bgBlobB} />

      <GameHeader
        gameStarted
        playWithComputer={state.mode === 'computer'}
        gameId={gameId}
        subtitle={subtitle}
        onStartGame={() => {}}
        onResetGame={isHost && !isOnlineGame && !lobby && !nearby ? restartGame : undefined}
        onExitGame={leaveGame}
        canPause={isMember && playing && !paused}
        pauseDisabled={busyAction}
        onPauseGame={pauseGame}
        soundsEnabled={fx.soundsEnabled}
        onToggleSounds={fx.toggleSounds}
      />

      <IncomingInviteModal
        inviteRequest={
          showJoinPrompt
            ? {
                gameId,
                name: players[0]?.name,
                avatar: players[0]?.avatar || undefined,
                playerCount,
                slotIndex: Math.max(
                  0,
                  players.findIndex((p) => p.kind === 'open' && (!p.invited || String(p.invited.profileId) === String(me))),
                ),
              }
            : null
        }
        onAccept={async () => report(await actions.accept())}
        onDecline={async () => {
          await actions.decline();
          onShowMenu?.();
        }}
      />

      <PlayerEditorModal
        show={editing != null}
        editingPlayerIndex={editing}
        player={editingSeat as unknown as Player}
        editName={editName}
        editAvatarUrl={editAvatar}
        inviteCopied={inviteCopied}
        connectSearchQuery={search.query}
        loadingSearch={search.loading}
        searchResults={search.results}
        connectList={search.list}
        canReplaceWithComputer={isHost && Number(editing) > 0 && !ended}
        onNameChange={setEditName}
        onAvatarUrlChange={setEditAvatar}
        onConnectSearchChange={search.onChange}
        onAssignConnectToSlot={async (connect, slotIndex) => {
          if (!isHost) return;
          report(await actions.invite(connect._id, slotIndex));
        }}
        onReplaceWithComputer={() => editing != null && replaceWithComputer(editing)}
        onCopyInviteLink={copyInviteLink}
        onPlaySound={fx.playSound}
        onClose={closeEditor}
        onSave={saveEditor}
      />

      <WinnerModal
        winner={winnerPlayer && !ended ? (winnerPlayer as unknown as Player) : null}
        seat={winnerToShow != null ? getBoardSeatIndex(winnerToShow, playerCount) : undefined}
        gameEnded={ended}
        onContinueGame={() => setWinnerToShow(null)}
        onEndGame={() => {
          setWinnerToShow(null);
          onShowMenu?.();
        }}
      />

      <View style={[styles.stage, { gap, paddingVertical: edge }]} onLayout={room.on.page} testID="ludo-stage">
        <View style={[styles.part, { width: rowWidth, gap }]} onLayout={room.on.above}>
          {!isMember && !showJoinPrompt && (
            <View style={[styles.peerBanner, slim && styles.slimBanner]}>
              <Text style={styles.peerBannerText}>You're watching this game.</Text>
            </View>
          )}
          {offlinePeers.length > 0 && (
            <View style={[styles.peerBanner, slim && styles.slimBanner]} testID="ludo-peer-offline">
              <ActivityIndicator color={THEME.warn} size="small" />
              <Text style={styles.peerBannerText} numberOfLines={3}>
                {offlinePeers.map(({ seat }) => seat.name || 'A player').join(', ')}{' '}
                {offlinePeers.length === 1 ? 'is' : 'are'} away. Their turns are skipped{slim ? '' : " until they're back"}.
              </Text>
              {isHost &&
                offlinePeers.map(({ index }) => (
                  <TouchableOpacity
                    key={`peer-bot-${index}`}
                    testID={`peer-replace-bot-${index}`}
                    style={styles.peerBannerBtn}
                    onPress={() => replaceWithComputer(index)}
                  >
                    <Text style={styles.peerBannerBtnText}>Use computer</Text>
                  </TouchableOpacity>
                ))}
            </View>
          )}
          <View style={styles.plates}>
            {seatPlate(0, false)}
            {seatPlate(1, true)}
          </View>
        </View>

        <Animated.View
          style={[
            styles.frame,
            { width: outerWidth, height: outerWidth, padding: FRAME },
            {
              opacity: boardIn.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
              transform: [
                { scale: boardIn.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
                {
                  translateX: fx.boardShake.interpolate({
                    inputRange: [0, 0.14, 0.3, 0.46, 0.62, 0.8, 1],
                    outputRange: [0, -7, 6, -5, 3, -2, 0],
                  }),
                },
                { scale: fx.boardBounce.interpolate({ inputRange: [0, 0.3, 1], outputRange: [1, 1.025, 1] }) },
              ],
            },
          ]}
        >
          {/* The drawn board never mirrors, so the tokens on it must not either. */}
          <View style={{ width: BOARD_SIZE, height: BOARD_SIZE, direction: 'ltr' }}>
            <View style={styles.boardClip}>
              <GameBoard boardSize={BOARD_SIZE} cellSize={CELL_SIZE} players={players} selectedPlayerCount={playerCount} />
            </View>
            <View style={[styles.tokens, { width: BOARD_SIZE, height: BOARD_SIZE }]} pointerEvents="box-none">
              {renderOrder.map((seat) => (pieces[seat] || []).map((steps, piece) => renderToken(seat, piece, steps)))}
            </View>

            {lobby && (
              <View style={styles.overlay}>
                <View style={styles.card}>
                  {nearby && isHost && (link.status.code || hostTap.mode) ? (
                    <View style={styles.roomRow}>
                      {link.status.code ? (
                        <View style={styles.roomBadge} testID="ludo-room-code">
                          <Text style={styles.roomLabel}>Room</Text>
                          <Text style={styles.roomCode}>{link.status.code}</Text>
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
                          <Text style={[styles.tapChipText, { color: THEME.onAccent }]}>
                            {hostTap.mode === 'off' ? 'Turn on NFC' : 'Invite by tap'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                  <Text style={styles.cardTitle}>
                    {isHost ? 'Waiting for players…' : 'Waiting for others…'} {joinedCount}/{playerCount}
                  </Text>
                  <Text style={styles.cardBody}>
                    {nearby
                      ? isHost
                        ? hostTap.mode === 'ready'
                          ? 'Friends on the same Wi-Fi open Ludo, tap Nearby and pick your game, or hold their phone against yours.'
                          : 'Friends on the same Wi-Fi open Ludo, tap Nearby and pick your game.'
                        : 'The host starts the match when everyone is in.'
                      : isHost
                        ? 'The match starts as soon as everyone you invited accepts.'
                        : 'The match starts when all players have joined.'}
                  </Text>
                  <View style={styles.seatList}>
                    {players.map((seat, i) => {
                      const joined = seat.kind !== 'open';
                      const canInvite = isHost && !nearby && seat.kind === 'open';
                      const label = seat.kind === 'bot' ? 'Computer' : joined ? 'Joined' : seat.invited ? 'Invited' : 'Open';
                      const Chip: any = canInvite ? TouchableOpacity : View;
                      return (
                        <Chip
                          key={`seat-${i}`}
                          style={[styles.seatRow, joined && styles.seatRowJoined]}
                          {...(canInvite ? { onPress: () => openEditor(i), testID: `lobby-seat-invite-${i}` } : {})}
                        >
                          <View style={[styles.seatDot, { backgroundColor: SEAT_THEME[getBoardSeatIndex(i, playerCount)].base }]} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.seatName} numberOfLines={1}>
                              {seat.name || `Seat ${i + 1}`}
                            </Text>
                            <Text style={[styles.seatState, joined && { color: THEME.success }]} numberOfLines={1}>
                              {label}
                              {canInvite ? (seat.invited ? ' · Change' : ' · Invite') : ''}
                            </Text>
                          </View>
                        </Chip>
                      );
                    })}
                  </View>
                  {isHost && (
                    <TouchableOpacity
                      testID="waiting-replace-bot"
                      style={[styles.primaryBtn, busyAction && { opacity: 0.6 }]}
                      disabled={busyAction}
                      onPress={async () => {
                        setBusyAction(true);
                        report(await actions.start());
                        setBusyAction(false);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>
                        {busyAction ? 'Starting game…' : joinedCount < playerCount ? 'Start with computer players' : 'Start game'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {(connectionHealth !== 'ok' || joinInfo.status === 'error') && (
              <View style={styles.overlay} testID="ludo-reconnecting">
                <View style={styles.card}>
                  <ActivityIndicator color={THEME.accent} size="large" />
                  <Text style={[styles.cardTitle, { marginTop: 12 }]}>Reconnecting…</Text>
                  <Text style={styles.cardBody}>
                    {nearby
                      ? "Lost the link to the host's phone. Stay on the same Wi-Fi; the match carries on when it's back."
                      : connectionHealth === 'slow'
                        ? 'Your connection is slow. Your moves are paused until it recovers.'
                        : 'Connection lost. Your game is saved on the server and resumes automatically.'}
                  </Text>
                </View>
              </View>
            )}

            <View style={[styles.diceHit, !canTapDice && styles.diceHitLow]} pointerEvents={canTapDice ? 'auto' : 'none'}>
              <TouchableOpacity
                testID="ludo-dice"
                onPress={roll}
                disabled={!canTapDice}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel={canTapDice ? 'Roll the dice' : 'Dice'}
              >
                <View style={{ width: diceHit, height: diceHit, alignItems: 'center', justifyContent: 'center' }}>
                  {canTapDice ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.dicePulse,
                        {
                          width: dicePad,
                          height: dicePad,
                          borderRadius: dicePad / 2,
                          borderColor: diceTheme.light,
                          opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] }),
                          transform: [{ scale: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] }) }],
                        },
                      ]}
                    />
                  ) : null}
                  <View
                    style={[
                      styles.dicePad,
                      { width: dicePad, height: dicePad, borderRadius: dicePad / 2, borderColor: diceTheme.base },
                    ]}
                  >
                    <Dice3D
                      value={dice.value || 1}
                      size={diceFace}
                      strokeColor={diceTheme.dark}
                      rolling={dice.rolling}
                      durationMs={DICE_TUMBLE_MS}
                      ready={canTapDice}
                      dim={!dice.showing && !canTapDice}
                      reduceMotion={fx.reduceMotion}
                    />
                  </View>
                </View>
              </TouchableOpacity>
            </View>
            <FunFxLayer bursts={fx.fxBursts} onDone={fx.removeFxBurst} reduceMotion={fx.reduceMotion} />
            <PausedOverlay
              pause={paused ? { profileId: state.pausedBy?.profileId, name: state.pausedBy?.name, at: state.pausedAt || undefined } : null}
              isMine={Boolean(paused && String(state.pausedBy?.profileId) === String(me))}
              canResume={isMember}
              onlineMode={isOnlineGame}
              nearby={nearby}
              onResume={resumeGame}
              onSaveAndExit={saveAndExit}
            />
          </View>
        </Animated.View>

        <View style={[styles.part, { width: rowWidth, gap }]} onLayout={room.on.below}>
          <View style={styles.plates}>
            {seatPlate(2, false)}
            {seatPlate(3, true)}
          </View>
          <PlayerDock
            slim={slim}
            currentPlayer={currentSeat as unknown as Player}
            seat={getBoardSeatIndex(current, playerCount)}
            turnHint={turnHint}
            urgent={canTapDice || (pickToken && myMovable.size > 0)}
            renderPlayerOrder={renderOrder}
            players={asPlayers(players)}
            currentPlayerIndex={current}
            soundsEnabled={fx.soundsEnabled}
            onToggleSounds={fx.toggleSounds}
            onOpenPlayerEditor={openEditor}
          />
          <View style={styles.toolbar}>
            <TouchableOpacity
              style={styles.tool}
              onPress={async () => {
                fx.playSound('buttonClick');
                report(await actions.reload());
              }}
              testID="ludo-reload"
            >
              <LudoIcon name="refresh" size={14} color={THEME.muted} />
              <Text style={styles.toolText}>Reload</Text>
            </TouchableOpacity>
            {isHost && isOnlineGame && !nearby && (
              <TouchableOpacity
                style={styles.tool}
                testID="ludo-reinvite"
                onPress={async () => {
                  fx.playSound('buttonClick');
                  const result = report(await actions.reinvite());
                  if (result?.ok) {
                    setNotice(result.sent ? `Re-invited ${result.sent} player${result.sent === 1 ? '' : 's'}.` : 'Everyone is already here.');
                  }
                }}
              >
                <LudoIcon name="share" size={14} color={THEME.muted} />
                <Text style={styles.toolText}>Re-invite</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.tool} onPress={() => onShowMenu?.()} testID="ludo-menu">
              <LudoIcon name="game-list" size={14} color={THEME.muted} />
              <Text style={styles.toolText}>Your games</Text>
            </TouchableOpacity>
            {connectionHealth !== 'ok' || nearby ? (
            <View style={styles.conn}>
              <View
                style={[
                  styles.connDot,
                  { backgroundColor: connectionHealth === 'ok' ? THEME.success : connectionHealth === 'slow' ? THEME.warn : THEME.danger },
                ]}
              />
              <Text style={styles.connText}>
                {connectionHealth === 'ok' ? 'On Wi-Fi' : connectionHealth === 'slow' ? 'Slow…' : 'Reconnecting…'}
              </Text>
            </View>
            ) : null}
          </View>
        </View>

        {/* Over the page, so a passing message never moves the board. */}
        {notice ? (
          <Text style={[styles.notice, styles.overNotice]} onPress={() => setNotice('')} testID="ludo-notice">
            {notice}
          </Text>
        ) : null}
      </View>
    </GamePage>
  );
};

// ================================================================= screen

const LudoGameSVG: React.FC<LudoGameSVGProps> = (props) => {
  const myProfile = useSelector((state: RootState) => state.profile);
  const me = myProfile?._id ? String(myProfile._id) : '';
  const fx = useSoundFx();
  const invites = useInvites(me);
  const [notice, setNoticeState] = useState('');
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setNotice = useCallback((text: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNoticeState(text || '');
    if (text) noticeTimerRef.current = setTimeout(() => setNoticeState(''), NOTICE_MS);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  if (!me) {
    return (
      <GamePage style={styles.root}>
        <GameHeader gameStarted={false} playWithComputer={false} gameId={null} onStartGame={() => {}} onExitGame={() => props.onExit?.()} />
        <View style={styles.centered} testID="ludo-no-profile">
          <Text style={styles.cardTitle}>Your profile hasn’t loaded yet</Text>
          <Text style={styles.cardBody}>Check your internet, then close Connect and open it again.</Text>
        </View>
      </GamePage>
    );
  }
  const shared = { ...props, me, myProfile, fx, invites, notice, setNotice };
  const liveInvite = invites.latest && invites.latest.gameId !== props.gameId ? invites.latest : null;
  return (
    <>
      {props.gameId ? <LudoBoard key={props.gameId} {...shared} gameId={props.gameId} /> : <LudoMenu {...shared} />}
      <IncomingInviteModal
        inviteRequest={liveInvite}
        onAccept={() => {
          if (!liveInvite) return;
          invites.forget(liveInvite.gameId);
          props.onOpenGame?.(liveInvite.gameId, { acceptInvite: { slotIndex: liveInvite.slotIndex } });
        }}
        onDecline={() => liveInvite && invites.decline(liveInvite)}
      />
    </>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg, paddingTop: 0 },
  bgBlobA: {
    position: 'absolute',
    width: 320,
    height: 320,
    left: -110,
    top: -90,
    backgroundColor: THEME.accent,
    opacity: 0.08,
    borderRadius: 160,
  },
  bgBlobB: {
    position: 'absolute',
    width: 300,
    height: 300,
    right: -110,
    bottom: 40,
    backgroundColor: '#2F7DE1',
    opacity: 0.1,
    borderRadius: 150,
  },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  goneBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  // Fixed: nothing around the board scrolls.
  stage: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  part: { maxWidth: '100%' },
  // Each name stays by its own corner of the board, which never mirrors.
  plates: { flexDirection: 'row', justifyContent: 'space-between', direction: 'ltr' },
  // Same width as a name plate (SeatPanel), so a lone plate keeps its side.
  plateGap: { width: '48.6%' },
  // The dark tray the board sits in.
  frame: {
    borderRadius: 22,
    backgroundColor: THEME.boardFrame,
    borderWidth: 1,
    borderColor: THEME.boardFrameEdge,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 14 },
    elevation: 12,
  },
  boardClip: { ...StyleSheet.absoluteFill, borderRadius: 15, overflow: 'hidden', backgroundColor: THEME.boardBase },
  tokens: { position: 'absolute', left: 0, top: 0, zIndex: 20 },
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 60,
    borderRadius: 15,
    backgroundColor: 'rgba(6, 11, 18, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    maxHeight: '100%',
    backgroundColor: THEME.bgElevated,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 22,
    padding: 14,
    alignItems: 'center',
  },
  cardTitle: { color: THEME.text, fontWeight: '800', fontSize: 16, marginBottom: 4, textAlign: 'center' },
  cardBody: { color: THEME.muted, fontSize: 12.5, lineHeight: 17, textAlign: 'center', marginBottom: 10 },
  roomBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 4,
    borderRadius: 14,
    marginBottom: 8,
    backgroundColor: 'rgba(18, 200, 234, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.45)',
  },
  roomRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 8, maxWidth: '100%' },
  tapChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 14,
    marginBottom: 8,
    backgroundColor: 'rgba(18, 200, 234, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.45)',
  },
  tapChipButton: { backgroundColor: THEME.accent, borderColor: THEME.accent },
  tapChipText: { color: THEME.text, fontSize: 12.5, fontWeight: '800' },
  roomLabel: { color: THEME.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
  roomCode: { color: THEME.text, fontSize: 26, fontWeight: '900', letterSpacing: 1 },
  primaryBtn: {
    backgroundColor: THEME.accent,
    borderRadius: 16,
    minHeight: 46,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  primaryBtnText: { color: THEME.onAccent, fontWeight: '800', fontSize: 15 },
  ghostBtn: {
    borderRadius: 14,
    minHeight: 42,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  ghostBtnText: { color: THEME.text, fontWeight: '700' },
  diceHit: { ...StyleSheet.absoluteFill, zIndex: 50, alignItems: 'center', justifyContent: 'center' },
  diceHitLow: { zIndex: 5 },
  dicePad: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 3,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  dicePulse: { position: 'absolute', borderWidth: 3 },
  conn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto', paddingHorizontal: 4 },
  connDot: { width: 7, height: 7, borderRadius: 3.5 },
  connText: { color: THEME.muted, fontSize: 12 },
  seatList: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6, marginBottom: 10 },
  seatRow: {
    width: '48.6%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: THEME.radiusSm,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  seatRowJoined: { borderColor: 'rgba(52, 211, 153, 0.4)' },
  seatDot: { width: 12, height: 12, borderRadius: 6 },
  seatName: { color: THEME.text, fontSize: 12.5, fontWeight: '700' },
  seatState: { color: THEME.warn, fontSize: 11, fontWeight: '700', marginTop: 1 },
  peerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: '100%',
    backgroundColor: 'rgba(245, 184, 31, 0.12)',
    borderColor: 'rgba(245, 184, 31, 0.45)',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  slimBanner: { paddingVertical: 5 },
  peerBannerText: { flex: 1, color: THEME.text, fontSize: 12.5, lineHeight: 17 },
  peerBannerBtn: { backgroundColor: THEME.warn, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  peerBannerBtnText: { color: '#1b1300', fontWeight: '800', fontSize: 12 },
  notice: {
    alignSelf: 'center',
    maxWidth: '100%',
    color: THEME.text,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    backgroundColor: 'rgba(18, 200, 234, 0.14)',
    borderColor: 'rgba(18, 200, 234, 0.45)',
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginHorizontal: 16,
    marginTop: 8,
  },
  overNotice: { position: 'absolute', top: 0, zIndex: 200, elevation: 24, backgroundColor: '#13303F' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  tool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  toolText: { color: THEME.text, fontWeight: '700', fontSize: 12 },
  closeLink: { alignSelf: 'center', marginTop: 18, padding: 8 },
  closeLinkText: { color: THEME.muted, fontWeight: '700' },
});

export default LudoGameSVG;
