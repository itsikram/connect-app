/**
 * Whether the walkie-talkie is open (also while minimized). Its voices play
 * on the speaker and it uses the microphone, so the AI agent does not listen
 * or talk while it is open: the other person's words are not commands.
 */
let active = false;
const listeners = new Set<(active: boolean) => void>();

export const isWalkieActive = () => active;

export const setWalkieActive = (next: boolean) => {
  if (next === active) return;
  active = next;
  listeners.forEach(listener => listener(next));
};

/** Calls `listener(active)` when the walkie-talkie opens or closes. */
export const onWalkieActiveChange = (listener: (active: boolean) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
