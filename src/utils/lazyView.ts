import { ComponentType, createElement, lazy, useState } from 'react';

const RELOAD_KEY = 'yotsuba_view_reload_at';
const RELOAD_COOLDOWN_MS = 30_000;

/** True at most once per cooldown, so a file that stays missing cannot cause a reload loop. */
export function shouldReloadForMissingView(storage: Storage, now: number): boolean {
  try {
    const last = Number(storage.getItem(RELOAD_KEY) || 0);
    if (now - last < RELOAD_COOLDOWN_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads a page on first use. After an update, pages that were already open point at files
 * that no longer exist, so a failed load refreshes the app once to pick up the new version.
 * Preloaded pages render straight away, without passing through the loading state.
 */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  const preload = async () => (loaded = await load());

  const LazyView = lazy(async () => {
    try {
      return { default: await preload() };
    } catch (err) {
      let shouldReload = false;
      try {
        shouldReload = shouldReloadForMissingView(window.sessionStorage, Date.now());
      } catch {
        throw err;
      }
      if (!shouldReload) throw err;
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  }) as unknown as ComponentType<P>;

  function View(props: P) {
    // Fixed for the life of the page, since switching components would reset its state
    const [Target] = useState(() => loaded ?? LazyView);
    return createElement(Target, props);
  }
  return Object.assign(View, { preload });
}
