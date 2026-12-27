import type { SyncplayPeerInfo } from '../hooks/useSyncplay';

/**
 * Why Play is locked in a watch party, or null when it is not. Play waits until
 * everyone in the room, you included, is ready.
 */
export function playLockReason(
  connected: boolean,
  selfName: string,
  selfReady: boolean,
  peers: readonly SyncplayPeerInfo[],
): string | null {
  if (!connected) return null;
  const self = selfName.trim().toLowerCase();
  const waiting = peers
    .filter((p) => p.username.trim().toLowerCase() !== self && !p.isReady)
    .map((p) => p.username);
  if (!selfReady) waiting.unshift('you');
  if (waiting.length === 0) return null;
  if (!selfReady && waiting.length === 1) return 'Mark yourself as ready to play';
  const names =
    waiting.length === 1
      ? waiting[0]
      : `${waiting.slice(0, -1).join(', ')} and ${waiting[waiting.length - 1]}`;
  return `Waiting for ${names} to be ready`;
}
