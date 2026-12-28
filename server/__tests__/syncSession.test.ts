import { describe, expect, it } from 'vitest';
import { MemberIdentity, PartyBoard } from '../services/syncplay/partyBoard.js';
import { SyncSession } from '../services/syncplay/syncSession.js';

type Message = Record<string, unknown>;

/** A session for "me" at 100s, paused, with a hand-moved clock and recorded messages. */
function setup(options: { board?: PartyBoard; identity?: () => MemberIdentity; isReturn?: boolean } = {}) {
  let time = 1000;
  const toServer: Message[] = [];
  const toBrowser: Message[] = [];
  const board = options.board ?? new PartyBoard();
  const session: SyncSession = new SyncSession(
    {
      username: 'me',
      room: 'Room',
      fileName: 'Movie',
      durationSec: 7200,
      isReady: true,
      position: 100,
      paused: true,
      isReturn: options.isReturn,
    },
    {
      toServer: (m) => toServer.push(m),
      toBrowser: (m) => toBrowser.push(m),
      joinParty: (member): ReturnType<PartyBoard['join']> =>
        board.join(
          { name: session.settings.room, server: 's:1' },
          options.identity ? { ...member, identity: options.identity } : member,
        ),
    },
    () => time,
  );
  const state = (playstate: Message, extra: Message = {}) =>
    session.handleServerMessage({ State: { playstate, ...extra } });
  return {
    session,
    board,
    toServer,
    toBrowser,
    state,
    advance: (seconds: number) => {
      time += seconds;
    },
    lastState: () => [...toServer].reverse().find((m) => m.State)?.State as Message,
    commands: () => toBrowser.filter((m) => m.type === 'command'),
  };
}

/** Joined a room where "other" is already watching. */
function joinedWithOther(options: { isReturn?: boolean } = {}) {
  const s = setup(options);
  s.session.handleServerMessage({ Hello: { username: 'me', room: { name: 'Room' } } });
  s.session.handleServerMessage({
    List: { Room: { me: { isReady: true }, other: { isReady: true } } },
  });
  return s;
}

