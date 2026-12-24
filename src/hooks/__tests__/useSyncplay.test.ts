import { describe, expect, it } from 'vitest';
import {
  resolveSelfPeerReady,
  shouldDisconnectSyncplay,
  SyncplayPeerInfo,
} from '../useSyncplay';

describe('useSyncplay helpers', () => {
  it('disconnects when signed out or when Syncplay is disabled', () => {
    expect(shouldDisconnectSyncplay(null)).toBe(true);
    expect(shouldDisconnectSyncplay(undefined)).toBe(true);
    expect(shouldDisconnectSyncplay({ syncplayEnabled: false })).toBe(true);
    expect(shouldDisconnectSyncplay({ syncplayEnabled: true })).toBe(false);
  });

  it('reads server-driven readiness only for the assigned username', () => {
    const peers: SyncplayPeerInfo[] = [
      { username: 'Mika', isReady: true },
      { username: 'Mika_2', isReady: false },
      { username: 'Alice', isReady: true },
    ];

    expect(resolveSelfPeerReady(peers, 'Mika_2')).toBe(false);
    expect(resolveSelfPeerReady(peers, '  mika_2  ')).toBe(false);
    expect(resolveSelfPeerReady(peers, 'Alice')).toBe(true);
    expect(resolveSelfPeerReady(peers, 'Missing')).toBeNull();
    expect(resolveSelfPeerReady(peers, '')).toBeNull();
    expect(resolveSelfPeerReady(peers, '   ')).toBeNull();

    const updated: SyncplayPeerInfo[] = [
      { username: 'Mika', isReady: false },
      { username: 'Mika_2', isReady: true },
    ];
    expect(resolveSelfPeerReady(updated, 'Mika_2')).toBe(true);
  });
});
