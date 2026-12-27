const AGAIN_MS = 4000;

/**
 * Asks the game server for something a screen can't do without, and again while
 * it refuses for the moment or doesn't answer. Returns the function that stops it.
 */
export const keepAskingGameServer = (ask: () => Promise<{ ok?: boolean; error?: string } | undefined>) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    const result = await ask();
    if (stopped || result?.ok || result?.error === 'not_found') return;
    timer = setTimeout(run, AGAIN_MS);
  };
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
