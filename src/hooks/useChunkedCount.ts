import { useEffect, useState } from 'react';

/**
 * How many items of a long, non-virtualized list to draw right now.
 *
 * A profile's Posts tab used to mount every post in one go: fifty heavy
 * cards in a single render froze the phone for seconds. This starts with
 * `first` items and adds `step` more after each batch has been drawn and
 * touches have been handled, until all are there. Nothing is left out; the
 * work is only spread out so the screen stays usable meanwhile.
 *
 * While `active` is false (another tab is open) the count goes back to
 * `first`, so opening the tab again starts small.
 */
export function useChunkedCount(
  total: number,
  active = true,
  first = 3,
  step = 3,
): number {
  const [shown, setShown] = useState(first);

  useEffect(() => {
    if (!active) {
      setShown(first);
      return undefined;
    }
    if (shown >= total) return undefined;
    // One frame for the batch just drawn, then a short pause so a touch or a
    // scroll gets handled before the next batch.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        setShown(count => Math.min(total, count + step));
      }, 40);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [active, shown, total, first, step]);

  return Math.min(shown, total);
}

export default useChunkedCount;
