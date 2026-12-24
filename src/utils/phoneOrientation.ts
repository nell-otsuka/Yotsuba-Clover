import { isTouchDevice } from '../hooks/useTouchDevice';

/** Turns the screen on its side while the player is fullscreen. Leaving fullscreen ends it. */
export async function lockLandscape(): Promise<void> {
  // TypeScript leaves lock out because Safari does not have it
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (type: 'landscape') => Promise<void>;
  };
  await orientation?.lock?.('landscape');
}

/** Runs when a phone is turned. Tablets and computers are left alone. */
export function onPhoneTurned(run: (landscape: boolean) => void): () => void {
  const orientation = screen.orientation;
  if (!isTouchDevice() || Math.min(screen.width, screen.height) >= 600) return () => {};
  const onChange = () => run(orientation.type.startsWith('landscape'));
  orientation?.addEventListener?.('change', onChange);
  return () => orientation?.removeEventListener?.('change', onChange);
}
