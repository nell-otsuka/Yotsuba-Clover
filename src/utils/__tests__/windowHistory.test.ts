import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Entry = { state: Record<string, unknown>; url: string };

/** A browser history that answers later, like a real one. */
function stubHistory(onStep: () => void) {
  const entries: Entry[] = [
    { state: { idx: 0 }, url: '/anime' },
    { state: { idx: 1 }, url: '/title/1' },
  ];
  let at = 1;
  const step = (by: number) =>
    setTimeout(() => {
      at += by;
      onStep();
    }, 5);
  vi.stubGlobal('window', {
    scrollY: 40,
    history: {
      get state() {
        return entries[at].state;
      },
      replaceState: (state: Entry['state'], _: string, url = entries[at].url) =>
        (entries[at] = { state, url }),
      pushState: (state: Entry['state'], _: string, url = entries[at].url) => {
        entries.splice(++at, entries.length, { state, url });
      },
      back: () => step(-1),
      forward: () => step(1),
    },
  });
  return { entries, now: () => entries[at] };
}

describe('windowHistory', () => {
  let left: number;
  let page: Awaited<ReturnType<typeof load>>;

  const load = async () => {
    vi.resetModules();
    const module = await import('../windowHistory');
    const history = stubHistory(() => {
      if (!module.closeWindowOnBack(1)) left += 1;
    });
    return { ...module, ...history };
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    left = 0;
    page = await load();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('closes the window on Back and stays on the page', () => {
    const forget = page.openWindow(() => forget());
    vi.runAllTimers();
    expect(page.now().state.isWindow).toBe(true);
    window.history.back();
    vi.runAllTimers();
    expect(page.now().state).toEqual({ idx: 1, scrollY: 40 });
    expect(left).toBe(0);
    window.history.back();
    vi.runAllTimers();
    expect(left).toBe(1);
  });

  it('leaves nothing behind when the window closes by its button', () => {
    const forget = page.openWindow(() => {});
    vi.runAllTimers();
    forget();
    vi.runAllTimers();
    expect(page.now().state.isWindow).toBeUndefined();
    expect(left).toBe(0);
  });

  it('closes one window after the other', () => {
    const closed: string[] = [];
    const open = (name: string) => {
      const forget = page.openWindow(() => {
        closed.push(name);
        forget();
      });
    };
    open('first');
    open('second');
    vi.runAllTimers();
    for (let i = 0; i < 2; i++) {
      window.history.back();
      vi.runAllTimers();
    }
    expect(closed).toEqual(['second', 'first']);
    expect(left).toBe(0);
  });

  it('opens the next page only once the window is gone from the history', () => {
    const forget = page.openWindow(() => {});
    vi.runAllTimers();
    const work = vi.fn(() => expect(page.isWindowEntry()).toBe(false));
    page.afterWindows(work);
    forget();
    vi.runAllTimers();
    expect(work).toHaveBeenCalledOnce();
  });

  it('keeps an address that changed while a window was open', () => {
    const forget = page.openWindow(() => {});
    vi.runAllTimers();
    page.noteAddress('/title/1?s=2');
    forget();
    vi.runAllTimers();
    expect(page.now().url).toBe('/title/1?s=2');
  });
});
