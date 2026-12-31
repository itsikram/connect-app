import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useCarromGame } from '../../contexts/CarromGameContext';
import { useSocket } from '../../contexts/SocketContext';
import { ChessSheet, Pair, type SheetContent } from '../chess/ChessSheet';
import { Header } from '../chess/Header';
import { ChessIcon } from '../chess/icons';
import { C, LEVEL_NAMES } from '../chess/theme';
import { Avatar, Btn, Rise } from '../chess/ui';
import type { ChessInvites } from '../chess/useChessInvites';
import { NearbySheet, type NearbyGame } from '../ludo/NearbySheet';
import { useLanStatusOf, type LanIdentity } from '../ludo/lan';
import { allGames, isDeviceSetup, useDeviceGames } from '../deviceGame';
import { useLudoRequest } from '../ludo/useServerGame';
import { MiniBoard } from './BoardArt';
import { howToPlay } from './howToPlay';
import { usePullBack } from './usePullBack';
import { CARROM_DEVICE } from './device';
import { carromLan } from './lan';
import { MenuHero } from './MenuHero';
import { VARIANTS } from './pickers';
import { PieceArt } from './PieceArt';
import { useNewGame } from './useNewGame';
import { VARIANT_NAMES, dayText } from './words';
import type { CarromAnswer, CarromMode, CarromState, CarromSummary, PieceKind } from './types';
import { keepAskingGameServer } from '../keepAskingGameServer';
import { JoinRoomRow, useJoinRoom } from '../gameRoom';

export interface CarromScreenProps {
  me: string;
  myProfile: any;
  sound: { enabled: boolean; toggle: () => void; play: (name: string, options?: { volume?: number }) => void };
  invites: ChessInvites;
  notice: string;
  setNotice: (text: string) => void;
  reduceMotion: boolean;
  /** This screen is in front; the menu stays open behind a game. */
  focused: boolean;
  onOpenGame: (gameId: string, options?: { acceptInvite?: boolean; replace?: boolean }) => void;
  onShowMenu: () => void;
  onExit: () => void;
  onShareWin: (caption: string) => void;
}

const OFFLINE_NOTE = 'No internet: online games are back when it returns. The computer, Pass & play and Nearby work without it.';

type MenuMode = CarromMode | 'nearby';
const MODES: { id: MenuMode; title: string; text: string; art: PieceKind[] }[] = [
  { id: 'online', title: 'Play online', text: 'Invite or share an ID', art: ['b', 's'] },
  { id: 'nearby', title: 'Nearby', text: 'Two phones, no internet', art: ['s', 'w'] },
  { id: 'computer', title: 'Vs computer', text: 'Easy, medium or hard', art: ['w', 'q'] },
  { id: 'local', title: 'Pass & play', text: 'Two on this phone', art: ['b', 'w'] },
];

const CARROM_NEARBY: NearbyGame = {
  session: carromLan,
  id: 'carrom',
  click: 'click',
  question: 'Which game',
  choices: VARIANTS.map((id) => ({
    id,
    label: VARIANT_NAMES[id],
    testID: `carrom-nearby-variant-${id}`,
    setup: { opponent: { kind: 'open' }, variant: id, color: 'random' },
  })),
  first: 'classic',
  steps: [
    'You get a room on this phone.',
    'Your friend on the same Wi-Fi opens Carrom, taps Nearby and picks your game.',
    'The game starts as soon as they join.',
  ],
  seatColor: (player) => (player.color === 'b' ? '#5C8BA6' : '#F6E7C4'),
};

const seatOf = (game: CarromSummary) => (game.mySeat >= 0 ? game.mySeat : 0);
const opponentOf = (game: CarromSummary) => (game.players || []).find((p) => p.seat !== seatOf(game));
const gameTitle = (game: CarromSummary) => {
  const other = opponentOf(game);
  if (game.mode === 'computer') return `Computer · ${LEVEL_NAMES[other?.level || 'medium']}`;
  if (game.mode === 'local') return `Pass & play with ${other?.name || 'Player 2'}`;
  return other?.name || 'Online game';
};
const gameStatus = (game: CarromSummary): [string, string] => {
  if (game.status === 'lobby') return ['Waiting for a player', C.warn];
  if (game.paused) return ['Paused', C.warn];
  if (game.mode === 'local') return ['In progress', C.success];
  return game.turnSeat === game.mySeat ? ['Your turn', C.accent2] : ['Their turn', C.success];
};
const gameScore = (game: CarromSummary) =>
  game.shots ? `${game.players?.[seatOf(game)]?.score ?? 0} to ${opponentOf(game)?.score ?? 0}` : 'Not started';

