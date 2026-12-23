import { describe, expect, it } from 'vitest';
import { SYNC_RULES, SyncClient } from '../services/syncplay/syncClient.js';

/** A sync client for "me" with a clock the test moves by hand. */
function setup() {
  let time = 1000;
  const client = new SyncClient(
    () => 'me',
    () => time,
  );
  return {
    client,
    advance: (seconds: number) => {
      time += seconds;
    },
  };
}

/** Joined a playing room at 100s, player following it. */
function playingAt100() {
  const s = setup();
  s.client.updateGlobalState(100, false, false, 'other', 0);
  s.client.updatePlayer(100, false);
  return s;
}

describe('SyncClient', () => {
  it('jumps to the room and copies its pause state on the first update', () => {
    const { client } = setup();
    expect(client.updateGlobalState(42, true, false, 'other', 0)).toEqual([
      { kind: 'seek', position: 42 },
      { kind: 'paused', paused: true },
    ]);
  });

  it('does nothing while in sync, however long it plays', () => {
    const { client, advance } = playingAt100();
    for (let second = 1; second <= 600; second++) {
      advance(1);
      if (second % 2 === 0) client.updatePlayer(100 + second, false);
      expect(client.updateGlobalState(100 + second, false, false, 'other', 0)).toEqual([]);
    }
  });

  it('reports where the player is now, not where it last was', () => {
    const { client, advance } = playingAt100();
    advance(3);
    expect(client.localState()).toEqual({ position: 103, paused: false });
  });

  it('slows down when ahead, and returns to normal once caught up', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(103, false);
    expect(client.updateGlobalState(101, false, false, 'other', 0)).toEqual([
      { kind: 'rate', rate: SYNC_RULES.slowdownRate },
    ]);
    advance(1);
    expect(client.updateGlobalState(101.9, false, false, 'other', 0)).toEqual([]);
    advance(1);
    client.updatePlayer(103.95, false);
    expect(client.updateGlobalState(103.9, false, false, 'other', 0)).toEqual([
      { kind: 'rate', rate: 1 },
    ]);
  });

  it('jumps back when far ahead', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(106, false);
    const commands = client.updateGlobalState(101, false, false, 'other', 0);
    expect(commands[0]).toEqual({ kind: 'seek', position: 101 });
  });

  it('never speeds up when behind: the room waits for the slowest', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(97, false);
    expect(client.updateGlobalState(101, false, false, 'other', 0)).toEqual([]);
  });

  it('does not correct itself against a position it set', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(108, false);
    expect(client.updateGlobalState(101, false, false, 'me', 0)).toEqual([]);
  });

  it('follows a jump made by someone else', () => {
    const { client, advance } = playingAt100();
    advance(1);
    expect(client.updateGlobalState(500, false, true, 'other', 0)).toEqual([
      { kind: 'seek', position: 500 },
    ]);
  });

  it('pauses on the room position when someone else pauses', () => {
    const { client, advance } = playingAt100();
    advance(2);
    expect(client.updateGlobalState(101.5, true, false, 'other', 0)).toEqual([
      { kind: 'seek', position: 101.5 },
      { kind: 'paused', paused: true },
    ]);
  });

  it('plays when someone else plays', () => {
    const { client, advance } = setup();
    client.updateGlobalState(50, true, false, 'other', 0);
    client.updatePlayer(50, true);
    advance(5);
    expect(client.updateGlobalState(50, false, false, 'other', 0)).toEqual([
      { kind: 'paused', paused: false },
    ]);
  });

  it('counts the travel time of a playing room state', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(101.3, false);
    // The room was at 101 when the message left, 0.3s ago
    expect(client.updateGlobalState(101, false, false, 'other', 0.3)).toEqual([]);
    expect(client.getGlobalPosition()).toBeCloseTo(101.3);
  });

  it('starts a new room from where the player is', () => {
    const { client } = setup();
    client.updatePlayer(321, true);
    expect(client.localState()).toBeNull();
    client.startRoom();
    expect(client.localState()).toEqual({ position: 321, paused: true });
  });

  it('does not apply slowdown right after rewinding with stale pre-rewind diff', () => {
    const { client, advance } = playingAt100();
    advance(1);
    client.updatePlayer(106, false);
    const commands = client.updateGlobalState(101, false, false, 'other', 0);
    expect(commands).toEqual([{ kind: 'seek', position: 101 }]);
    expect(client.getPlayerRate()).toBe(1);
  });

  it('resets 0.95x slowdown back to 1 on pause and on seek', () => {
    const pauseCase = playingAt100();
    pauseCase.advance(1);
    pauseCase.client.updatePlayer(103, false);
    expect(pauseCase.client.updateGlobalState(101, false, false, 'other', 0)).toEqual([
      { kind: 'rate', rate: SYNC_RULES.slowdownRate },
    ]);
    expect(pauseCase.client.updateGlobalState(101.9, true, false, 'other', 0)).toEqual([
      { kind: 'seek', position: 101.9 },
      { kind: 'rate', rate: 1 },
      { kind: 'paused', paused: true },
    ]);
    expect(pauseCase.client.getPlayerRate()).toBe(1);

    const seekCase = playingAt100();
    seekCase.advance(1);
    seekCase.client.updatePlayer(103, false);
    expect(seekCase.client.updateGlobalState(101, false, false, 'other', 0)).toEqual([
      { kind: 'rate', rate: SYNC_RULES.slowdownRate },
    ]);
    expect(seekCase.client.updateGlobalState(500, false, true, 'other', 0)).toEqual([
      { kind: 'seek', position: 500 },
      { kind: 'rate', rate: 1 },
    ]);
    expect(seekCase.client.getPlayerRate()).toBe(1);
  });
});
