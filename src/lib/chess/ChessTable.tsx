import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Share, StyleSheet, Switch, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SITE } from '../../config/legalLinks';
import { useHostTap } from '../ludo/lan';
import { LockedRoom, RoomPanel, useGameRoom } from '../gameRoom';
import { useBoardRoom } from '../ludo/useBoardRoom';
import { useConnectSearch } from '../ludo/useConnectSearch';
import { useConnectionHealth } from '../ludo/useConnectionHealth';
import { Board } from './Board';
import { capturedFrom, resultText } from './boardFeed';
import { ChessSheet, Pair, type SheetContent } from './ChessSheet';
import type { ChessScreenProps } from './ChessMenu';
import { Header } from './Header';
import { useChessLink } from './device';
import { CHESS_LAN, chessLan } from './lan';
import { MoveStrip } from './MoveStrip';
import { PeoplePicker } from './pickers';
import { PlayerBar } from './PlayerBar';
import { resultCard } from './resultCard';
import { Banner, LiveInvite, Message, Notice, Paused, Reconnecting, WaitingRoom, useKeepAwake } from './tableParts';
import { C, shortName } from './theme';
import { Avatar, Btn, Tool } from './ui';
import { useBoardEffects } from './useBoardEffects';
import { resolveChessInvite } from './useChessInvites';
import { useChessMatch } from './useChessMatch';
import { useComputerPlayer } from './useComputerPlayer';
import { useSeatEditor } from './useSeatEditor';
import type { ChessAnswer, ChessColor, ChessOffer, ChessPlayer, ChessStep } from './types';

const TURN_KEY = 'chess.turnBoard'; // "0" when the board should stay still in pass & play
const TURN_AFTER_MS = 650;
const RESULT_AFTER_MS = 1100;
const RESULT_AFTER_FALL_MS = 2100; // the beaten king goes down first
const FRAME = 14;
const PAGE_END = 8;
type Ask = 'resign' | 'restart' | 'draw';
type OfferKind = 'draw' | 'takeback' | 'rematch';
const OFFER_TEXT: Record<OfferKind, (name: string) => string> = {
  draw: (name) => `${name} offers a draw`,
  takeback: (name) => `${name} wants to take back a move`,
  rematch: (name) => `${name} wants a rematch`,
};
const ASKED_TEXT: Record<OfferKind, string> = { draw: 'Draw offered', takeback: 'Asked to take back your move', rematch: 'Asked for a rematch' };
const ANSWER_TEXT: Record<string, string> = {
  draw_declined: 'They want to play on.',
  takeback_declined: "They didn't allow the take back.",
  rematch_declined: "They don't want a rematch now.",
};
const GONE: Record<string, [string, string]> = {
  not_found: ['Game not found', 'It was finished or deleted, or the link is wrong.'],
  replaced: ['The computer plays for you now', 'You were away and the other player went on without you.'],
  host_left: ['This game was deleted', 'The player who started it removed it.'],
  nearby: ['This nearby game is over', "It ended, or the other phone is out of reach."],
  default: ['This game has ended', "It isn't available any more."],
};

