// The first screen of a game: a new game, invitations, and the games to go on with.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useParlorGame } from '../../contexts/ParlorGameContext';
import { useSocket } from '../../contexts/SocketContext';
import { ChessSheet, Pair, type SheetContent } from '../chess/ChessSheet';
import { Header } from '../chess/Header';
import { ChessIcon } from '../chess/icons';
import { C, LEVEL_NAMES } from '../chess/theme';
import { Avatar, Btn, Rise } from '../chess/ui';
import { keepAskingGameServer } from '../keepAskingGameServer';
import { NearbySheet, type NearbyGame } from '../ludo/NearbySheet';
import { useLanStatusOf, type LanIdentity } from '../ludo/lan';
import { useLudoRequest } from '../ludo/useServerGame';
import { Hero } from './art';
import { CONFIG } from './config';
import { howToPlay } from './howToPlay';
import { parlorLan } from './lan';
import { deviceTable, linkKind } from './link';
import type { ParlorScreenProps } from './screenProps';
import { words } from './shared';
import type { ParlorAnswer, ParlorMode, ParlorState, ParlorSummary } from './types';
import { useNewGame } from './useNewGame';
import { JoinRoomRow, useJoinRoom } from '../gameRoom';

type MenuMode = ParlorMode | 'nearby';

const nearbyOf = (game: ParlorScreenProps['game']): NearbyGame => {
  const { key, title, seats } = CONFIG[game];
  const open = Array.from({ length: seats - 1 }, () => ({ kind: 'open' }));
  const rounds = game === 'police' ? words.ROUND_CHOICES : [game === 'callbreak' ? 5 : 1];
  return {
    session: () => parlorLan(game),
    id: key,
    click: 'click',
    question: game === 'pool' ? 'Which game' : 'How many rounds?',
    choices: rounds.map((count) => ({
      id: String(count),
      label: game === 'pool' ? '8 ball' : String(count),
      sub: game === 'pool' ? undefined : 'rounds',
      testID: `${key}-nearby-rounds-${count}`,
      setup: { seats: open, options: game === 'police' ? { rounds: count } : {} },
    })),
    first: String(rounds[0]),
    steps: [
      'You get a room on this phone.',
      `${seats > 2 ? 'Friends' : 'Your friend'} on the same Wi-Fi open ${title}, tap${seats > 2 ? '' : 's'} Nearby and pick${seats > 2 ? '' : 's'} your game.`,
      seats > 2 ? 'Seats nobody takes can be played by the computer.' : 'The game starts as soon as they join.',
    ],
    seatColor: () => C.accent,
  };
};

const otherNames = (game: ParlorSummary) =>
  game.players
    .filter((player) => player.seat !== Math.max(0, game.mySeat))
    .map((player) => (player.kind === 'open' ? 'open seat' : words.firstName(player.name)))
    .join(', ');
const gameTitle = (game: ParlorSummary) => {
  if (game.mode === 'computer') return `Computer · ${LEVEL_NAMES[game.players.find((p) => p.kind === 'bot')?.level || 'medium']}`;
  if (game.mode === 'local') return `Pass & play with ${game.players.filter((p) => p.kind === 'local').map((p) => p.name).join(', ')}`;
  return `With ${otherNames(game)}`;
};
const gameStatus = (game: ParlorSummary): [string, string] => {
  if (game.status === 'lobby') return ['Waiting for players', C.warn];
  if (game.paused) return ['Paused', C.warn];
  if (game.mode === 'local') return ['In progress', C.success];
  return game.turnSeat === game.mySeat ? ['Your turn', C.accent2] : ['In progress', C.success];
};