describe('SyncSession', () => {
  it('sends standard Syncplay Hello handshake fields for peer compatibility', () => {
    const s = setup();
    expect(s.session.hello()).toEqual({
      Hello: {
        username: 'me',
        room: { name: 'Room' },
        version: '1.2.255',
        realversion: '1.7.3',
        features: {
          sharedPlaylists: false,
          chat: true,
          featureList: true,
          readiness: true,
          managedRooms: false,
          persistentRooms: false,
          uiMode: 'GUI',
        },
      },
    });
  });

  it('goes on where you were when everyone lost the room and a new one starts at 0:00', () => {
    const fresh = { position: 0, paused: true, doSeek: false, setBy: null };
    const back = joinedWithOther({ isReturn: true });
    back.state(fresh);
    expect(back.lastState().playstate).toMatchObject({ position: 100, paused: true, doSeek: true });
    expect(back.commands()).toEqual([]);

    // Someone who joins for the first time still goes where the room is
    const first = joinedWithOther();
    first.state(fresh);
    expect(first.commands()).toMatchObject([{ seek: 0, paused: true }]);

    // So does someone who comes back to a room that others kept going
    const kept = joinedWithOther({ isReturn: true });
    kept.state({ position: 0, paused: true, doSeek: false, setBy: 'other' });
    expect(kept.commands()).toMatchObject([{ seek: 0, paused: true }]);
  });

  it('writes your own play, pause and jump in your chat too', () => {
    const s = joinedWithOther();
    s.session.handleServerMessage({ State: { playstate: { position: 100, paused: true } } });
    const lines = () => s.toBrowser.filter((m) => m.type === 'system').map((m) => m.text);
    const before = lines().length;
    s.session.playerAction(100, false, false);
    s.session.playerAction(100, false, true);
    s.session.playerAction(125, true, false);
    expect(lines().slice(before)).toEqual([
      expect.stringMatching(/ resumed$/),
      expect.stringMatching(/ jumped to 1:40$/),
      expect.stringMatching(/ paused at 2:05$/),
    ]);
  });

  describe("when a program's first file restarts the room", () => {
    const set = (s: ReturnType<typeof setup>, message: Message) =>
      s.session.handleServerMessage({ Set: message });
    const playlist = (s: ReturnType<typeof setup>, files: string[]) =>
      set(s, { playlistChange: { user: 'sam', files } });
    const drift = { position: 1.5, paused: false, doSeek: false, setBy: 'sam' };
    const restart = { position: 0, paused: true, doSeek: false, setBy: 'sam' };

    function programJoinsAt500(paused: boolean) {
      const s = joinedWithOther();
      playlist(s, []);
      s.state({ position: 500, paused, doSeek: false, setBy: 'other' });
      s.state({ position: 500, paused, doSeek: false, setBy: 'other' });
      set(s, {
        user: { sam: { event: { joined: true, features: { sharedPlaylists: true } } } },
      });
      return s;
    }

    it.each([false, true])('sends the room back to where it was (paused: %s)', (paused) => {
      const s = programJoinsAt500(paused);
      const before = s.commands().length;
      s.state(drift);
      playlist(s, ['movie.mkv']);
      s.state(restart);
      expect(s.commands()).toHaveLength(before);
      expect(s.lastState()).toMatchObject({
        playstate: { position: 500, paused, doSeek: true },
      });
    });

    it('lets someone else jump to the start on purpose', () => {
      const s = programJoinsAt500(true);
      s.state({ position: 0, paused: true, doSeek: true, setBy: 'other' });
      expect(s.commands().at(-1)).toMatchObject({ seek: 0 });
    });

    it('follows the program again once its first file has settled', () => {
      const s = programJoinsAt500(false);
      playlist(s, ['movie.mkv']);
      s.advance(20);
      s.state(restart);
      expect(s.commands().at(-1)).toMatchObject({ paused: true });
    });
  });

  it('waits for the member list before following the room', () => {
    const s = setup();
    s.state(
      { position: 0, paused: true, doSeek: true, setBy: null },
      { ignoringOnTheFly: { server: 1 } },
    );
    expect(s.commands()).toEqual([]);
    // The handshake is answered, without a position since we do not follow the room yet
    expect(s.lastState()).toMatchObject({ ignoringOnTheFly: { server: 1 } });
    expect(s.lastState().playstate).toBeUndefined();
  });

  it('alone in a new room, makes the room start where the player is', () => {
    const s = setup();
    s.session.handleServerMessage({ Hello: { username: 'me', room: { name: 'Room' } } });
    s.session.handleServerMessage({ List: { Room: { me: { isReady: true } } } });
    expect(s.lastState()).toMatchObject({
      playstate: { position: 100, paused: true, doSeek: true },
      ignoringOnTheFly: { client: 1 },
    });
    expect(s.commands()).toEqual([]);
  });

  it('with others in the room, follows the room', () => {
    const s = joinedWithOther();
    s.state({ position: 500, paused: false, doSeek: false, setBy: 'other' });
    expect(s.commands()).toMatchObject([{ seek: 500, paused: false }]);
  });

  it('ignores room states sent before our own action was handled', () => {
    const s = joinedWithOther();
    s.state({ position: 100, paused: true, doSeek: false, setBy: 'other' });
    s.session.playerAction(100, false, false);
    expect(s.lastState()).toMatchObject({
      playstate: { paused: false },
      ignoringOnTheFly: { client: 1 },
    });
    const before = s.commands().length;
    // Still the old paused state: it must not pause us again
    s.state({ position: 100, paused: true, doSeek: false, setBy: 'other' });
    expect(s.commands().length).toBe(before);
    expect(s.lastState().playstate).toBeUndefined();
    // The server confirms our action, and states are followed again
    s.state(
      { position: 100, paused: false, doSeek: false, setBy: 'me' },
      { ignoringOnTheFly: { client: 1 } },
    );
    s.advance(1);
    s.state({ position: 101, paused: true, doSeek: false, setBy: 'other' });
    expect(s.commands().at(-1)).toMatchObject({ paused: true });
  });

  it('reports the real position on every heartbeat', () => {
    const s = joinedWithOther();
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'other' });
    s.session.playerReport(100, false, 1);
    s.advance(4);
    s.state({ position: 104, paused: false, doSeek: false, setBy: 'other' });
    expect((s.lastState().playstate as Message).position).toBeCloseTo(104);
  });

  it('skips player reports sent before the last command arrived', () => {
    const s = joinedWithOther();
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'other' });
    s.session.playerReport(100, false, 1);
    s.state({ position: 900, paused: false, doSeek: true, setBy: 'other' });
    // The player had not jumped yet when it sent this
    s.session.playerReport(101, false, 1);
    s.advance(1);
    s.state({ position: 901, paused: false, doSeek: false, setBy: 'other' });
    expect(s.commands().length).toBe(2);
    expect((s.lastState().playstate as Message).position).toBeCloseTo(901);
  });

  it('accounts for the browser being far away', () => {
    const s = joinedWithOther();
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'other' });
    s.session.pingBrowser();
    s.advance(0.4);
    s.session.pongFromBrowser(1000);
    // A playing player has moved on by half a round trip when its report arrives
    s.session.playerReport(100, false, 1);
    s.state({ position: 100.2, paused: false, doSeek: false, setBy: 'other' });
    expect((s.lastState().playstate as Message).position).toBeCloseTo(100.2);
    // And a jump lands where the room will be when the command arrives
    s.state({ position: 700, paused: false, doSeek: true, setBy: 'other' });
    expect(s.commands().at(-1)).toMatchObject({ seek: 700.2 });
  });

  it('lists only the people in its own room', () => {
    const s = joinedWithOther();
    s.session.handleServerMessage({
      Set: { user: { stranger: { room: { name: 'Elsewhere' }, event: { joined: true } } } },
    });
    s.session.handleServerMessage({ Set: { user: { other: { room: { name: 'Elsewhere' } } } } });
    const peers = s.toBrowser.filter((m) => m.type === 'peers').at(-1)?.peers as {
      username: string;
    }[];
    expect(peers.map((p) => p.username)).toEqual(['me']);
  });

  it('sends an MD5-hashed password in Hello only when provided', () => {
    const plain = setup();
    expect((plain.session.hello().Hello as Message).password).toBeUndefined();

    const authed = new SyncSession(
      {
        username: 'me',
        room: 'Secret Room',
        password: 'secret',
        fileName: 'Movie',
        durationSec: 3600,
        isReady: true,
        position: 0,
        paused: true,
      },
      {
        toServer: () => undefined,
        toBrowser: () => undefined,
        joinParty: (member) => new PartyBoard().join({ name: 'Secret Room', server: 's:1' }, member),
      },
      () => 1000,
    );
    expect((authed.hello().Hello as Message).password).toBe('5ebe2294ecd0e0f08eab7690d2a6ee69');
  });

  it('surfaces clear password errors from the Syncplay server', () => {
    const s = setup();
    s.session.handleServerMessage({ Error: { message: 'Wrong password supplied' } });
    s.session.handleServerMessage({ Error: { message: 'Password required' } });
    const errors = s.toBrowser.filter((m) => m.type === 'error').map((m) => m.message);
    expect(errors).toEqual(['Wrong server password', 'This server requires a password']);
  });

  it('immediately syncs a newly opened file to the room playstate', () => {
    const s = joinedWithOther();
    s.state({ position: 420, paused: false, doSeek: false, setBy: 'other' });
    s.advance(10);
    const before = s.commands().length;
    s.session.setFile('Twin Peaks - S01E01', 3600);
    const added = s.commands().slice(before);
    expect(added).toEqual([
      expect.objectContaining({ seek: 430, paused: false }),
    ]);
  });

  it('sends playstate on back-to-back player actions while clientIgnoringOnTheFly is active', () => {
    const s = joinedWithOther();
    s.state({ position: 0, paused: false, doSeek: false, setBy: 'other' });

    // First action (e.g. episode switch to 0:00) sets clientIgnoringOnTheFly = 1
    s.session.playerAction(0, false, true);
    expect(s.lastState().playstate).toEqual({ position: 0, paused: false, doSeek: true });
    expect(s.lastState().ignoringOnTheFly).toEqual({ client: 1 });

    // Immediate second action (e.g. Skip Opening to 1:27) before server echoes back
    s.session.playerAction(87, false, true);
    expect(s.lastState().playstate).toEqual({ position: 87, paused: false, doSeek: true });
    expect(s.lastState().ignoringOnTheFly).toEqual({ client: 2 });
  });

  it('does not seek back to stale globalPosition when setFile only updates durationSec', () => {
    const s = joinedWithOther();
    s.state({ position: 0, paused: false, doSeek: false, setBy: 'other' });

    const before = s.commands().length;
    // Same fileName ('Movie' from setup), only durationSec refined after metadata load
    s.session.setFile('Movie', 7198);
    expect(s.commands().slice(before)).toEqual([]);
  });

  it('ignores stale playerReport while a seek action is still in flight', () => {
    const s = joinedWithOther();
    s.state({ position: 0, paused: false, doSeek: false, setBy: 'other' });

    // User skips to 87s
    s.session.playerAction(87, false, true);
    // Browser interval fires before <video> finishes seeking, reporting stale 0s
    s.session.playerReport(0, false, 1);

    // Server acknowledges the seek with position 87 and clears clientIgnoringOnTheFly
    s.state(
      { position: 87, paused: false, doSeek: true, setBy: 'me' },
      { ignoringOnTheFly: { client: 1 } }
    );
    // Next regular server heartbeat: our reply should report 87, not the stale 0
    s.state({ position: 87, paused: false, doSeek: false, setBy: 'me' });
    expect(s.lastState().playstate).toEqual(expect.objectContaining({ position: 87, paused: false }));
  });

  it('ignores null or malformed Set.user entries without crashing', () => {
    const s = joinedWithOther();
    expect(() =>
      s.session.handleServerMessage({
        Set: {
          user: {
            alice: null,
            bob: 'invalid',
            carol: [],
            other: { room: null, event: null, file: null },
          },
          ready: null,
          playlistChange: { files: 'not-an-array' },
        },
      }),
    ).not.toThrow();
  });

  it('bounds sharedPlaylists restart protection on join instead of waiting forever', () => {
    const s = joinedWithOther();
    s.session.handleServerMessage({ Set: { playlistChange: { user: 'sam', files: [] } } });
    s.state({ position: 500, paused: false, doSeek: false, setBy: 'other' });
    s.session.handleServerMessage({
      Set: { user: { sam: { event: { joined: true, features: { sharedPlaylists: true } } } } },
    });

    // Within 10s: restart state at 0 is refused
    s.advance(5);
    const before = s.commands().length;
    s.state({ position: 0, paused: true, doSeek: false, setBy: 'sam' });
    expect(s.commands()).toHaveLength(before);

    // After 10s without playlist update: protection expires and normal sync resumes
    s.advance(6);
    s.state(
      { position: 0, paused: true, doSeek: false, setBy: 'sam' },
      { ignoringOnTheFly: { client: 1 } },
    );
    expect(s.commands().at(-1)).toMatchObject({ paused: true });
  });

  it('does not join PartyBoard until Hello assigns username and room', () => {
    const board = new PartyBoard();
    const s = setup({
      board,
      identity: () => ({ avatarUrl: '/api/users/avatar/u1', chatColor: '#f472b6', inApp: true }),
    });
    expect(board.list()).toEqual([]);

    s.session.handleServerMessage({ Hello: { username: 'me_2', room: { name: 'AssignedRoom' } } });
    const parties = board.list();
    expect(parties).toHaveLength(1);
    expect(parties[0].name).toBe('AssignedRoom');
    expect(parties[0].people).toEqual(['me_2']);
  });

  it('does not seek follower to old episode position on setFile after picked arrives first', () => {
    const board = new PartyBoard();
    const s = setup({ board });
    s.session.handleServerMessage({ Hello: { username: 'me', room: { name: 'Room' } } });
    s.session.handleServerMessage({
      List: { Room: { me: { isReady: true }, other: { isReady: true } } },
    });
    s.state({ position: 1400, paused: false, doSeek: false, setBy: 'other' });

    const other = board.join(
      { name: 'Room', server: 's:1' },
      {
        username: () => 'other',
        status: () => ({ position: 0, paused: false, people: ['me', 'other'] }),
        onEvent: () => undefined,
      },
    );
    other.pick({ itemId: 'show', season: 1, episode: 2, label: 'Show - E2', chosen: true });

    const before = s.commands().length;
    s.session.setFile('Show - S01E02', 1440);
    expect(s.commands().slice(before)).toEqual([]);
  });

  it('still seeks late joiner to room position on setFile after PartyBoard join reply', () => {
    const board = new PartyBoard();
    const other = board.join(
      { name: 'Room', server: 's:1' },
      {
        username: () => 'other',
        status: () => ({ position: 720, paused: false, people: ['other'] }),
        onEvent: () => undefined,
      },
    );
    other.pick({ itemId: 'show', season: 1, episode: 4, label: 'Show - E4', chosen: true });

    const s = setup({ board });
    s.session.handleServerMessage({ Hello: { username: 'me', room: { name: 'Room' } } });
    s.session.handleServerMessage({
      List: { Room: { me: { isReady: true }, other: { isReady: true } } },
    });
    s.state({ position: 720, paused: false, doSeek: false, setBy: 'other' });
    s.session.pick({ itemId: 'show', season: 1, episode: 1, label: 'Show - E1', chosen: false });

    const before = s.commands().length;
    s.session.setFile('Show - S01E04', 1440);
    expect(s.commands().slice(before)).toEqual([expect.objectContaining({ seek: 720, paused: false })]);
  });

  it('clears loadingPeers and resumeExpectedFrom when a stalled peer leaves', () => {
    const board = new PartyBoard();
    const s = setup({ board });
    s.session.handleServerMessage({ Hello: { username: 'me', room: { name: 'Room' } } });
    s.session.handleServerMessage({
      List: { Room: { me: { isReady: true }, other: { isReady: true } } },
    });
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'other' });

    const other = board.join(
      { name: 'Room', server: 's:1' },
      {
        username: () => 'other',
        status: () => ({ position: 100, paused: true, people: ['me', 'other'] }),
        onEvent: () => undefined,
      },
    );
    other.setWaiting(true);
    s.state({ position: 100, paused: true, doSeek: false, setBy: 'other' });

    // Stalled peer disconnects: PartyBoard fires waiting=false, Syncplay fires left
    other.leave();
    s.session.handleServerMessage({
      Set: { user: { other: { event: { left: true } } } },
    });

    // Later resume by a third peer must still be announced (resumeExpectedFrom was cleared)
    s.session.handleServerMessage({
      Set: { user: { third: { event: { joined: true } } } },
    });
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'third' });
    const notices = s.toBrowser.filter((m) => m.type === 'system').map((m) => m.text);
    expect(notices).toContain('other left');
    expect(notices).toContain('third resumed');
  });

  it('syncs server-reported readiness for self in handleList and handleSet', () => {
    const s = setup();
    s.session.handleServerMessage({ Hello: { username: 'me_2', room: { name: 'Room' } } });
    expect(s.session.settings.isReady).toBe(true);

    // Other user and original name must not alter our readiness
    s.session.handleServerMessage({
      List: {
        Room: {
          me: { isReady: false },
          me_2: { isReady: false },
          other: { isReady: true },
        },
      },
    });
    expect(s.session.settings.isReady).toBe(false);

    // Missing or non-boolean isReady in List leaves settings.isReady unchanged
    s.session.handleServerMessage({
      List: {
        Room: {
          me_2: {},
          other: { isReady: true },
        },
      },
    });
    expect(s.session.settings.isReady).toBe(false);

    // Server Set.ready updates self readiness (and ignores other users and missing boolean)
    s.session.handleServerMessage({ Set: { ready: { username: 'other', isReady: true } } });
    expect(s.session.settings.isReady).toBe(false);
    s.session.handleServerMessage({ Set: { ready: { username: 'me_2', isReady: true } } });
    expect(s.session.settings.isReady).toBe(true);
    s.session.handleServerMessage({ Set: { ready: { username: 'me_2' } } });
    expect(s.session.settings.isReady).toBe(true);
    s.session.handleServerMessage({ Set: { ready: { username: 'me', isReady: false } } });
    expect(s.session.settings.isReady).toBe(true);
  });

  it('pauses playback when the server resets self readiness to false while playing', () => {
    const s = joinedWithOther();
    s.state({ position: 100, paused: false, doSeek: false, setBy: 'other' });
    s.session.playerReport(100, false, 1);

    const beforeCommands = s.commands().length;
    s.session.handleServerMessage({ Set: { ready: { username: 'me', isReady: false } } });
    expect(s.session.settings.isReady).toBe(false);
    expect(s.commands().slice(beforeCommands)).toEqual([
      expect.objectContaining({ paused: true }),
    ]);
    const notices = s.toBrowser.filter((m) => m.type === 'system').map((m) => m.text);
    expect(notices.at(-1)).toMatch(/^You aren't ready, paused at /);
  });
});
