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
      { username: 'Nelly', isReady: true },
      { username: 'Nelly_2', isReady: false },
      { username: 'Alice', isReady: true },
    ];

    expect(resolveSelfPeerReady(peers, 'Nelly_2')).toBe(false);
    expect(resolveSelfPeerReady(peers, '  nelly_2  ')).toBe(false);
    expect(resolveSelfPeerReady(peers, 'Alice')).toBe(true);
    expect(resolveSelfPeerReady(peers, 'Missing')).toBeNull();
    expect(resolveSelfPeerReady(peers, '')).toBeNull();
    expect(resolveSelfPeerReady(peers, '   ')).toBeNull();

    const updated: SyncplayPeerInfo[] = [
      { username: 'Nelly', isReady: false },
      { username: 'Nelly_2', isReady: true },
    ];
    expect(resolveSelfPeerReady(updated, 'Nelly_2')).toBe(true);
  });
});
