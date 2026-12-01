/**
 * Runs `callback` once, the first time the visitor scrolls, taps, clicks or presses a key.
 *
 * Decorative motion (the hero photo rotation, the sponsor rotation, the support prompt bubble)
 * waits for this, so a page that is only being looked at stays still. That also keeps the
 * first view visually complete as soon as it paints (PageSpeed "Speed Index": a rotation a few
 * seconds after load made the page look unfinished until then). Returns a cleanup function.
 */
const EVENTS = ["pointerdown", "keydown", "scroll", "wheel", "touchstart"] as const;

let interacted = false;

export function afterFirstInteraction(callback: () => void): () => void {
  if (interacted) {
    callback();
    return () => {};
  }
  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    interacted = true;
    remove();
    callback();
  };
  const remove = () => { for (const name of EVENTS) window.removeEventListener(name, fire, { capture: true }); };
  for (const name of EVENTS) window.addEventListener(name, fire, { capture: true, passive: true });
  return () => { done = true; remove(); };
}
