// Whose cards this phone may show, who it moves for, and when the phone has to
// be passed on first (Pass and play).
import { useEffect, useState } from 'react';
import type { CallBreakView, ParlorKey, ParlorState, PoliceView } from './types';

const AFTER_TRICK_MS = 1200; // the finished trick is seen before the next cover

export interface PassStep {
  seat: number;
  text: string;
  yes: string;
  chit?: string | null;
  done: () => void;
}

export const useTableView = (game: ParlorKey, state: ParlorState | null, hidden: number) => {
  const [shown, setShown] = useState(''); // the turn whose cards were uncovered
  const [peek, setPeek] = useState({ key: '', at: 0, open: false, told: false });
  const [waited, setWaited] = useState('');

  // The app left the screen: whoever comes back has to uncover again.
  useEffect(() => {
    setShown('');
    setPeek((now) => ({ ...now, open: false, told: false }));
  }, [hidden]);

  const match: any = state?.match || null;
  const mine = state?.mySeats || [];
  const passing = Boolean(state && state.mode === 'local' && mine.length > 1 && game !== 'pool');
  const playing = state?.status === 'playing' && !state.paused;
  const actor = state?.turnSeat ?? null;
  const myActor = actor !== null && mine.includes(actor) ? actor : null;
  const turnKey = state && match ? `${state.epoch}.${state.round}.${match.seq}` : '';

  const trickJustWon = game === 'callbreak' && state?.lastAction?.event?.trickWon !== undefined;
  useEffect(() => {
    if (!passing || !trickJustWon) return undefined;
    const timer = setTimeout(() => setWaited(turnKey), AFTER_TRICK_MS);
    return () => clearTimeout(timer);
  }, [passing, trickJustWon, turnKey]);

  let handSeat: number | null = state && state.mySeat >= 0 ? state.mySeat : null;
  let actingSeat: number | null = playing ? myActor : null;
  let pass: PassStep | null = null;

  if (passing) {
    handSeat = null;
    if (game === 'callbreak' && playing && myActor !== null) {
      if (shown === turnKey) handSeat = myActor;
      else {
        actingSeat = null;
        const cards = match as CallBreakView;
        if (!trickJustWon || waited === turnKey) {
          pass = { seat: myActor, text: cards.phase === 'bid' ? 'Look at your cards and bid.' : 'Your turn to play a card.', yes: 'Show my cards', done: () => setShown(turnKey) };
        }
      }
    }
    if (game === 'police' && playing && (match as PoliceView).phase === 'guess') {
      // Everybody takes a look at their own chit, then the police guesses.
      const chits = match as PoliceView;
      const key = `${state!.epoch}.${state!.round}.${chits.round}`;
      const now = peek.key === key ? peek : { key, at: 0, open: false, told: false };
      if (now.at < mine.length) {
        const seat = mine[now.at];
        actingSeat = null;
        pass = now.open
          ? { seat, text: '', yes: 'Hide my chit', chit: chits.chits[seat], done: () => setPeek({ key, at: now.at + 1, open: false, told: false }) }
          : { seat, text: 'Only you should see the chit.', yes: 'Show my chit', done: () => setPeek({ ...now, open: true }) };
      } else if (myActor !== null && !now.told) {
        actingSeat = null;
        pass = { seat: myActor, text: 'You are the police. Find the chor.', yes: 'I have it', done: () => setPeek({ ...now, told: true }) };
      }
    }
  }

  // The seat at the bottom: the person holding the phone.
  const viewSeat = state ? (handSeat ?? (state.mySeat >= 0 ? state.mySeat : 0)) : 0;
  return { handSeat, actingSeat, pass, viewSeat, passing };
};
