import { describe, expect, it } from 'vitest';
import { MemberStatus, PartyBoard, PartyEvent } from '../services/syncplay/partyBoard.js';

const where = { name: "Nelly's room", server: 'sync.local:8999' };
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
    const nelly = member(board, 'Nelly', {
      position: 750,
      paused: false,
      people: ['Nelly', 'Peri'],
    });
    nelly.room.pick(episode(4, false));

    expect(board.list()).toEqual([
      {
        name: "Nelly's room",
        server: 'sync.local:8999',
        playing: { itemId: 'frieren', season: 1, episode: 4, label: 'Frieren - E4' },
        people: ['Nelly', 'Peri'],
        position: 750,
        paused: false,
      },
    ]);
  });

  it('keeps the room on its episode and tells whoever joins what it plays', () => {
    const board = new PartyBoard();
    const nelly = member(board, 'Nelly');
    nelly.room.pick(episode(4, false));
    const peri = member(board, 'Peri');
    peri.room.pick(episode(1, false));

    expect(peri.events).toEqual([
      { kind: 'picked', username: 'Nelly', ...episode(4, true), syncToRoom: true },
    ]);
    expect(nelly.events).toEqual([]);
    expect(board.list()[0].playing?.episode).toBe(4);
  });

  it('moves the room to a picked episode and tells the others', () => {
    const board = new PartyBoard();
    const nelly = member(board, 'Nelly');
    nelly.room.pick(episode(4, false));
    const peri = member(board, 'Peri');
    peri.room.pick(episode(5, true));

    expect(nelly.events).toEqual([{ kind: 'picked', username: 'Peri', ...episode(5, true) }]);
    expect(peri.events).toEqual([]);
    expect(board.list()[0].playing?.episode).toBe(5);
  });

  it('closes a room when the last person leaves', () => {
    const board = new PartyBoard();
    const nelly = member(board, 'Nelly');
    const peri = member(board, 'Peri');
    nelly.room.leave();
    expect(board.list()).toHaveLength(1);
    peri.room.leave();
    expect(board.list()).toEqual([]);
  });

  it('keeps rooms of the same name on different servers apart', () => {
    const board = new PartyBoard();
    member(board, 'Nelly');
    member(board, 'Peri', {}, { ...where, server: 'other:8999' });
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
      username: () => 'Nelly',
      status: () => ({ position: 0, paused: true, people: ['Nelly'] }),
      onEvent: () => undefined,
      identity: () => ({ avatarUrl: '/api/users/avatar/u1', chatColor: '#f472b6', inApp: true }),
    });
    const tab2 = board.join(where, {
      username: () => 'Nelly',
      status: () => ({ position: 0, paused: true, people: ['Nelly'] }),
      onEvent: () => undefined,
      identity: () => ({ avatarUrl: '/api/users/avatar/u1', chatColor: '#f472b6', inApp: true }),
    });
    const otherRoom = board.join(
      { name: 'Other', server: 'sync.local:8999' },
      {
        username: () => 'Peri',
        status: () => ({ position: 0, paused: true, people: ['Peri'] }),
        onEvent: () => undefined,
      },
    );

    // Cross-room collision: external "Nelly" in another room gets no in-app identity
    expect(otherRoom.identityFor('Nelly')).toBeUndefined();
    expect(tab1.identityFor('nelly')).toEqual({
      avatarUrl: '/api/users/avatar/u1',
      chatColor: '#f472b6',
      inApp: true,
    });

    // Multi-tab disconnect: closing tab 1 keeps tab 2's identity live
    tab1.leave();
    expect(tab2.identityFor('Nelly')).toEqual({
      avatarUrl: '/api/users/avatar/u1',
      chatColor: '#f472b6',
      inApp: true,
    });
  });
});
