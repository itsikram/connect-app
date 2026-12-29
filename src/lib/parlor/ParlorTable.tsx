// One game: the header, the game's own table, and everything around it
// (waiting room, pause, pass the phone, lost connection, result, questions).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SITE } from '../../config/legalLinks';
import { ChessSheet, Pair, type SheetContent } from '../chess/ChessSheet';
import { Header } from '../chess/Header';
import { PeoplePicker } from '../chess/pickers';
import { Banner, LiveInvite, Message, Notice, Paused, Reconnecting, useKeepAwake } from '../chess/tableParts';
import { C } from '../chess/theme';
import { Avatar, Btn, Tool } from '../chess/ui';
import { resolveChessInvite } from '../chess/useChessInvites';
import { useHostTap } from '../ludo/lan';
import { useConnectSearch } from '../ludo/useConnectSearch';
import { useConnectionHealth } from '../ludo/useConnectionHealth';
import { CONFIG } from './config';
import { howToPlay } from './howToPlay';
import { PARLOR_LAN, parlorLan } from './lan';
import { useParlorLink } from './link';
import { PassCover } from './PassCover';
import { parlorResult } from './resultCard';
import { nameOf } from './seatParts';
import type { ParlorScreenProps } from './screenProps';
import { words } from './shared';
import type { ParlorAnswer, ParlorState, TableProps } from './types';
import { useParlorMatch } from './useParlorMatch';
import { useTableView } from './useTableView';
import { WaitingRoom } from './WaitingRoom';
import { LockedRoom, RoomPanel, useGameRoom } from '../gameRoom';

const HEADER = 56;
const TOOLS = 52;
const RESULT_AFTER_MS = 1300;
const ANSWER_TEXT: Record<string, string> = { rematch_declined: 'Somebody doesn’t want a rematch now.', left: 'A player has left.', replaced: 'The computer plays for somebody who left.' };
const GONE: Record<string, [string, string]> = {
  not_found: ['Game not found', 'It was finished or deleted, or the link is wrong.'],
  not_member: ['You’re not in this game', 'It has already started with other players.'],
  replaced: ['The computer plays for you now', 'You were away and the others went on without you.'],
  host_left: ['This game was deleted', 'The player who started it removed it.'],
  nearby: ['This nearby game is over', 'It ended, or the other phone is out of reach.'],
  default: ['This game has ended', 'It isn’t available any more.'],
};