/** The first screen: a new game, invitations, and the games to go on with. */
export const CarromMenu: React.FC<CarromScreenProps> = ({ me, myProfile, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onExit }) => {
  const short = useWindowDimensions().height < 700;
  const { emit, on, off, isConnected } = useSocket();
  const request = useLudoRequest(emit) as unknown as (event: string, payload?: any) => Promise<CarromAnswer>;
  const { pendingCarromInvite, consumeCarromInvite } = useCarromGame();
  const [mode, setMode] = useState<CarromMode | null>(null);
  const [showNearby, setShowNearby] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [pull] = usePullBack();
  const [serverGames, setGames] = useState<CarromSummary[] | null>(null);
  // Against the computer and two on one phone: those games live on this phone.
  const here = useDeviceGames<CarromSummary>(CARROM_DEVICE, me, focused);
  const askHere = useLudoRequest(here.games.emit) as unknown as (event: string, payload?: any) => Promise<CarromAnswer>;
  const games = allGames(here.list, serverGames);
  const loadingGames = !games?.length && (!here.list || (isConnected && !serverGames));
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<CarromSummary | null>(null);
  const [endingNearby, setEndingNearby] = useState(false);
  const creatingRef = useRef(false);

  const refresh = useCallback(async () => {
    const result = await request('carrom:games:get', {});
    if (result?.ok) setGames(Array.isArray(result.games) ? (result.games as unknown as CarromSummary[]) : []);
    return result;
  }, [request]);
  useEffect(() => {
    return isConnected && focused ? keepAskingGameServer(refresh) : undefined;
  }, [isConnected, focused, refresh]);
  useEffect(() => {
    const onGames = (payload: any) => setGames(Array.isArray(payload?.games) ? payload.games : []);
    const onReplaced = () => void refresh();
    on('carrom:games', onGames);
    on('carrom:seat:replaced', onReplaced);
    return () => {
      off('carrom:games', onGames);
      off('carrom:seat:replaced', onReplaced);
    };
  }, [on, off, refresh]);

  const start = useCallback(
    async (setup: Record<string, any>) => {
      if (creatingRef.current) return;
      creatingRef.current = true;
      setCreating(true);
      const result = await (isDeviceSetup(setup) ? askHere : request)('carrom:create', {
        ...setup,
        host: { name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic },
      });
      creatingRef.current = false;
      setCreating(false);
      setMode(null);
      if (!result?.ok || !result.gameId) {
        setNotice(result?.message || "Couldn't start the game. Try again.");
        return;
      }
      onOpenGame(result.gameId);
    },
    [request, askHere, myProfile, setNotice, onOpenGame],
  );

  // "Invite this person to carrom" from elsewhere in the app (the assistant).
  useEffect(() => {
    if (!pendingCarromInvite?.id || !isConnected || !focused) return;
    const target = pendingCarromInvite;
    consumeCarromInvite();
    start({ opponent: { kind: 'invite', profileId: target.id }, variant: 'classic', color: 'random' });
  }, [pendingCarromInvite, isConnected, focused, consumeCarromInvite, start]);

  const lan = carromLan();
  const lanStatus = useLanStatusOf(lan);
  const identity = useMemo<LanIdentity>(
    () => ({ profileId: me, name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic }),
    [me, myProfile?.fullName, myProfile?.profilePic, myProfile?.coverPic],
  );
  const nearbyState: CarromState | null = lanStatus.lastState;
  const nearby = lanStatus.role !== 'none' && lanStatus.gameId && nearbyState?.status !== 'ended' ? lanStatus : null;

  const pickMode = (id: MenuMode) => {
    sound.play('click');
    setNotice('');
    if (id === 'nearby') setShowNearby(true);
    else setMode(id);
  };

  const remove = async () => {
    const game = removing;
    setRemoving(null);
    if (!game) return;
    const mine = here.games.isMine(game.gameId);
    const result = await (mine ? askHere : request)('carrom:leave', { gameId: game.gameId });
    if (!result?.ok && result?.error !== 'not_found') setNotice(result?.message || "Couldn't remove the game.");
    if (mine) here.refresh();
    else refresh();
  };

  const newGame = useNewGame({ mode, me, busy: creating, offline: !isConnected, onStart: start, onClose: () => setMode(null) });
  const joinRoom = useJoinRoom({ game: 'carrom', onOpenGame });
  const givesUp = removing?.mode === 'online' && removing.status === 'playing';
  const ask = (id: string, title: string, text: string, yes: string, onYes: () => void, onClose: () => void): SheetContent => ({
    id,
    title,
    text,
    onClose,
    actions: (
      <Pair>
        <Btn label="Keep it" onPress={onClose} />
        <Btn tone="danger" label={yes} onPress={onYes} testID={`carrom-${id}-yes`} />
      </Pair>
    ),
  });
  const content: SheetContent | null = removing
    ? ask(
        'remove',
        givesUp ? 'Give up this game?' : 'Delete this game?',
        givesUp ? `${opponentOf(removing)?.name || 'The other player'} wins, and the game leaves your list.` : "It can't be brought back.",
        givesUp ? 'Give up' : 'Delete',
        remove,
        () => setRemoving(null),
      )
    : endingNearby
      ? ask(
          'end-nearby',
          'End this nearby game?',
          nearby?.role === 'host' ? 'It runs on this phone, so it ends for both of you.' : 'The other player wins if you leave now.',
          'End game',
          () => {
            setEndingNearby(false);
            // Told as a goodbye first, so the other phone shows how it ended.
            lan.emit('carrom:leave', { gameId: lanStatus.gameId }, () => lan.leave());
          },
          () => setEndingNearby(false),
        )
      : showHelp
        ? howToPlay(() => setShowHelp(false), pull)
        : joinRoom.content || newGame;

  const inviteRow = (invite: (typeof invites.invites)[number]) => (
    <View key={invite.gameId} style={styles.invite} testID={`carrom-invite-${invite.gameId}`}>
      <Avatar player={{ name: invite.name, avatar: invite.avatar }} size={40} />
      <Text style={styles.inviteText} numberOfLines={2}>
        <Text style={{ fontWeight: '800' }}>{invite.name || 'A connect'}</Text> invited you to play
      </Text>
      <Btn small tone="quiet" label="Decline" onPress={() => invites.decline(invite)} testID="carrom-invite-decline" />
      <Btn
        small
        tone="main"
        label="Play"
        testID="carrom-invite-accept"
        onPress={() => {
          invites.forget(invite.gameId);
          onOpenGame(invite.gameId, { acceptInvite: true });
        }}
      />
    </View>
  );

  return (
    <>
      <Header
        title="Carrom"
        onBack={onExit}
        backLabel="Close carrom"
        game="carrom"
        buttons={[
          { icon: 'help', label: 'How to play', onPress: () => setShowHelp(true), testID: 'carrom-help' },
          { icon: sound.enabled ? 'soundOn' : 'soundOff', label: 'Sound', on: sound.enabled, onPress: sound.toggle, testID: 'carrom-sound' },
        ]}
      />
      {/* The page stands still. Only a list too long for the screen moves, in its own box. */}
      <View style={styles.page}>
        {!short && <MenuHero still={reduceMotion} />}
        {Boolean(notice) && (
          <Text style={styles.notice} accessibilityRole="alert" testID="carrom-notice">
            {notice}
          </Text>
        )}

        {invites.invites.slice(0, 1).map(inviteRow)}

        <View style={styles.modes}>
          {MODES.map(({ id, title, text, art }, index) => (
            <Rise key={id} delay={80 + index * 60} still={reduceMotion} style={styles.modeBox}>
              <Pressable
                onPress={() => pickMode(id)}
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${text}`}
                testID={`carrom-mode-${id}`}
                style={({ pressed }) => [styles.mode, short && styles.modeShort, id === 'online' && styles.modeMain, pressed && styles.pressed]}
              >
                <View style={styles.modeArt}>
                  {art.map((kind, at) => (
                    <View key={kind} style={at > 0 && styles.over}>
                      <PieceArt kind={kind} size={short ? 38 : 48} />
                    </View>
                  ))}
                </View>
                <Text style={[styles.modeTitle, short && { marginTop: 4 }]}>{title}</Text>
                <Text style={styles.modeText}>{text}</Text>
              </Pressable>
            </Rise>
          ))}
        </View>

        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listIn}
          bounces={false}
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          testID="carrom-menu-list"
        >
          {invites.invites.slice(1).map(inviteRow)}
          <JoinRoomRow game="carrom" onPress={joinRoom.open} />
          {nearby && (
            <View style={styles.game} testID="carrom-nearby-game">
              <Pressable style={styles.open} onPress={() => onOpenGame(String(nearby.gameId))} accessibilityRole="button" testID="carrom-nearby-resume">
                <View style={styles.wifi}>
                  <ChessIcon name="nearby" size={30} color={C.accent} />
                </View>
                <View style={styles.gameWords}>
                  <Text style={styles.gameName}>Nearby game</Text>
                  <Text style={[styles.gameStatus, { color: C.accent2 }]}>{nearbyState?.status === 'playing' ? 'Being played' : 'Waiting for a player'}</Text>
                  {Boolean(nearby.code) && <Text style={styles.gameMeta}>Room {nearby.code}</Text>}
                </View>
              </Pressable>
              <Pressable style={styles.remove} onPress={() => setEndingNearby(true)} accessibilityRole="button" accessibilityLabel="End the nearby game" testID="carrom-nearby-end">
                <ChessIcon name="close" size={17} color={C.muted} />
              </Pressable>
            </View>
          )}

          <Text style={styles.heading} accessibilityRole="header">
            Your games
          </Text>
          {loadingGames && <Text style={styles.none}>Loading your games…</Text>}
          {!loadingGames && !games?.length && <Text style={styles.none}>Games you start are saved here.</Text>}
          {!isConnected && <Text style={styles.none} testID="carrom-offline-note">{OFFLINE_NOTE}</Text>}
          <View testID="carrom-your-games" style={{ gap: 10 }}>
            {(games || []).map((game) => {
              const [text, color] = gameStatus(game);
              return (
                <View key={game.gameId} style={styles.game}>
                  <Pressable
                    style={({ pressed }) => [styles.open, pressed && { opacity: 0.8 }]}
                    onPress={() => onOpenGame(game.gameId)}
                    accessibilityRole="button"
                    accessibilityLabel={`${gameTitle(game)}. ${text}`}
                    testID={`carrom-game-${game.gameId}`}
                  >
                    <MiniBoard pieces={game.pieces || []} turned={seatOf(game) === 1} />
                    <View style={styles.gameWords}>
                      <Text style={styles.gameName} numberOfLines={1}>
                        {gameTitle(game)}
                      </Text>
                      <Text style={[styles.gameStatus, { color }]}>{text}</Text>
                      <Text style={styles.gameMeta} numberOfLines={1}>
                        {VARIANT_NAMES[game.variant]} · {gameScore(game)}
                        {game.updatedAt ? ` · ${dayText(game.updatedAt)}` : ''}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    style={styles.remove}
                    onPress={() => setRemoving(game)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${gameTitle(game)}`}
                    testID={`carrom-remove-${game.gameId}`}
                  >
                    <ChessIcon name="close" size={17} color={C.muted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <ChessSheet content={showNearby ? null : content} game="carrom" />
      <NearbySheet
        game={CARROM_NEARBY}
        visible={showNearby}
        me={identity}
        onClose={() => setShowNearby(false)}
        onOpenGame={(id, take) => {
          setShowNearby(false);
          onOpenGame(id, take ? { acceptInvite: true } : undefined);
        }}
        playSound={sound.play}
      />
    </>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 14, gap: 14 },
  list: { flex: 1 },
  listIn: { gap: 14, paddingBottom: 20 },
  notice: { padding: 12, borderRadius: 14, overflow: 'hidden', color: '#FFE7B0', fontSize: 14, backgroundColor: 'rgba(245, 184, 31, 0.13)' },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.4)',
    backgroundColor: 'rgba(18, 200, 234, 0.1)',
  },
  inviteText: { flex: 1, minWidth: 0, color: C.text, fontSize: 14 },
  modes: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  modeBox: { width: '48.6%' },
  mode: { minHeight: 136, padding: 14, borderRadius: 20, justifyContent: 'flex-end', borderWidth: 1, borderColor: C.line, backgroundColor: C.raised },
  modeShort: { minHeight: 112, padding: 12 },
  modeMain: { borderColor: 'rgba(18, 200, 234, 0.45)', backgroundColor: 'rgba(18, 200, 234, 0.13)' },
  modeArt: { flexDirection: 'row' },
  over: { marginLeft: -16 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  modeTitle: { color: C.text, fontSize: 16.5, fontWeight: '800', marginTop: 8 },
  modeText: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  heading: { color: C.text, fontSize: 17, fontWeight: '800', marginTop: 6 },
  none: { color: C.muted, fontSize: 14, lineHeight: 20 },
  game: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 10 },
  wifi: { width: 72, height: 72, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(18, 200, 234, 0.12)' },
  gameWords: { flex: 1, minWidth: 0 },
  gameName: { color: C.text, fontSize: 15.5, fontWeight: '800' },
  gameStatus: { fontSize: 13, fontWeight: '700', marginTop: 3 },
  gameMeta: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  remove: { width: 48, height: 60, alignItems: 'center', justifyContent: 'center' },
});
