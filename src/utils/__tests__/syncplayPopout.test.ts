import { describe, expect, it } from 'vitest';
import { mergePopoutState, SyncplayPopoutState } from '../syncplayPopout';

const baseState = (overrides: Partial<SyncplayPopoutState> = {}): SyncplayPopoutState => ({
  sessionId: 'tab-a',
  connected: true,
  roomName: 'Movie Night',
  serverAddress: 'syncplay.pl:8999',
  currentFileName: 'Frieren - S01E04',
  isReady: true,
  peers: [],
  messages: [],
  lastSeenMessageId: null,
  currentUser: { id: 'u1', displayName: 'Nelly', accent: 'white' },
  accent: 'white',
  ...overrides,
});

describe('mergePopoutState', () => {
  it('ignores disconnected updates from a different tab while an active session exists', () => {
    const active = baseState({ sessionId: 'tab-a', connected: true });
    const otherTab = baseState({
      sessionId: 'tab-b',
      connected: false,
      roomName: '',
      currentFileName: '',
    });
    expect(mergePopoutState(active, otherTab)).toBe(active);
  });

  it('accepts disconnect updates from the owning tab and preserves currentFileName on updates', () => {
    const active = baseState({ sessionId: 'tab-a', connected: true });
    const updated = baseState({
      sessionId: 'tab-a',
      connected: true,
      currentFileName: 'Frieren - S01E05',
    });
    expect(mergePopoutState(active, updated).currentFileName).toBe('Frieren - S01E05');

    const owningDisconnect = baseState({ sessionId: 'tab-a', connected: false, roomName: '' });
    expect(mergePopoutState(active, owningDisconnect)).toBe(owningDisconnect);
  });

  it('switches to another tab when that tab becomes connected', () => {
    const tabA = baseState({ sessionId: 'tab-a', connected: true, roomName: 'Room A' });
    const tabB = baseState({ sessionId: 'tab-b', connected: true, roomName: 'Room B' });
    expect(mergePopoutState(tabA, tabB)).toBe(tabB);
  });
});