export const ParlorTable: React.FC<ParlorScreenProps & { gameId: string; acceptInvite: boolean; Table: React.FC<TableProps<any>> }> = (props) => {
  const { game, gameId, acceptInvite, Table, me, myName, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onShowMenu, onShareWin } = props;
  const config = CONFIG[game];
  const link = useParlorLink(game, gameId);
  const nearby = link.kind === 'nearby';
  const device = link.kind === 'device';
  const window = useWindowDimensions();
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [ask, setAsk] = useState<'leave' | 'resign' | 'restart' | null>(null);
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState<number | null>(null);
  const [hidden, setHidden] = useState(0); // times the app left the screen
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const aimListeners = useRef(new Set<(aim: any) => void>());
  const endedRef = useRef(false);

  // Cleared before the effects below, so they know the table is closing.
  const mountedRef = useRef(true);
  useEffect(() => {
    const all = timers.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      all.forEach((timer) => clearTimeout(timer));
    };
  }, []);
  const later = useCallback((ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);

  /** What just happened, as sounds and spoken lines. */
  const onState = (next: ParlorState, before: ParlorState | null) => {
    endedRef.current = next.status === 'ended';
    if (!before) {
      // A game that was over when it was opened shows its result at once.
      if (next.status === 'ended') setShowResult(true);
      return;
    }
    const action = next.lastAction;
    if (!action || action.id === before.lastAction?.id) return;
    const event = action.event;
    if (action.type === 'start') {
      setShowResult(false);
      sound.play('start');
    }
    if (event?.type === 'card') {
      sound.play('card');
      if (event.trickWon !== undefined) later(450, () => sound.play('trick'));
    } else if (event?.type === 'bid' || event?.type === 'deal') sound.play(event.type);
    else if (event?.type === 'guess') {
      sound.play('reveal');
      later(500, () => sound.play(event.correct ? 'right' : 'wrong'));
    }
    if (next.status === 'ended' && before.status !== 'ended') {
      const winners = next.result?.winner === null ? next.result?.winners || [] : [next.result?.winner];
      const won = winners.some((seat) => next.mySeats.includes(seat as number));
      // The last pool shot is seen to its end first.
      const rolling = event?.type === 'shot' && !reduceMotion ? require('./poolPhysics').simulate(event.from, event.shot).duration : 0;
      later(rolling + RESULT_AFTER_MS / 2, () => sound.play(won ? 'win' : 'lose'));
      later(rolling + RESULT_AFTER_MS, () => setShowResult(true));
      AccessibilityInfo.announceForAccessibility?.('The game is over.');
    } else if (next.status === 'playing' && next.mode === 'online' && next.turnSeat === next.mySeat && before.turnSeat !== next.mySeat) {
      sound.play('turn');
    }
  };

  const { state, joinInfo, actions } = useParlorMatch({
    game,
    link,
    gameId,
    onState,
    onRemoved: (reason) => {
      // The hosting phone closed a nearby game that was over: its result stays.
      if (!leavingRef.current && !(nearby && endedRef.current)) setRemoved(reason);
    },
  });
  useEffect(() => {
    if (game !== 'pool') return undefined;
    const onAiming = (payload: any) => {
      if (payload?.gameId === gameId) aimListeners.current.forEach((fn) => fn(payload));
    };
    link.on(`${game}:aim`, onAiming);
    return () => link.off(`${game}:aim`, onAiming);
  }, [link, game, gameId]);

  const players = state?.players || [];
  const mySeat = state?.mySeat ?? -1;
  const isMember = mySeat >= 0;
  const isHost = Boolean(state?.players[mySeat]?.isHost);
  const lobby = state?.status === 'lobby';
  const playing = state?.status === 'playing';
  const ended = state?.status === 'ended';
  const paused = Boolean(state?.paused);
  const lostNearby = nearby && link.gone && !ended;
  const gone = Boolean(removed) || joinInfo.status === 'not_found' || lostNearby;
  const { room, setPassword } = useGameRoom({ emit: link.emit, game, gameId, open: lobby && isMember && link.kind === 'online' && link.isConnected });
  const names = useMemo(() => (state?.players || []).map(nameOf), [state?.players]);
  const humans = players.filter((p) => p.kind === 'human').length;
  const several = (state?.mySeats.length || 0) > 1;
  const viewer = several ? -1 : mySeat;

  const health = useConnectionHealth(!(nearby && link.gone), link.isConnected, link.emit, isMember && !gone ? gameId : null, `${game}:ping`);
  const ready = health === 'ok' && link.isConnected;
  const view = useTableView(game, state, hidden);

  // Nobody moves at this phone's table while the chits go round.
  const holdClock = device && Boolean(view.pass) && game === 'police';
  const { join } = actions;
  const linkEmit = link.emit;
  useEffect(() => {
    if (!holdClock) return undefined;
    linkEmit(`${game}:board:closed`, { gameId });
    return () => {
      if (mountedRef.current) join();
    };
  }, [holdClock, linkEmit, game, gameId, join]);

  // In the background a game on this phone stands still; coming back, any game is asked for again.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'active') join();
      else if (next === 'background') {
        setHidden((n) => n + 1);
        if (device) linkEmit(`${game}:board:closed`, { gameId });
      }
    });
    return () => listener.remove();
  }, [device, linkEmit, game, gameId, join]);

  const search = useConnectSearch(me, inviting !== null);
  // Nearby host: a friend can also join by holding their phone against this one (NFC).
  const lan = parlorLan(game);
  const hostTap = useHostTap({ active: nearby && isHost && lobby, name: myName, status: lan.getStatus(), onNote: setNotice, game: PARLOR_LAN[game] });
  useKeepAwake(game);

  const report = useCallback(
    (result: ParlorAnswer) => {
      if (result && !result.ok && !['stale', 'paused'].includes(String(result.error))) {
        setNotice(result.message || 'Something went wrong.');
      }
      return result;
    },
    [setNotice],
  );
  const run = async (action: () => Promise<ParlorAnswer>) => {
    setBusy(true);
    const result = report(await action());
    setBusy(false);
    return result;
  };
  const onMove = useCallback(
    async (move: Record<string, any>) => {
      setNotice('');
      const result = report(await actions.move(move));
      if (result && !result.ok) sound.play('error');
      return result;
    },
    [actions, report, setNotice, sound],
  );
  const onAim = useCallback((listener: (aim: any) => void) => {
    aimListeners.current.add(listener);
    return () => void aimListeners.current.delete(listener);
  }, []);

  // Tell this player what somebody else did.
  const lastAction = state?.lastAction;
  const toldRef = useRef<number | null>(null);
  useEffect(() => {
    if (!lastAction) return;
    const first = toldRef.current === null;
    if (toldRef.current === lastAction.id) return;
    toldRef.current = lastAction.id;
    if (first || lastAction.seat === mySeat) return;
    if (ANSWER_TEXT[lastAction.type] && isMember) setNotice(ANSWER_TEXT[lastAction.type]);
    if (lastAction.type === 'declined' && isHost) setNotice('Your invitation was declined.');
  }, [lastAction, mySeat, isMember, isHost, setNotice]);

  // Opened from an invitation, or by joining a nearby game: take the seat.
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current || joinInfo.status !== 'ready' || !state) return;
    autoAcceptRef.current = true;
    invites.forget(gameId);
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice(lobby ? 'The free seats are kept for other people.' : 'This game has already started.');
      return;
    }
    if (!nearby) resolveChessInvite(gameId, state.hostId, game);
    actions.accept().then(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptInvite, joinInfo, state, isMember]);

  const toMenu = () => {
    // A nearby game that is over has nothing left to go back to.
    if (nearby && ended) lan.leave();
    onShowMenu();
  };
  const leave = async () => {
    setAsk(null);
    leavingRef.current = true;
    const result = await run(actions.leave);
    if (nearby) lan.leave();
    if (nearby || result?.ok || result?.error === 'not_found') onShowMenu();
    else leavingRef.current = false;
  };
  const share = async () => {
    const url = `${SITE}/${config.path}/${encodeURIComponent(gameId)}`;
    try {
      await Share.share({ message: `${myName || 'A connect'} invited you to play ${config.title} on Connect.\n${url}`, url, title: `${config.title} on Connect` });
    } catch {
      setNotice("Couldn't share the link.");
    }
  };

  // ------------------------------------------------------------- screens

  const back = (
    <Header title={config.title} onBack={onShowMenu} backLabel={`Back to ${config.title}`} game={game} />
  );
  if (gone) {
    const [title, text] = lostNearby || (nearby && removed === 'host_left') ? GONE.nearby : GONE[removed || 'not_found'] || GONE.default;
    return (
      <>
        {back}
        <Message title={title} text={text} onBack={onShowMenu} testID={`${game}-gone`} game={game} />
      </>
    );
  }
  if (joinInfo.status === 'password') {
    return (
      <>
        {back}
        <LockedRoom game={game} gameId={gameId} onEntered={() => void actions.join()} onBack={onShowMenu} />
      </>
    );
  }
  if (!state) {
    const failed = joinInfo.status === 'error';
    return (
      <>
        {back}
        <Message busy title={failed ? 'Still trying to open the game…' : 'Opening the game…'} text={failed ? joinInfo.message : ''} onBack={onShowMenu} testID={`${game}-opening`} game={game} />
      </>
    );
  }

  const width = area?.width ?? window.width;
  const height = area?.height ?? Math.max(240, window.height - HEADER - TOOLS);
  const bot = state.turnSeat !== null && players[state.turnSeat]?.kind === 'bot' ? state.turnSeat : null;
  const botSeat = game === 'pool' && isHost && ready && playing && !paused ? bot : null;
  // Card and chit games go on without somebody; pool ends, so it has Give up.
  const alone = humans <= 1;
  const deletes = alone || (isHost && lobby);

  const iAsked = Boolean(state.rematch?.seats.includes(mySeat));
  const theyAsked = Boolean(isMember && state.rematch && !iAsked);
  const rematch = !isMember || (nearby && link.gone) ? null : alone ? { label: 'Play again' } : { label: iAsked ? 'Waiting for the others…' : theyAsked ? 'Accept rematch' : 'Rematch', waiting: iAsked };
  const away = playing && isMember && !device ? players.find((p) => p.kind === 'human' && p.seat !== mySeat && p.isOffline) : undefined;
  const answer = (yes: boolean) => () => run(() => actions.answer(yes));
  const banner = theyAsked
    ? {
        id: 'offer',
        text: 'Play another game?',
        buttons: [
          <Btn key="no" small label="Decline" disabled={busy} onPress={answer(false)} testID={`${game}-offer-no`} />,
          <Btn key="yes" small tone="main" label="Accept" disabled={busy} onPress={answer(true)} testID={`${game}-offer-yes`} />,
        ],
      }
    : away
      ? {
          id: 'peer-away',
          text: `${words.firstName(away.name)} is away.`,
          buttons: [
            !nearby && (
              <Btn
                key="nudge"
                small
                label="Nudge"
                disabled={busy}
                testID={`${game}-nudge`}
                onPress={async () => {
                  const result = await run(actions.reinvite);
                  if (result?.ok) setNotice(result.sent ? "We let them know you're waiting." : "They're already back.");
                }}
              />
            ),
            config.seats > 2 && (
              <Btn key="bot" small tone="main" label="Use computer" disabled={busy} onPress={() => run(() => actions.replaceWithComputer(away.seat))} testID={`${game}-use-computer`} />
            ),
          ],
        }
      : null;

  const tools = isMember && !lobby && (
    <View style={styles.tools}>
      {ended ? (
        <>
          {rematch && <Tool slim icon="restart" label={alone ? 'Again' : 'Rematch'} disabled={busy || !ready || rematch.waiting} onPress={() => run(actions.rematch)} testID={`${game}-tool-rematch`} />}
          <Tool slim icon="trophy" label="Result" onPress={() => setShowResult(true)} testID={`${game}-tool-result`} />
          <Tool slim icon="plus" label="New game" onPress={toMenu} testID={`${game}-tool-new`} />
        </>
      ) : (
        <>
          {alone && <Tool slim icon="restart" label="Restart" disabled={!ready || busy} onPress={() => setAsk('restart')} testID={`${game}-tool-restart`} />}
          {config.seats === 2 ? (
            <Tool slim icon="flag" label="Give up" danger disabled={!ready || busy} onPress={() => setAsk('resign')} testID={`${game}-tool-resign`} />
          ) : (
            <Tool slim icon="exit" label="Leave" danger disabled={!ready || busy} onPress={() => setAsk('leave')} testID={`${game}-tool-leave`} />
          )}
        </>
      )}
    </View>
  );

  const invite = invites.latest && invites.latest.gameId !== gameId ? invites.latest : null;
  const seatFree = lobby && players.some((p) => p.kind === 'open' && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === 'ready' && joinInfo.canJoin && seatFree && !acceptInvite;

  let content: SheetContent | null = null;
  if (showJoin) {
    content = {
      id: 'join',
      title: `Play ${names[0]}’s game?`,
      text: 'The game starts when every seat is taken.',
      art: (
        <View style={styles.center}>
          <Avatar player={players[0]} size={68} />
        </View>
      ),
      onClose: onShowMenu,
      actions: (
        <Pair>
          <Btn
            label="Not now"
            testID={`${game}-join-no`}
            onPress={async () => {
              if (!nearby) resolveChessInvite(gameId, state.hostId, game);
              await actions.decline();
              onShowMenu();
            }}
          />
          <Btn
            tone="main"
            label="Play"
            busy={busy}
            testID={`${game}-join-yes`}
            onPress={() => {
              if (!nearby) resolveChessInvite(gameId, state.hostId, game);
              run(actions.accept);
            }}
          />
        </Pair>
      ),
    };
  } else if (inviting !== null && lobby) {
    content = {
      id: 'invite',
      kind: 'sheet',
      title: 'Invite a connect',
      onClose: () => setInviting(null),
      body: (
        <PeoplePicker
          search={search}
          game={game}
          onPick={async (person) => {
            if (!person) return;
            const seat = inviting;
            setInviting(null);
            await run(() => actions.invite(String(person._id), seat));
          }}
        />
      ),
    };
  } else if (ask && (playing || lobby)) {
    const [title, text, yes] = {
      leave: ['Leave this game?', deletes ? 'The game is deleted.' : 'The computer takes your place.', 'Leave'],
      resign: ['Give up?', several ? `${names[state.turnSeat ?? 0]} gives up.` : 'The other player wins.', 'Give up'],
      restart: ['Start over?', 'This game starts again from the beginning.', 'Start over'],
    }[ask];
    content = {
      id: `ask-${ask}`,
      title,
      text,
      onClose: () => setAsk(null),
      actions: (
        <Pair>
          <Btn label="Play on" onPress={() => setAsk(null)} testID={`${game}-ask-no`} />
          <Btn
            tone={ask === 'restart' ? 'main' : 'danger'}
            label={yes}
            testID={`${game}-ask-yes`}
            onPress={() => {
              if (ask === 'leave') leave();
              else {
                setAsk(null);
                run(ask === 'resign' ? actions.resign : actions.restart);
              }
            }}
          />
        </Pair>
      ),
    };
  } else if (showHelp) content = howToPlay(game, () => setShowHelp(false));
  else if (ended && showResult) {
    const winners = state.result?.winner === null ? state.result?.winners || [] : [state.result?.winner ?? -1];
    content = parlorResult({
      game,
      state,
      names,
      me: viewer,
      rematch,
      busy: busy || !ready,
      reduceMotion,
      onRematch: () => run(actions.rematch),
      onNewGame: toMenu,
      onShare:
        isMember && !several && winners.includes(mySeat)
          ? () => {
              setShowResult(false);
              onShareWin(`I just won a ${config.title} game on Connect!`);
            }
          : null,
      onClose: () => setShowResult(false),
    });
  }

  const place = nearby ? 'Nearby' : state.mode === 'computer' ? 'Computer' : state.mode === 'local' ? 'Pass & play' : 'Online';
  return (
    <>
      <Header
        title={config.title}
        subtitle={ended ? 'Game over' : lobby ? 'Waiting for players' : place}
        live={device ? undefined : ready ? 'ok' : 'wait'}
        onBack={toMenu}
        backLabel="Back to your games"
        game={game}
        buttons={[
          { icon: sound.enabled ? 'soundOn' : 'soundOff', label: 'Sound', on: sound.enabled, onPress: sound.toggle, testID: `${game}-sound` },
          { icon: 'help', label: 'How to play', onPress: () => setShowHelp(true), testID: `${game}-help` },
          isMember && playing && { icon: 'pause', label: 'Pause', disabled: paused || !ready || busy, onPress: () => run(actions.pause), testID: `${game}-pause` },
        ]}
      />
      <View style={styles.body} testID={`${game}-room`}>
        <View
          style={styles.area}
          onLayout={({ nativeEvent: { layout } }) =>
            setArea((now) => (now && now.width === layout.width && now.height === layout.height ? now : { width: layout.width, height: layout.height }))
          }
        >
          {state.match && (
            <Table
              key={`${state.epoch}.${state.round}`}
              game={game}
              state={state}
              match={state.match}
              width={width}
              height={height}
              names={names}
              viewSeat={view.viewSeat}
              handSeat={view.handSeat}
              actingSeat={view.actingSeat}
              ready={ready && playing && !paused}
              onMove={onMove}
              play={sound.play}
              reduceMotion={reduceMotion}
              botSeat={botSeat}
              botLevel={botSeat === null ? null : players[botSeat].level || 'medium'}
              sendAim={actions.aim}
              onAim={onAim}
            />
          )}
        </View>
        <View style={styles.low}>
          {banner ? (
            <Banner text={banner.text} testID={`${game}-${banner.id}`}>
              {banner.buttons}
            </Banner>
          ) : (
            tools
          )}
        </View>

        {view.pass && !paused && ready && <PassCover game={game} player={players[view.pass.seat]} text={view.pass.text} yes={view.pass.yes} chit={view.pass.chit} onDone={view.pass.done} />}
        {lobby && (
          <WaitingRoom
            game={game}
            nearby={nearby}
            isHost={isHost}
            busy={busy || !ready}
            players={players}
            mySeat={mySeat}
            status={lan.getStatus()}
            hostTap={hostTap}
            onShare={share}
            onInvite={setInviting}
            onComputer={() => run(() => actions.start('medium'))}
            onCancel={leave}
            room={room && <RoomPanel room={room} name={config.title} path={config.path} setPassword={setPassword} />}
          />
        )}
        {paused && playing && (
          <Paused
            game={game}
            by={state.pausedBy && humans > 1 && String(state.pausedBy.profileId) !== String(players[mySeat]?.profileId) ? words.firstName(state.pausedBy.name) : null}
            isMember={isMember}
            busy={busy || !ready}
            onResume={() => run(actions.resume)}
            onExit={toMenu}
          />
        )}
        {!device && !gone && health !== 'ok' && !ended && <Reconnecting game={game} slow={health === 'slow'} nearby={nearby} onBack={toMenu} />}
        {Boolean(notice) && <Notice text={notice} onClose={() => setNotice('')} game={game} />}
        {invite && (
          <LiveInvite
            game={game}
            invite={invite}
            onDecline={() => invites.decline(invite)}
            onAccept={() => {
              invites.forget(invite.gameId);
              onOpenGame(invite.gameId, { acceptInvite: true, replace: true });
            }}
          />
        )}
      </View>
      <ChessSheet content={focused ? content : null} game={game} />
    </>
  );
};

const styles = StyleSheet.create({
  body: { flex: 1, backgroundColor: C.bg },
  area: { flex: 1, overflow: 'hidden' },
  low: { height: TOOLS, justifyContent: 'center', paddingHorizontal: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  tools: { flexDirection: 'row', gap: 8 },
  center: { alignItems: 'center', marginBottom: 6 },
});
