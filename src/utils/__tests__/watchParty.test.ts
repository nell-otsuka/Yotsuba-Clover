import { describe, expect, it } from 'vitest';
import { WatchParty } from '../../types';
import {
  isInParty,
  ownRoomName,
  partyStatus,
  peerFileNote,
} from '../watchParty';

const party: WatchParty = {
  name: "Mika's room",
  server: 'sync.local:8999',
  playing: { itemId: 'frieren', season: 1, episode: 4, label: 'Frieren - E4' },
  people: ['Mika', 'Haru'],
  position: 750,
  paused: false,
};

describe('watch party helpers', () => {
  it('names the room after whoever starts it', () => {
    expect(ownRoomName('Mika')).toBe("Mika's room");
  });

  it('says how many watch and where the room is', () => {
    expect(partyStatus(party)).toEqual(['2 watching', '12:30']);
    expect(partyStatus({ ...party, paused: true })).toEqual(['2 watching', 'Paused at 12:30']);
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
    expect(isInParty(party, 'haru')).toBe(true);
    expect(isInParty(party, 'Sam')).toBe(false);
  });
});
