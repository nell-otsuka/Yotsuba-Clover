import { describe, expect, it } from 'vitest';
import { forgetRoomReturn, RoomReturn, saveRoomReturn, takeRoomReturn } from '../roomReturn';

const memory = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage;
};
const saved: RoomReturn = {
  userId: 'u1',
  room: { name: 'Friday', server: 'sync.example.com:8999' },
  tabId: 't1',
  isReady: false,
  position: 312,
  messages: [],
  lastSeenMessageId: null,
  at: 1_000,
};

describe('going back into a room', () => {
  it('works once, for the same person', () => {
    const storage = memory();
    saveRoomReturn(storage, saved);
    expect(takeRoomReturn(storage, 'u1', 2_000)).toEqual(saved);
    expect(takeRoomReturn(storage, 'u1', 2_000)).toBeNull();

    saveRoomReturn(storage, saved);
    expect(takeRoomReturn(storage, 'u2', 2_000)).toBeNull();
    expect(takeRoomReturn(storage, 'u1', 2_000)).toBeNull();
  });

  it('does not bring back a room from long ago or one that was forgotten', () => {
    const storage = memory();
    saveRoomReturn(storage, saved);
    expect(takeRoomReturn(storage, 'u1', 1_000 + 31 * 60_000)).toBeNull();

    saveRoomReturn(storage, saved);
    forgetRoomReturn(storage);
    expect(takeRoomReturn(storage, 'u1', 2_000)).toBeNull();
  });
});
