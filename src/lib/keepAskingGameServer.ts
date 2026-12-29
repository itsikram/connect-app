const AGAIN_MS = 4000;

/**
 * Asks the game server for something a screen can't do without, and again while
 * it refuses for the moment or doesn't answer; a game that is gone or wants a
 * password stays so. Returns the function that stops it.
 */
export const keepAskingGameServer = (ask: () => Promise<any>) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    const result = await ask();
    if (stopped || result?.ok || result?.error === 'not_found' || result?.error === 'password') return;
    timer = setTimeout(run, AGAIN_MS);
  };
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
