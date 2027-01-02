import { hasNativePlayer } from './nativePlayer';
import { isTauriRuntime } from './tauriDesktop';

export const SW_UPDATE_MIN_INTERVAL_MS = 5 * 60_000;

interface RegisterServiceWorkerOptions {
  isDev?: boolean;
}

export function registerServiceWorker(options?: RegisterServiceWorkerOptions): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator) || isTauriRuntime() || hasNativePlayer()) return;
  const envDev = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV === true;
  const isDev = options?.isDev ?? envDev;
  if (isDev) return;

  const start = () => {
    void navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        let lastCheckAt = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) return;
          const now = Date.now();
          if (now - lastCheckAt < SW_UPDATE_MIN_INTERVAL_MS) return;
          lastCheckAt = now;
          void registration.update().catch(() => {});
        });
      })
      .catch(() => {
        // Plain HTTP or restricted environments skip service worker registration
      });
  };

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