export const ParlorMenu: React.FC<ParlorScreenProps> = (props) => {
  const { game, me, myName, myAvatar, myCover, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onExit } = props;
  const config = CONFIG[game];
  const short = useWindowDimensions().height < 700;
  const socket = useSocket();
  const askServer = useLudoRequest(socket.emit) as unknown as (event: string, payload?: any) => Promise<ParlorAnswer>;
  const device = deviceTable(game);
  const askDevice = useLudoRequest(device.emit) as unknown as (event: string, payload?: any) => Promise<ParlorAnswer>;
  const { pendingParlorInvite, consumeParlorInvite } = useParlorGame();
  const [mode, setMode] = useState<ParlorMode | null>(null);
  const [showNearby, setShowNearby] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [online, setOnline] = useState<ParlorSummary[] | null>(null);
  const [saved, setSaved] = useState<ParlorSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<ParlorSummary | null>(null);
  const [endingNearby, setEndingNearby] = useState(false);
  const creatingRef = useRef(false);

  const refreshDevice = useCallback(async () => {
    const result = await askDevice(`${game}:games:get`, {});
    if (result?.ok) setSaved(result.games || []);
  }, [askDevice, game]);
  const refresh = useCallback(async () => {
    const result = await askServer(`${game}:games:get`, {});
    if (result?.ok) setOnline(Array.isArray(result.games) ? result.games : []);
    return result;
  }, [askServer, game]);
  useEffect(() => {
    if (focused) refreshDevice();
  }, [focused, refreshDevice]);
  useEffect(() => (me && socket.isConnected && focused ? keepAskingGameServer(refresh) : undefined), [me, socket.isConnected, focused, refresh]);
  const { on, off } = socket;
  useEffect(() => {
    const onGames = (payload: any) => setOnline(Array.isArray(payload?.games) ? payload.games : []);
    const onReplaced = () => void refresh();
    on(`${game}:games`, onGames);
    on(`${game}:seat:replaced`, onReplaced);
    return () => {
      off(`${game}:games`, onGames);
      off(`${game}:seat:replaced`, onReplaced);
    };
  }, [on, off, game, refresh]);

  const start = useCallback(
    async (kind: ParlorMode, setup: Record<string, any>) => {
      if (creatingRef.current) return;
      creatingRef.current = true;
      setCreating(true);
      const ask = kind === 'online' ? askServer : askDevice;
      const result = await ask(`${game}:create`, { ...setup, host: { name: myName, avatar: myAvatar, cover: myCover } });
      creatingRef.current = false;
      setCreating(false);
      setMode(null);
      if (!result?.ok || !result.gameId) {
        setNotice(result?.message || "Couldn't start the game. Try again.");
        return;
      }
      onOpenGame(result.gameId);
    },
    [askServer, askDevice, game, myName, myAvatar, myCover, setNotice, onOpenGame],
  );

  // "Invite this person to ..." from elsewhere in the app (the assistant).
  useEffect(() => {
    if (pendingParlorInvite?.game !== game || !me || !socket.isConnected || !focused) return;
    const target = pendingParlorInvite;
    consumeParlorInvite();
    const seats = [{ kind: 'invite', profileId: target.id, name: target.name }];
    start('online', { seats, options: {} });
  }, [pendingParlorInvite, game, me, socket.isConnected, focused, consumeParlorInvite, start]);

  const lan = parlorLan(game);
  const lanStatus = useLanStatusOf(lan);
  const identity = useMemo<LanIdentity>(() => ({ profileId: me, name: myName, avatar: myAvatar, cover: myCover }), [me, myName, myAvatar, myCover]);
  const nearbyState: ParlorState | null = lanStatus.lastState;
  const nearby = lanStatus.role !== 'none' && lanStatus.gameId && nearbyState?.status !== 'ended' ? lanStatus : null;
  const nearbyGame = useMemo(() => nearbyOf(game), [game]);

  const pickMode = (id: MenuMode) => {
    sound.play('click');
    setNotice('');
    if (!me && (id === 'online' || id === 'nearby')) setNotice('Sign in to play with other people.');
    else if (id === 'nearby') setShowNearby(true);
    else setMode(id);
  };

  const games = [...saved, ...(online || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const remove = async () => {
    const one = removing;
    setRemoving(null);
    if (!one) return;
    const ask = linkKind(game, one.gameId) === 'device' ? askDevice : askServer;
    const result = await ask(`${game}:leave`, { gameId: one.gameId });
    if (!result?.ok && result?.error !== 'not_found') setNotice(result?.message || "Couldn't remove the game.");
    refreshDevice();
    if (me && socket.isConnected) refresh();
  };

  const newGame = useNewGame({
    game,
    mode,
    me,
    busy: creating || (mode === 'online' && !socket.isConnected),
    onStart: (setup) => start(mode as ParlorMode, setup),
    onClose: () => setMode(null),
  });
  const ask = (id: string, title: string, text: string, yes: string, onYes: () => void, onClose: () => void): SheetContent => ({
    id,
    title,
    text,
    onClose,
    actions: (
      <Pair>
        <Btn label="Keep it" onPress={onClose} />
        <Btn tone="danger" label={yes} onPress={onYes} testID={`${game}-${id}-yes`} />
      </Pair>
    ),
  });
  const joinRoom = useJoinRoom({ game, onOpenGame });
  const shared = removing?.mode === 'online' && removing.status === 'playing';
  const content: SheetContent | null = removing
    ? ask(
        'remove',
        shared ? 'Leave this game?' : 'Delete this game?',
        shared ? (config.seats === 2 ? 'The other player wins.' : 'The computer takes your place.') : "It can't be brought back.",
        shared ? 'Leave' : 'Delete',
        remove,
        () => setRemoving(null),
      )
    : endingNearby
      ? ask(
          'end-nearby',
          'End this nearby game?',
          nearby?.role === 'host' ? 'It runs on this phone, so it ends for everyone.' : 'You leave the game on the other phone.',
          'End game',
          () => {
            setEndingNearby(false);
            // Told as a goodbye first, so the other phones show how it ended.
            lan.emit(`${game}:leave`, { gameId: lanStatus.gameId }, () => lan.leave());
          },
          () => setEndingNearby(false),
        )
      : showHelp
        ? howToPlay(game, () => setShowHelp(false))
        : joinRoom.content || newGame;

  const inviteRow = (invite: (typeof invites.invites)[number]) => (
    <View key={invite.gameId} style={styles.invite} testID={`${game}-invite-${invite.gameId}`}>
      <Avatar player={{ name: invite.name, avatar: invite.avatar }} size={40} />
      <Text style={styles.inviteText} numberOfLines={2}>
        <Text style={{ fontWeight: '800' }}>{invite.name || 'A connect'}</Text> invited you to play
      </Text>
      <Btn small tone="quiet" label="Decline" onPress={() => invites.decline(invite)} testID={`${game}-invite-decline`} />
      <Btn
        small
        tone="main"
        label="Play"
        testID={`${game}-invite-accept`}
        onPress={() => {
          invites.forget(invite.gameId);
          onOpenGame(invite.gameId, { acceptInvite: true });
        }}
      />
    </View>
  );

  const modes: { id: MenuMode; title: string; text: string; icon: 'add-person' | 'nearby' | 'computer' | 'people' }[] = [
    { id: 'online', title: 'Play online', text: config.onlineText, icon: 'add-person' },
    { id: 'nearby', title: 'Nearby', text: config.nearbyText, icon: 'nearby' },
    { id: 'computer', title: 'Vs computer', text: 'Easy, medium or hard', icon: 'computer' },
    { id: 'local', title: 'Pass & play', text: config.localText, icon: 'people' },
  ];

  return (
    <>
      <Header
        title={config.title}
        onBack={onExit}
        backLabel={`Close ${config.title}`}
        game={game}
        buttons={[
          { icon: 'help', label: 'How to play', onPress: () => setShowHelp(true), testID: `${game}-help` },
          { icon: sound.enabled ? 'soundOn' : 'soundOff', label: 'Sound', on: sound.enabled, onPress: sound.toggle, testID: `${game}-sound` },
        ]}
      />
      {/* The page stands still. Only a list too long for the screen moves, in its own box. */}
      <View style={styles.page}>
        {!short && (
          <View style={styles.hero}>
            <Hero game={game} size={92} />
            <Text style={styles.tagline}>{words.GAME_TAGLINES[game]}</Text>
          </View>
        )}
        {Boolean(notice) && (
          <Text style={styles.notice} accessibilityRole="alert" testID={`${game}-notice`}>
            {notice}
          </Text>
        )}

        {invites.invites.slice(0, 1).map(inviteRow)}

        <View style={styles.modes}>
          {modes.map(({ id, title, text, icon }, index) => (
            <Rise key={id} delay={80 + index * 60} still={reduceMotion} style={styles.modeBox}>
              <Pressable
                onPress={() => pickMode(id)}
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${text}`}
                testID={`${game}-mode-${id}`}
                style={({ pressed }) => [styles.mode, short && styles.modeShort, id === 'computer' && styles.modeMain, pressed && styles.pressed]}
              >
                <ChessIcon name={icon} size={short ? 26 : 32} color={C.accent} />
                <Text style={styles.modeTitle}>{title}</Text>
                <Text style={styles.modeText} numberOfLines={1}>
                  {text}
                </Text>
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
          testID={`${game}-menu-list`}
        >
          {invites.invites.slice(1).map(inviteRow)}
          {Boolean(me) && <JoinRoomRow game={game} onPress={joinRoom.open} />}
          {nearby && (
            <View style={styles.game} testID={`${game}-nearby-game`}>
              <Pressable style={styles.open} onPress={() => onOpenGame(String(nearby.gameId))} accessibilityRole="button" testID={`${game}-nearby-resume`}>
                <ChessIcon name="nearby" size={28} color={C.accent} />
                <View style={styles.gameWords}>
                  <Text style={styles.gameName}>Nearby game</Text>
                  <Text style={[styles.gameStatus, { color: C.accent2 }]}>{nearbyState?.status === 'playing' ? 'Being played' : 'Waiting for players'}</Text>
                  {Boolean(nearby.code) && <Text style={styles.gameMeta}>Room {nearby.code}</Text>}
                </View>
              </Pressable>
              <Pressable style={styles.remove} onPress={() => setEndingNearby(true)} accessibilityRole="button" accessibilityLabel="End the nearby game" testID={`${game}-nearby-end`}>
                <ChessIcon name="close" size={17} color={C.muted} />
              </Pressable>
            </View>
          )}

          <Text style={styles.heading} accessibilityRole="header">
            Your games
          </Text>
          {games.length === 0 && <Text style={styles.none}>Games you start are saved here.</Text>}
          {Boolean(me) && online === null && <Text style={styles.none}>{socket.isConnected ? 'Loading your online games…' : 'Online games show up when you’re connected.'}</Text>}
          <View testID={`${game}-your-games`} style={{ gap: 10 }}>
            {games.map((one) => {
              const [text, color] = gameStatus(one);
              return (
                <View key={one.gameId} style={styles.game}>
                  <Pressable
                    style={({ pressed }) => [styles.open, pressed && { opacity: 0.8 }]}
                    onPress={() => onOpenGame(one.gameId)}
                    accessibilityRole="button"
                    accessibilityLabel={`${gameTitle(one)}. ${text}`}
                    testID={`${game}-game-${one.gameId}`}
                  >
                    <ChessIcon name={one.mode === 'computer' ? 'computer' : 'people'} size={28} color={C.accent} />
                    <View style={styles.gameWords}>
                      <Text style={styles.gameName} numberOfLines={1}>
                        {gameTitle(one)}
                      </Text>
                      <Text style={[styles.gameStatus, { color }]}>{text}</Text>
                    </View>
                  </Pressable>
                  <Pressable
                    style={styles.remove}
                    onPress={() => setRemoving(one)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${gameTitle(one)}`}
                    testID={`${game}-remove-${one.gameId}`}
                  >
                    <ChessIcon name="close" size={17} color={C.muted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <ChessSheet content={showNearby ? null : content} game={game} />
      <NearbySheet
        game={nearbyGame}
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
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 14, gap: 12 },
  hero: { alignItems: 'center', gap: 6 },
  tagline: { color: C.muted, fontSize: 13.5, textAlign: 'center' },
  list: { flex: 1 },
  listIn: { gap: 12, paddingBottom: 20 },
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
  mode: { minHeight: 100, padding: 14, borderRadius: 20, justifyContent: 'flex-end', gap: 3, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised },
  modeShort: { minHeight: 82, padding: 10 },
  modeMain: { borderColor: 'rgba(18, 200, 234, 0.45)', backgroundColor: 'rgba(18, 200, 234, 0.13)' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  modeTitle: { color: C.text, fontSize: 16, fontWeight: '800' },
  modeText: { color: C.muted, fontSize: 12.5 },
  heading: { color: C.text, fontSize: 17, fontWeight: '800', marginTop: 4 },
  none: { color: C.muted, fontSize: 14, lineHeight: 20 },
  game: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 12 },
  gameWords: { flex: 1, minWidth: 0 },
  gameName: { color: C.text, fontSize: 15.5, fontWeight: '800' },
  gameStatus: { fontSize: 13, fontWeight: '700', marginTop: 3 },
  gameMeta: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  remove: { width: 48, height: 60, alignItems: 'center', justifyContent: 'center' },
});
