import { describe, expect, it } from 'vitest';
import { MemberStatus, PartyBoard, PartyEvent } from '../services/syncplay/partyBoard.js';

const where = { name: "Mika's room", server: 'sync.local:8999' };
const episode = (n: number, chosen: boolean) => ({
  itemId: 'frieren',
  season: 1,
  episode: n,
  label: `Frieren - E${n}`,
  chosen,
});

function member(board: PartyBoard, name: string, status: Partial<MemberStatus> = {}, at = where) {
  const events: PartyEvent[] = [];
  const room = board.join(at, {
    username: () => name,
    status: () => ({ position: 0, paused: true, people: [name], ...status }),
    onEvent: (event) => events.push(event),
  });
  return { room, events };
}

describe('PartyBoard', () => {
  it('lists an open room with what it plays, who is in it and where it is', () => {
    const board = new PartyBoard();
    const mika = member(board, 'Mika', {
      position: 750,
      paused: false,
      people: ['Mika', 'Haru'],
    });
    mika.room.pick(episode(4, false));

    expect(board.list()).toEqual([
      {
        name: "Mika's room",
        server: 'sync.local:8999',
        playing: { itemId: 'frieren', season: 1, episode: 4, label: 'Frieren - E4' },
        people: ['Mika', 'Haru'],
        position: 750,
        paused: false,
      },
    ]);
  });

  it('keeps the room on its episode and tells whoever joins what it plays', () => {
    const board = new PartyBoard();
    const mika = member(board, 'Mika');
    mika.room.pick(episode(4, false));
    const haru = member(board, 'Haru');
    haru.room.pick(episode(1, false));

    expect(haru.events).toEqual([
      { kind: 'picked', username: 'Mika', ...episode(4, true), syncToRoom: true },
    ]);
    expect(mika.events).toEqual([]);
    expect(board.list()[0].playing?.episode).toBe(4);
  });

  it('says what is true when someone opens another title', () => {
    const board = new PartyBoard();
    const people = ['Mika'];
    const mika = member(board, 'Mika', { people });
    mika.room.pick(episode(4, false));
    const other = { itemId: 'mushishi', season: 1, episode: 1, label: 'Mushishi', chosen: false };
    mika.room.pick(other);
    expect(mika.events).toEqual([]);

    people.push('Haru');
    const haru = member(board, 'Haru', { people });
    haru.room.pick(other);
    haru.room.pick(other);
    expect(mika.events).toEqual([{ kind: 'picked', username: 'Haru', ...other }]);
    expect(haru.events[0]).toMatchObject({ label: 'Frieren - E4', syncToRoom: true });
    expect(board.list()[0].playing?.itemId).toBe('frieren');
  });

  it('moves the room to a picked episode and tells the others', () => {
    const board = new PartyBoard();
    const mika = member(board, 'Mika');
    mika.room.pick(episode(4, false));
    const haru = member(board, 'Haru');
    haru.room.pick(episode(5, true));

    expect(mika.events).toEqual([{ kind: 'picked', username: 'Haru', ...episode(5, true) }]);
    expect(haru.events).toEqual([]);
    expect(board.list()[0].playing?.episode).toBe(5);
  });

  it('closes a room when the last person leaves', () => {
    const board = new PartyBoard();
    const mika = member(board, 'Mika');
    const haru = member(board, 'Haru');
    mika.room.leave();
    expect(board.list()).toHaveLength(1);
    haru.room.leave();
    expect(board.list()).toEqual([]);
  });

  it('keeps rooms of the same name on different servers apart', () => {
    const board = new PartyBoard();
    member(board, 'Mika');
    member(board, 'Haru', {}, { ...where, server: 'other:8999' });
    expect(
      board
        .list()
        .map((party) => party.server)
        .sort(),
    ).toEqual(['other:8999', 'sync.local:8999']);
  });

  it('scopes chat member identity per room and keeps it across multi-tab disconnect', () => {
    const board = new PartyBoard();
    const tab1 = board.join(where, {
      username: () => 'Mika',
      status: () => ({ position: 0, paused: true, people: ['Mika'] }),
      onEvent: () => undefined,
      identity: () => ({ avatarUrl: '/api/users/avatar/u1', chatColor: '#f472b6', inApp: true }),
    });
    const tab2 = board.join(where, {
      username: () => 'Mika',
      status: () => ({ position: 0, paused: true, people: ['Mika'] }),
      onEvent: () => undefined,
      identity: () => ({ avatarUrl: '/api/users/avatar/u1', chatColor: '#f472b6', inApp: true }),
    });
    const otherRoom = board.join(
      { name: 'Other', server: 'sync.local:8999' },
      {
        username: () => 'Haru',
        status: () => ({ position: 0, paused: true, people: ['Haru'] }),
        onEvent: () => undefined,
      },
    );

    // Cross-room collision: external "Mika" in another room gets no in-app identity
    expect(otherRoom.identityFor('Mika')).toBeUndefined();
    expect(tab1.identityFor('mika')).toEqual({
      avatarUrl: '/api/users/avatar/u1',
      chatColor: '#f472b6',
      inApp: true,
    });

    // Multi-tab disconnect: closing tab 1 keeps tab 2's identity live
    tab1.leave();
    expect(tab2.identityFor('Mika')).toEqual({
      avatarUrl: '/api/users/avatar/u1',
      chatColor: '#f472b6',
      inApp: true,
    });
  });
});