/** One game: the board, both players, the moves, and everything around it. */
export const ChessTable: React.FC<ChessScreenProps & { gameId: string; acceptInvite: boolean }> = ({
  gameId,
  acceptInvite,
  me,
  myProfile,
  sound,
  invites,
  notice,
  setNotice,
  reduceMotion,
  onOpenGame,
  onShowMenu,
  onShareWin,
}) => {
  const room = useBoardRoom();
  const link = useChessLink(gameId, me);
  const { nearby } = link;
  const { bursts, onBurstDone, shake, onMoveEvent, onEnd, later } = useBoardEffects(sound.play, reduceMotion);
  const [removed, setRemoved] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false); // against the usual side
  const [turnBoard, setTurnBoard] = useState(true);
  const [facing, setFacing] = useState<ChessColor | null>(null); // pass & play: the side the board is turned to
  const [showResult, setShowResult] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [inviting, setInviting] = useState(false);
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  const live = useRef<{ outcomeOf?: (result: any) => 'won' | 'lost' | 'drawn'; mySeat: number; keepsResult?: boolean; gone?: boolean }>({ mySeat: -1 });

  const { snapshot, joinInfo, actions } = useChessMatch({
    link,
    gameId,
    onEvent: (kind, detail) => {
      if (live.current.gone) return; // the game goes on without this player, or not at all
      if (kind === 'end') {
        onEnd(detail, live.current.outcomeOf?.(detail));
        later(detail?.winner ? RESULT_AFTER_FALL_MS : RESULT_AFTER_MS, () => setShowResult(true));
        return;
      }
      if (kind === 'start') setShowResult(false);
      if (kind === 'offer' && detail.seat === live.current.mySeat) return;
      onMoveEvent(kind, detail);
    },
    onRemoved: (reason) => {
      // The other phone closed a nearby game that was over: its result stays.
      if (!leavingRef.current && !live.current.keepsResult) setRemoved(reason);
    },
  });

  const { state, review } = snapshot;
  const players = state?.players || [];
  const mySeat = players.findIndex((p) => p.kind === 'human' && String(p.profileId) === String(me));
  const isMember = mySeat >= 0;
  const isHost = Boolean(state && String(state.hostId) === String(me));
  const mode = state?.mode;
  const lobby = state?.status === 'lobby';
  const playing = state?.status === 'playing';
  const ended = state?.status === 'ended';
  const paused = Boolean(state?.paused);
  const lostNearby = nearby && link.gone && !ended;
  const gone = Boolean(removed) || joinInfo.status === 'not_found' || lostNearby;
  const { room: gameRoom, setPassword } = useGameRoom({ emit: link.emit, game: 'chess', gameId, open: lobby && isMember && mode === 'online' && !nearby && link.isConnected });
  const other: ChessPlayer | undefined = players[mySeat === 1 ? 0 : 1];
  const withPerson = isMember && other?.kind === 'human';
  const myColor: ChessColor = isMember ? players[mySeat].color : 'w';

  const outcomeOf = (result: any) => {
    if (!result?.winner) return 'drawn' as const;
    if (mode === 'local' || !isMember) return 'won' as const;
    return result.winner === myColor ? ('won' as const) : ('lost' as const);
  };
  live.current = { gone, outcomeOf, mySeat, keepsResult: nearby && ended };

  const health = useConnectionHealth(!(nearby && link.gone), link.isConnected, link.emit, isMember && !gone ? gameId : null, 'chess:ping');
  const ready = health === 'ok' && link.isConnected;

  const iMoveNow = Boolean(state && isMember && (state.turnSeat === mySeat || (mode === 'local' && isHost)));
  const movable = playing && !paused && ready && review == null && !snapshot.sending && iMoveNow ? state!.turn : null;
  useComputerPlayer({ state, active: isHost && ready && !gone && !snapshot.sending, play: actions.move });

  const search = useConnectSearch(me, inviting);
  // Nearby host: a friend can also join by holding their phone against this one (NFC).
  const hostTap = useHostTap({ active: nearby && isHost && lobby, name: myProfile?.fullName, status: link.status, onNote: setNotice, game: CHESS_LAN });

  useEffect(() => {
    AsyncStorage.getItem(TURN_KEY)
      .then((stored) => stored === '0' && setTurnBoard(false))
      .catch(() => {});
  }, []);

  // Pass & play: the board turns to whoever moves next, once the piece landed.
  const turnsAround = mode === 'local' && isMember && turnBoard;
  const turn = state?.turn;
  useEffect(() => {
    if (!turnsAround || !playing || !turn) return undefined;
    const timer = setTimeout(() => setFacing(turn), facing === null ? 0 : TURN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [turnsAround, playing, turn, facing]);
  const bottom = (turnsAround && facing) || myColor;
  const isFlipped = (bottom === 'b') !== flipped;

  // A game that was already over when it was opened shows its result at once.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!state || openedRef.current) return;
    openedRef.current = true;
    if (state.status === 'ended') setShowResult(true);
  }, [state]);

  useKeepAwake('chess');

  const report = useCallback(
    (result: ChessAnswer) => {
      if (result && !result.ok && !['stale', 'illegal_move', 'paused'].includes(String(result.error))) {
        setNotice(result.message || 'Something went wrong.');
      }
      return result;
    },
    [setNotice],
  );
  const run = async (action: () => Promise<ChessAnswer>) => {
    setBusy(true);
    const result = report(await action());
    setBusy(false);
    return result;
  };

  // Tell this player what the other one answered.
  const lastAction = state?.lastAction;
  const toldRef = useRef<string | number | null>(null);
  useEffect(() => {
    if (!lastAction) return;
    const first = toldRef.current === null;
    if (toldRef.current === lastAction.id) return;
    toldRef.current = lastAction.id;
    if (first) return;
    const theirs = lastAction.seat !== mySeat;
    if (ANSWER_TEXT[lastAction.type] && theirs && isMember) setNotice(ANSWER_TEXT[lastAction.type]);
    if (lastAction.type === 'left' && theirs) setNotice('The other player has left.');
    if (lastAction.type === 'declined' && isHost) setNotice('Your invitation was declined.');
  }, [lastAction, mySeat, isMember, isHost, setNotice]);

  // Screen readers hear each move as it lands.
  const lastSan = state?.moves[state.moves.length - 1];
  const ply = state?.ply || 0;
  const saidRef = useRef<number | null>(null);
  useEffect(() => {
    if (!state) return;
    const before = saidRef.current;
    saidRef.current = ply;
    if (before === null || ply <= before || !lastSan) return;
    AccessibilityInfo.announceForAccessibility?.(`${ply % 2 ? 'White' : 'Black'} played ${lastSan}. ${playing && iMoveNow ? 'Your turn.' : ''}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ply, lastSan]);

  // Opened from an invitation, or by joining a nearby game: take the seat.
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current || joinInfo.status !== 'ready' || !state) return;
    autoAcceptRef.current = true;
    invites.forget(gameId);
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice(lobby ? 'This seat is kept for someone else.' : nearby ? 'This game has already started.' : 'This game has already started. You can watch it.');
      return;
    }
    if (!nearby) resolveChessInvite(gameId, state.hostId);
    actions.accept().then((result) => setAcceptFailed(!report(result)?.ok));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptInvite, joinInfo, state, isMember]);

  const toMenu = () => {
    // A nearby game that is over has nothing left to go back to.
    if (nearby && ended) chessLan().leave();
    onShowMenu();
  };
  const leave = async () => {
    setAsk(null);
    leavingRef.current = true;
    const result = await run(actions.leave);
    if (nearby) chessLan().leave();
    if (nearby || result?.ok || result?.error === 'not_found') onShowMenu();
    else leavingRef.current = false;
  };
  const move = async (step: ChessStep) => {
    setNotice('');
    report(await actions.move(step));
  };
  const shareLink = async () => {
    const url = `${SITE}/chess-game/${encodeURIComponent(gameId)}`;
    try {
      await Share.share({ message: `${myProfile?.fullName || 'A connect'} invited you to play chess on Connect.\n${url}`, url, title: 'Chess on Connect' });
    } catch {
      setNotice("Couldn't share the link.");
    }
  };

  const tray = useMemo(() => capturedFrom(snapshot.fen), [snapshot.fen]);
  const seatEditor = useSeatEditor({
    player: editing == null ? null : players[editing] || null,
    me,
    busy,
    onClose: () => setEditing(null),
    onSave: async (seat) => {
      const result = await run(() => actions.updateSeat(editing as number, seat));
      if (result?.ok) setEditing(null);
    },
  });

  // ------------------------------------------------------------- screens

  if (gone) {
    const [title, text] = lostNearby || (nearby && removed === 'host_left') ? GONE.nearby : GONE[removed || 'not_found'] || GONE.default;
    return (
      <>
        <Header title="Chess" onBack={onShowMenu} backLabel="Back to chess" />
        <Message title={title} text={text} onBack={onShowMenu} testID="chess-gone" />
      </>
    );
  }
  if (joinInfo.status === 'password') {
    return (
      <>
        <Header title="Chess" onBack={onShowMenu} backLabel="Back to chess" />
        <LockedRoom game="chess" gameId={gameId} onEntered={() => void actions.join()} onBack={onShowMenu} />
      </>
    );
  }
  if (!state) {
    const failed = joinInfo.status === 'error';
    return (
      <>
        <Header title="Chess" onBack={onShowMenu} backLabel="Back to chess" />
        <Message busy title={failed ? 'Still trying to open the game…' : 'Opening the game…'} text={failed ? joinInfo.message : ''} onBack={onShowMenu} testID="chess-opening" />
      </>
    );
  }

  const statusOf = (player: ChessPlayer) => {
    if (player.kind === 'open') return player.invited ? 'Invited' : 'Waiting for a player';
    if (ended) {
      if (!state.result?.winner) return 'Draw';
      return state.result.winner === player.color ? 'Winner' : player.colorName;
    }
    if (player.isOffline) return 'Away';
    if (paused) return 'Paused';
    if (lobby || state.turnSeat !== player.seat) return player.colorName;
    const inCheck = state.check ? ' · check' : '';
    if (player.kind === 'bot') return 'Thinking';
    if (player.seat === mySeat) return `Your turn${inCheck}`;
    return mode === 'local' ? `To move${inCheck}` : 'Thinking';
  };
  const { wins, draws } = state.score;
  const barFor = (color: ChessColor) => {
    const player = players.find((p) => p.color === color);
    if (!player) return <PlayerBar status="" active={false} thinking={false} score={null} />;
    const active = playing && !paused && state.turnSeat === player.seat;
    return (
      <PlayerBar
        player={player}
        status={statusOf(player)}
        active={active}
        thinking={active && player.seat !== mySeat && mode !== 'local' && !player.isOffline}
        tray={tray[color]}
        score={state.round > 1 || wins[0] + wins[1] + draws > 0 ? wins[player.seat] + draws / 2 : null}
        onEdit={isHost && ready && (player.kind === 'bot' || player.kind === 'local') ? () => setEditing(player.seat) : undefined}
        reduceMotion={reduceMotion}
        slim={slim}
      />
    );
  };

  const offers = ([
    ['draw', state.drawOffer],
    ['takeback', state.takeback],
    ['rematch', state.rematch],
  ] as [OfferKind, ChessOffer | null][]).filter(([, offer]) => offer);
  const theirOffer = isMember ? offers.find(([, offer]) => offer!.seat !== mySeat) : undefined;
  const myOffer = isMember ? offers.find(([, offer]) => offer!.seat === mySeat) : undefined;

  const names = Object.fromEntries(players.map((p) => [p.color, withPerson && p.seat === mySeat ? 'You' : shortName(p)]));
  const place = nearby ? 'Nearby' : mode === 'computer' ? 'Computer' : mode === 'local' ? 'Pass & play' : 'Online';
  const subtitle = ended
    ? resultText(state.result, names)
    : lobby
      ? 'Waiting for a player'
      : `${isMember ? (state.round > 1 ? `Game ${state.round}` : place) : 'Watching'} · move ${Math.floor(state.ply / 2) + 1}`;

  // Nobody is left to play against once the other phone has closed a nearby game.
  const alone = nearby && link.gone;
  const rematch =
    !isMember || alone
      ? null
      : withPerson
        ? {
            label: state.rematch?.seat === mySeat ? 'Waiting for their answer…' : theirOffer?.[0] === 'rematch' ? 'Accept rematch' : 'Rematch',
            waiting: state.rematch?.seat === mySeat,
          }
        : { label: 'Play again' };
  const outcome = ended ? outcomeOf(state.result) : null;
  const winner = players.find((p) => p.color === state.result?.winner);
  const resultTitle =
    outcome === 'drawn'
      ? state.result?.reason === 'aborted'
        ? 'Game called off'
        : "It's a draw"
      : mode === 'local' || !isMember
        ? `${shortName(winner)} wins!`
        : outcome === 'won'
          ? 'You win!'
          : 'You lost';

  const banner = theirOffer
    ? {
        id: 'offer',
        text: OFFER_TEXT[theirOffer[0]](shortName(other)),
        buttons: [
          <Btn key="no" small label="Decline" disabled={busy} onPress={() => run(() => actions.answer(theirOffer[0], false))} testID="chess-offer-no" />,
          <Btn key="yes" small tone="main" label="Accept" disabled={busy} onPress={() => run(() => actions.answer(theirOffer[0], true))} testID="chess-offer-yes" />,
        ],
      }
    : withPerson && playing && other!.isOffline
      ? {
          id: 'peer-away',
          text: `${shortName(other)} is away.${nearby ? '' : ' Game saved.'}`,
          buttons: [
            !nearby && (
              <Btn
                key="nudge"
                small
                label="Nudge"
                disabled={busy}
                testID="chess-nudge"
                onPress={async () => {
                  const result = await run(actions.reinvite);
                  if (result?.ok) setNotice(result.sent ? "We let them know you're waiting." : "They're already back.");
                }}
              />
            ),
            <Btn key="bot" small tone="main" label="Use computer" disabled={busy} onPress={() => run(() => actions.replaceWithComputer())} testID="chess-use-computer" />,
          ],
        }
      : myOffer
        ? {
            id: 'asked',
            text: `${ASKED_TEXT[myOffer[0]]}…`,
            buttons: [<Btn key="cancel" small label="Cancel" disabled={busy} onPress={() => run(() => actions.answer(myOffer[0], false))} testID="chess-offer-cancel" />],
          }
        : null;

  const invite = invites.latest && invites.latest.gameId !== gameId ? invites.latest : null;
  // Read from the game as it is now: somebody else may have taken the seat.
  const seatFree = lobby && players.some((p) => p.kind === 'open' && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === 'ready' && seatFree && (!acceptInvite || acceptFailed);

  // ----------------------------------------------------- the one dialog

  let content: SheetContent | null = null;
  if (showJoin) {
    const open = players.find((p) => p.kind === 'open');
    content = {
      id: 'join',
      title: `Play ${shortName(players[0])}?`,
      text: `You play ${open?.color === 'w' ? 'White' : 'Black'}. The game starts when you join.`,
      art: (
        <View style={styles.centerArt}>
          <Avatar player={players[0]} size={68} />
        </View>
      ),
      onClose: onShowMenu,
      actions: (
        <Pair>
          <Btn
            label="Not now"
            testID="chess-join-no"
            onPress={async () => {
              if (!nearby) resolveChessInvite(gameId, state.hostId);
              await actions.decline();
              onShowMenu();
            }}
          />
          <Btn
            tone="main"
            label="Play"
            busy={busy}
            testID="chess-join-yes"
            onPress={() => {
              if (!nearby) resolveChessInvite(gameId, state.hostId);
              run(actions.accept);
            }}
          />
        </Pair>
      ),
    };
  } else if (seatEditor) content = seatEditor;
  else if (inviting && lobby) {
    content = {
      id: 'invite',
      kind: 'sheet',
      title: 'Invite a connect',
      onClose: () => setInviting(false),
      body: (
        <PeoplePicker
          search={search}
          picked={other?.invited?.profileId}
          onPick={async (person) => {
            if (!person) return;
            setInviting(false);
            await run(() => actions.invite(String(person._id)));
          }}
        />
      ),
    };
  } else if (ask && playing) {
    const words = {
      resign: ['Give up?', mode === 'local' ? `${state.turn === 'w' ? 'White' : 'Black'} gives up and the other side wins.` : `${shortName(other)} wins this game.`, 'Give up'],
      restart: ['Start over?', 'The pieces go back to their first squares.', 'Start over'],
      draw: ['End as a draw?', 'Do this only when both players agree.', 'Agree a draw'],
    }[ask];
    content = {
      id: `ask-${ask}`,
      title: words[0],
      text: words[1],
      onClose: () => setAsk(null),
      actions: (
        <>
          <Pair>
            <Btn label="Play on" onPress={() => setAsk(null)} testID="chess-ask-no" />
            <Btn
              tone={ask === 'resign' ? 'danger' : 'main'}
              label={words[2]}
              testID="chess-ask-yes"
              onPress={() => {
                setAsk(null);
                run({ resign: actions.resign, restart: actions.restart, draw: actions.draw }[ask]);
              }}
            />
          </Pair>
          {ask === 'resign' && !withPerson && <Btn tone="quiet" label="Delete the game instead" onPress={leave} testID="chess-delete" />}
        </>
      ),
    };
  } else if (ended && showResult) {
    content = resultCard({
      title: resultTitle,
      reason: resultText(state.result, names),
      outcome: outcome!,
      winner: state.result?.winner,
      players,
      score: state.score,
      rematch,
      busy: busy || !ready,
      reduceMotion,
      onRematch: () => run(actions.rematch),
      onNewGame: toMenu,
      onShare:
        outcome === 'won' && isMember
          ? () => {
              setShowResult(false);
              onShareWin(`${mode === 'local' ? shortName(winner) : myProfile?.fullName || 'I'} just won a chess game on Connect!`);
            }
          : null,
      onClose: () => setShowResult(false),
    });
  }

  // ---------------------------------------------------------- the table

  // The page never scrolls, so the board takes what the rest leaves. Where the
  // screen is too short for a board of the full width, everything around it
  // gets lower (`slim`) before the board gets smaller.
  const turns = mode === 'local' && playing;
  const wide = Math.min(room.width - 16 - FRAME, 620);
  const slim = room.height - (2 * 60 + 48 + 60 + (turns ? 44 : 0) + 7 * 8) - FRAME < wide;
  const gap = slim ? 6 : 8;
  const guess = slim ? { above: 46, below: 3 * 46 + (turns ? 46 : 0) + 2 * gap } : { above: 60, below: 60 + 48 + 58 + (turns ? 48 : 0) + 2 * gap };
  const tall = room.heightLeft(guess, 2 * gap + PAGE_END) - FRAME;
  const size = Math.floor(Math.max(120, Math.min(wide, tall)) / 8) * 8;
  const canUndo = playing && !paused && ready && state.ply > 0 && !busy && !myOffer;

  return (
    <>
      <Header
        title="Chess"
        subtitle={subtitle}
        live={ready ? 'ok' : 'wait'}
        onBack={toMenu}
        backLabel="Back to your games"
        buttons={[
          { icon: sound.enabled ? 'soundOn' : 'soundOff', label: 'Sound', on: sound.enabled, onPress: sound.toggle, testID: 'chess-sound' },
          { icon: 'turn-board', label: 'Turn the board', onPress: () => setFlipped((v) => !v), testID: 'chess-flip' },
          isMember && playing && { icon: 'pause', label: 'Pause', disabled: paused || !ready || busy, onPress: () => run(actions.pause), testID: 'chess-pause' },
        ]}
      />
      <View style={styles.room} onLayout={room.on.page} testID="chess-room">
        <View style={[styles.column, { gap, maxWidth: Math.max(size + FRAME, 340) }]}>
          <View style={styles.part} onLayout={room.on.above}>
            {barFor(isFlipped ? 'w' : 'b')}
          </View>
          <Board
            snapshot={snapshot}
            size={size}
            flipped={isFlipped}
            movable={movable}
            onMove={move}
            onRefuse={() => sound.play('error')}
            bursts={bursts}
            onBurstDone={onBurstDone}
            result={ended && review == null ? state.result : null}
            shake={shake}
            reduceMotion={reduceMotion}
          />
          <View style={[styles.part, { gap }]} onLayout={room.on.below}>
            {barFor(isFlipped ? 'b' : 'w')}

            {banner && review == null ? (
              <Banner text={banner.text} testID={`chess-${banner.id}`}>
                {banner.buttons}
              </Banner>
            ) : (
              <MoveStrip moves={state.moves} shownPly={review ?? state.ply} livePly={state.ply} looking={review != null} onLook={actions.lookAt} />
            )}

            {isMember && !lobby && (
              <View style={styles.tools}>
                {ended ? (
                  <>
                    {rematch && <Tool slim={slim} icon="restart" label={withPerson ? 'Rematch' : 'Again'} disabled={busy || !ready || rematch.waiting} onPress={() => run(actions.rematch)} testID="chess-tool-rematch" />}
                    <Tool slim={slim} icon="trophy" label="Result" onPress={() => setShowResult(true)} testID="chess-tool-result" />
                    <Tool slim={slim} icon="plus" label="New game" onPress={toMenu} testID="chess-tool-new" />
                  </>
                ) : (
                  <>
                    <Tool slim={slim} icon="undo" label="Undo" disabled={!canUndo} onPress={() => run(actions.undo)} testID="chess-tool-undo" />
                    {mode !== 'computer' && (
                      <Tool
                        slim={slim}
                        icon="equals"
                        label="Draw"
                        disabled={paused || !ready || busy || Boolean(myOffer)}
                        onPress={() => (mode === 'local' ? setAsk('draw') : run(actions.draw))}
                        testID="chess-tool-draw"
                      />
                    )}
                    {!withPerson && <Tool slim={slim} icon="restart" label="Restart" disabled={!ready || busy} onPress={() => setAsk('restart')} testID="chess-tool-restart" />}
                    <Tool slim={slim} icon="flag" label="Give up" danger disabled={!ready || busy} onPress={() => setAsk('resign')} testID="chess-tool-resign" />
                  </>
                )}
              </View>
            )}
            {mode === 'local' && isMember && playing && (
              <View style={styles.switch}>
                <Text style={styles.switchText}>Turn the board to each player</Text>
                <Switch
                  value={turnBoard}
                  onValueChange={(on) => {
                    setTurnBoard(on);
                    setFacing(null);
                    AsyncStorage.setItem(TURN_KEY, on ? '1' : '0').catch(() => {});
                  }}
                  trackColor={{ true: C.accent, false: '#33465C' }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel="Turn the board to each player"
                  testID="chess-turn-switch"
                />
              </View>
            )}
          </View>
        </View>

        {!ready && !alone ? (
          <Reconnecting slow={health === 'slow'} nearby={nearby} onBack={toMenu} />
        ) : lobby && isMember ? (
          <WaitingRoom
            nearby={nearby}
            isHost={isHost}
            busy={busy}
            seat={other}
            status={link.status}
            hostTap={hostTap}
            onShare={shareLink}
            onInvite={() => setInviting(true)}
            onComputer={() => run(() => actions.start())}
            onCancel={leave}
            room={gameRoom && <RoomPanel room={gameRoom} name="Chess" path="chess-game" setPassword={setPassword} />}
          />
        ) : paused && playing ? (
          <Paused
            by={String(state.pausedBy?.profileId) === String(me) || !isMember ? null : state.pausedBy?.name || 'The other player'}
            isMember={isMember}
            busy={busy}
            onResume={() => run(actions.resume)}
            onExit={toMenu}
          />
        ) : null}

        {Boolean(notice) && !invite && <Notice text={notice} onClose={() => setNotice('')} />}
        {invite && (
          <LiveInvite
            invite={invite}
            onDecline={() => invites.decline(invite)}
            onAccept={() => {
              invites.forget(invite.gameId);
              onOpenGame(invite.gameId, { acceptInvite: true, replace: true });
            }}
          />
        )}
      </View>
      <ChessSheet content={content} />
    </>
  );
};

const styles = StyleSheet.create({
  // Fixed: nothing on the table scrolls.
  room: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', paddingBottom: PAGE_END },
  column: { width: '100%', alignItems: 'center', paddingHorizontal: 8 },
  part: { alignSelf: 'stretch' },
  tools: { alignSelf: 'stretch', flexDirection: 'row', gap: 8 },
  switch: { alignSelf: 'stretch', minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  switchText: { color: C.muted, fontSize: 14, fontWeight: '600' },
  centerArt: { alignItems: 'center', marginBottom: 12 },
});
