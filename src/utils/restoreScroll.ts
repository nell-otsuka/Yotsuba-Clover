const GIVE_UP_MS = 5000;

/** Scrolls to where the page was, as soon as it is long enough again. Stops when someone scrolls. */
export function restoreScroll(y: number): () => void {
  const observer = new ResizeObserver(() => tryIt());
  const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  const stop = () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    observer.disconnect();
    events.forEach((name) => window.removeEventListener(name, stop));
  };
  const tryIt = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) <= 1) stop();
  };
  const timer = window.setTimeout(stop, GIVE_UP_MS);
  const frame = window.requestAnimationFrame(() => {
    observer.observe(document.body);
    tryIt();
  });
  events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
  return stop;
}
