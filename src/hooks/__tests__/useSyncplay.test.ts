import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveSelfPeerReady,
  shouldDisconnectSyncplay,
  SyncplayPeerInfo,
  useSyncplay,
} from '../useSyncplay';
import { createUser } from './watchFixtures';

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

describe('useSyncplay', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves nothing of a room behind after leaving it', () => {
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1;
      send = vi.fn();
      close = vi.fn();
    });
    const user = createUser();
    const { result } = renderHook(() => useSyncplay({ currentUser: user, notify: vi.fn() }));
    act(() => result.current.join({ server: 'sync.example.com:8999', name: 'Room', password: 'pw' }));
    act(() => result.current.pushSystem('Mika joined'));
    expect(result.current).toMatchObject({ needsPassword: true, roomName: 'Room' });
    act(() => result.current.reconnect());
    expect(result.current.isReturning).toBe(true);
    expect(result.current.messages).toHaveLength(1);

    act(() => result.current.leave());
    expect(result.current).toMatchObject({
      messages: [], isReturning: false, needsPassword: false, currentFileName: '', roomName: '',
    });
  });
});
