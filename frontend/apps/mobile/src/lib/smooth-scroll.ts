/**
 * Eased programmatic scrolling (jump to a pinned or replied-to message, back to the
 * newest one after sending). The platform's animated scroll is short and fixed;
 * this glides over ~400 ms with an ease-out curve that settles without overshoot.
 */

/** Long enough to follow with the eye, short enough not to feel slow. */
export const SETTLE_MS = 400;

/** Fast start, soft landing, never past the target. */
export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** The offset `t` (0…1) of the way from `from` to `to`. */
export function easedOffset(from: number, to: number, t: number): number {
  return from + (to - from) * easeOutCubic(t);
}

type Frame = (callback: (time: number) => void) => number;

/**
 * Calls `step(offset)` once per frame until it reaches `to`. Returns a cancel
 * function (a finger on the list, or another jump, stops it at once).
 */
export function animateScroll(
  { from, to, duration = SETTLE_MS, step, done }: { from: number; to: number; duration?: number; step: (offset: number) => void; done?: () => void },
  frame: Frame = requestAnimationFrame,
  cancelFrame: (id: number) => void = cancelAnimationFrame,
): () => void {
  if (Math.abs(to - from) < 1 || duration <= 0) {
    step(to);
    done?.();
    return () => undefined;
  }
  let start: number | null = null;
  let id = 0;
  let stopped = false;
  const tick = (time: number) => {
    if (stopped) return;
    if (start === null) start = time;
    const t = (time - start) / duration;
    step(easedOffset(from, to, t));
    if (t < 1) id = frame(tick);
    else done?.();
  };
  id = frame(tick);
  return () => {
    stopped = true;
    cancelFrame(id);
  };
}
