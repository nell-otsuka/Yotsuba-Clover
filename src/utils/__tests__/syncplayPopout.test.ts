import { describe, expect, it } from 'vitest';
import {
  advancePopoutLiveness,
  createDisconnectedPopoutState,
  mergePopoutState,
  POPOUT_MAX_MISSED_PINGS,
  SyncplayPopoutState,
} from '../syncplayPopout';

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

describe('popout disconnect and liveness helpers', () => {
  it('creates a clean disconnected state for the owning session while keeping user theme', () => {
    const active = baseState({
      sessionId: 'tab-a',
      connected: true,
      assignedUsername: 'Nelly_2',
      peers: [{ username: 'Nelly_2', isReady: true }],
      messages: [{ id: 1, sender: 'Alice', text: 'hi', at: 1000 }],
      lastSeenMessageId: 1,
      accent: 'emerald',
    });

    const disconnected = createDisconnectedPopoutState(active);
    expect(disconnected).toEqual({
      sessionId: 'tab-a',
      connected: false,
      roomName: '',
      serverAddress: '',
      currentFileName: '',
      assignedUsername: '',
      isReady: false,
      peers: [],
      messages: [],
      lastSeenMessageId: null,
      currentUser: active.currentUser,
      accent: 'emerald',
    });

    const otherTabDisconnect = createDisconnectedPopoutState(
      baseState({ sessionId: 'tab-b', connected: true })
    );
    expect(mergePopoutState(active, otherTabDisconnect)).toBe(active);
    expect(mergePopoutState(active, disconnected)).toBe(disconnected);
  });

  it('disconnects only after exceeding the allowed number of unanswered probes', () => {
    let missed = 0;
    for (let i = 0; i < POPOUT_MAX_MISSED_PINGS; i += 1) {
      const step = advancePopoutLiveness(missed);
      expect(step.shouldDisconnect).toBe(false);
      expect(step.missedPings).toBe(i + 1);
      missed = step.missedPings;
    }

    const expired = advancePopoutLiveness(missed);
    expect(expired).toEqual({ missedPings: 0, shouldDisconnect: true });
  });
});
