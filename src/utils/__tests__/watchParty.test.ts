import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WatchParty } from '../../types';
import {
  isInParty,
  LAST_SYNCPLAY_ROOM_KEY,
  ownRoomName,
  partyStatus,
  peerFileNote,
  readLastRoomName,
  saveLastRoomName,
} from '../watchParty';

const party: WatchParty = {
  name: "Nelly's room",
  server: 'sync.local:8999',
  playing: { itemId: 'frieren', season: 1, episode: 4, label: 'Frieren - E4' },
  people: ['Nelly', 'Peri'],
  position: 750,
  paused: false,
};

describe('watch party helpers', () => {
  it('names the room after whoever starts it', () => {
    expect(ownRoomName('Nelly')).toBe("Nelly's room");
  });

  it('says how many watch and where the room is', () => {
    expect(partyStatus(party)).toBe('2 watching · 12:30');
    expect(partyStatus({ ...party, paused: true })).toBe('2 watching · Paused at 12:30');
  });

  it('shows what others play only when it says something', () => {
    const here = 'Frieren - EP 4';
    expect(peerFileNote({ fileName: 'frieren - ep 4', inApp: true }, here)).toBeNull();
    expect(peerFileNote({ fileName: 'Frieren - EP 5', inApp: true }, here)).toBe('Frieren - EP 5');
    expect(peerFileNote({ fileName: '[Sub] Frieren 04.mkv', inApp: false }, here)).toBe(
      '[Sub] Frieren 04.mkv',
    );
    expect(peerFileNote({ inApp: false }, here)).toBeNull();
  });

  it('knows who is in the room whatever the case', () => {
    expect(isInParty(party, 'peri')).toBe(true);
    expect(isInParty(party, 'Sam')).toBe(false);
  });

  describe('last room name persistence', () => {
    const store = new Map<string, string>();
    beforeEach(() => {
      store.clear();
      vi.stubGlobal('window', {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
      });
    });

    it('falls back to the default room name when nothing is saved', () => {
      expect(readLastRoomName("Nelly's room")).toBe("Nelly's room");
    });

    it('remembers and restores the last used room name', () => {
      saveLastRoomName('  Movie Night  ');
      expect(store.get(LAST_SYNCPLAY_ROOM_KEY)).toBe('Movie Night');
      expect(readLastRoomName("Nelly's room")).toBe('Movie Night');
    });

    it('ignores blank room names when saving', () => {
      saveLastRoomName('Anime Club');
      saveLastRoomName('   ');
      expect(readLastRoomName("Nelly's room")).toBe('Anime Club');
    });
  });
});
