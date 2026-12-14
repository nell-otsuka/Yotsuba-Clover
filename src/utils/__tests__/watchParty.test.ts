import { describe, expect, it } from 'vitest';
import { WatchParty } from '../../types';
import { isInParty, ownRoomName, partyStatus } from '../watchParty';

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
    expect(partyStatus(party)).toBe('2 watching · 12:30');
    expect(partyStatus({ ...party, paused: true })).toBe('2 watching · Paused at 12:30');
  });

  it('knows who is in the room whatever the case', () => {
    expect(isInParty(party, 'haru')).toBe(true);
    expect(isInParty(party, 'Sam')).toBe(false);
  });
});
