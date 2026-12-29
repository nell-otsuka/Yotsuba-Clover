import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncplayPlayerBinding } from '../useSyncplay';
import {
  resolveSelfPeerReady,
  shouldDisconnectSyncplay,
  SyncplayPeerInfo,
  useSyncplay,
} from '../useSyncplay';
import { createUser } from './watchFixtures';

describe('useSyncplay helpers', () => {
  it('disconnects when signed out or when Syncplay is disabled', () => {
    expect(shouldDisconnectSyncplay(null)).toBe(true);
    expect(shouldDisconnectSyncplay(undefined)).toBe(true);
    expect(shouldDisconnectSyncplay({ syncplayEnabled: false })).toBe(true);
    expect(shouldDisconnectSyncplay({ syncplayEnabled: true })).toBe(false);
  });

  it('reads server-driven readiness only for the assigned username', () => {
    const peers: SyncplayPeerInfo[] = [
      { username: 'Mika', isReady: true },
      { username: 'Mika_2', isReady: false },
      { username: 'Alice', isReady: true },
    ];

    expect(resolveSelfPeerReady(peers, 'Mika_2')).toBe(false);
    expect(resolveSelfPeerReady(peers, '  mika_2  ')).toBe(false);
    expect(resolveSelfPeerReady(peers, 'Alice')).toBe(true);
    expect(resolveSelfPeerReady(peers, 'Missing')).toBeNull();
    expect(resolveSelfPeerReady(peers, '')).toBeNull();
    expect(resolveSelfPeerReady(peers, '   ')).toBeNull();

    const updated: SyncplayPeerInfo[] = [
      { username: 'Mika', isReady: false },
      { username: 'Mika_2', isReady: true },
    ];
    expect(resolveSelfPeerReady(updated, 'Mika_2')).toBe(true);
  });
});

describe('useSyncplay', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves nothing of a room behind after leaving it', () => {
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1;
      send = vi.fn();
      close = vi.fn();
    });
    const user = createUser();
    const { result } = renderHook(() => useSyncplay({ currentUser: user, notify: vi.fn() }));
    act(() => result.current.join({ server: 'sync.example.com:8999', name: 'Room', password: 'pw' }));
    act(() => result.current.pushSystem('Mika joined'));
    expect(result.current).toMatchObject({ needsPassword: true, roomName: 'Room' });
    act(() => result.current.reconnect());
    expect(result.current.isReturning).toBe(true);
    expect(result.current.messages).toHaveLength(1);

    act(() => result.current.leave());
    expect(result.current).toMatchObject({
      messages: [], isReturning: false, needsPassword: false, currentFileName: '', roomName: '',
    });
  });
});

describe('useSyncplay in a room', () => {
  const room = { server: 'sync.example.com:8999', name: 'Room' };

  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    sent: Record<string, unknown>[] = [];
    close = vi.fn();
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onerror?: () => void;
    onclose?: () => void;
    constructor() {
      sockets.push(this);
    }
    send(data: string) {
      this.sent.push(JSON.parse(data) as Record<string, unknown>);
    }
    say(message: Record<string, unknown>) {
      act(() => this.onmessage?.({ data: JSON.stringify(message) }));
    }
    ofType(type: string) {
      return this.sent.filter((message) => message.type === type);
    }
  }
  let sockets: FakeSocket[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    window.sessionStorage.clear();
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function createBinding(patch: Partial<SyncplayPlayerBinding> = {}): SyncplayPlayerBinding {
    return {
      fileName: 'Sample Show - S01E01',
      durationSec: 1440,
      getPlayer: () => ({ position: 42, paused: false }),
      onCommand: vi.fn(),
      watching: { itemId: 'show-1', season: 1, episode: 1, label: 'Sample Show - S01E01' },
      onPicked: vi.fn(),
      ...patch,
    };
  }

  function join(binding: SyncplayPlayerBinding | null = null) {
    const notify = vi.fn();
    const currentUser = createUser({ chatSound: false });
    const view = renderHook(() => useSyncplay({ currentUser, notify }));
    if (binding) act(() => view.result.current.bindPlayer(binding));
    act(() => view.result.current.join(room));
    act(() => sockets[0].onopen?.());
    return { ...view, notify, socket: sockets[0] };
  }

  function joined(binding: SyncplayPlayerBinding | null = null) {
    const opened = join(binding);
    opened.socket.say({ type: 'connected', username: 'Mika_2', room: 'Room' });
    return opened;
  }

  it('says who joins and what is playing', () => {
    const { result, socket } = join(createBinding());
    expect(socket.sent[0]).toMatchObject({
      type: 'join', isReturn: false, server: room.server, room: 'Room', username: 'Mika',
      fileName: 'Sample Show - S01E01', durationSec: 1440, position: 42, paused: false,
    });
    expect(result.current).toMatchObject({ connecting: true, connected: false });

    socket.say({ type: 'connected', username: 'Mika_2', room: 'Room' });
    expect(result.current).toMatchObject({ connecting: false, connected: true, assignedUsername: 'Mika_2' });
    expect(result.current.messages.map((m) => m.text)).toEqual(['Joined Room']);
    expect(socket.ofType('pick')).toEqual([expect.objectContaining({ itemId: 'show-1', episode: 1, chosen: false })]);
  });

  it('shows who is there, and takes over whether this person is ready', () => {
    const { result, socket } = joined();
    socket.say({ type: 'peers', peers: [{ username: 'Mika_2', isReady: true }, { username: 'Rin', isReady: false }] });
    expect(result.current.peers).toHaveLength(2);
    expect(result.current.isReady).toBe(true);
  });

  it('counts only what others write as unread', () => {
    const { result, socket } = joined();
    socket.say({ type: 'chat', username: 'Mika_2', message: 'hi' });
    expect(result.current.hasUnreadMessages).toBe(false);
    socket.say({ type: 'chat', username: 'Rin', message: 'hello' });
    expect(result.current.hasUnreadMessages).toBe(true);
    act(() => result.current.markMessagesSeen());
    expect(result.current.hasUnreadMessages).toBe(false);
  });

  it('answers a ping and ignores what it cannot read', () => {
    const { result, socket } = joined();
    socket.say({ type: 'ping', t: 7 });
    expect(socket.ofType('pong')).toEqual([{ type: 'pong', t: 7 }]);
    act(() => socket.onmessage?.({ data: '{broken' }));
    socket.say({ type: 'something-new' });
    expect(result.current.connected).toBe(true);
  });

  it('gives commands to the player and says which one it followed', () => {
    const binding = createBinding();
    const { socket } = joined(binding);
    socket.say({ type: 'command', seq: 3, seek: 100, paused: true });
    expect(binding.onCommand).toHaveBeenCalledWith({ seek: 100, paused: true, rate: undefined });
    act(() => vi.advanceTimersByTime(500));
    expect(socket.ofType('player')).toEqual([{ type: 'player', position: 42, paused: false, seq: 3 }]);
  });

  it('keeps commands and a pick for a player that opens later, once', () => {
    const { result, socket } = joined();
    socket.say({ type: 'command', seq: 1, seek: 100, paused: false });
    socket.say({ type: 'command', seq: 2, paused: true });
    socket.say({ type: 'picked', username: 'Rin', itemId: 'show-1', season: 1, episode: 3, label: 'Episode 3', chosen: true });
    const first = createBinding();
    act(() => result.current.bindPlayer(first));
    expect(first.onCommand).toHaveBeenCalledWith({ seek: 100, paused: true });
    expect(first.onPicked).toHaveBeenCalledWith({
      username: 'Rin', itemId: 'show-1', season: 1, episode: 3, label: 'Episode 3', chosen: true,
    });
    const second = createBinding();
    act(() => result.current.bindPlayer(second));
    expect(second.onCommand).not.toHaveBeenCalled();
    expect(second.onPicked).not.toHaveBeenCalled();
  });

  it('does not report the old position while the video still jumps', () => {
    const state = { position: 42, paused: false };
    const { result, socket } = joined(createBinding({ getPlayer: () => ({ ...state }) }));
    act(() => result.current.sendAction(600, false, true));
    act(() => vi.advanceTimersByTime(1000));
    expect(socket.ofType('player')).toEqual([]);
    state.position = 600;
    act(() => vi.advanceTimersByTime(500));
    expect(socket.ofType('player')).toHaveLength(1);
  });

  it('makes the room wait only for a long stall', () => {
    const { result, socket } = joined(createBinding());
    act(() => result.current.reportLoading(true));
    act(() => vi.advanceTimersByTime(900));
    act(() => result.current.reportLoading(false));
    act(() => vi.advanceTimersByTime(1000));
    expect([...socket.ofType('stalled'), ...socket.ofType('loaded')]).toEqual([]);

    act(() => result.current.reportLoading(true));
    act(() => vi.advanceTimersByTime(1000));
    expect(socket.ofType('stalled')).toEqual([{ type: 'stalled', position: 42 }]);
    act(() => result.current.reportLoading(false));
    expect(socket.ofType('loaded')).toHaveLength(1);
  });

  it('tells the server about a stall that goes on after a pause, and again when it plays', () => {
    const state = { position: 42, paused: false };
    const { result, socket } = joined(createBinding({ getPlayer: () => ({ ...state }) }));
    act(() => result.current.reportLoading(true));
    act(() => vi.advanceTimersByTime(500));
    state.paused = true;
    act(() => vi.advanceTimersByTime(600));
    // The room may have paused for someone else who is loading
    expect(socket.ofType('stalled')).toHaveLength(1);

    state.paused = false;
    act(() => result.current.reportLoading(true));
    act(() => vi.advanceTimersByTime(1000));
    expect(socket.ofType('stalled')).toHaveLength(2);
    act(() => result.current.reportLoading(false));
    expect(socket.ofType('loaded')).toHaveLength(1);
  });

  it('names the file of a player that opened while joining', () => {
    const { result, socket } = join();
    act(() => result.current.bindPlayer(createBinding()));
    expect(socket.ofType('file')).toEqual([]);
    socket.say({ type: 'connected', username: 'Mika_2', room: 'Room' });
    expect(socket.ofType('file')).toEqual([{ type: 'file', fileName: 'Sample Show - S01E01', durationSec: 1440 }]);
  });

  it('gives the speed of the room to a player that opens again', () => {
    const { result, socket } = joined(createBinding());
    socket.say({ type: 'command', seq: 1, rate: 0.95 });
    act(() => result.current.bindPlayer(null));
    const next = createBinding();
    act(() => result.current.bindPlayer(next));
    expect(next.onCommand).toHaveBeenCalledWith({ rate: 0.95 });
  });

  it('says once that joining failed, whoever ended it', () => {
    const cut = join();
    act(() => cut.socket.onclose?.());
    expect(cut.notify).toHaveBeenCalledTimes(1);
    expect(cut.notify).toHaveBeenCalledWith('Could Not Join Room', 'Yotsuba does not answer', 'warning');
    expect(cut.result.current.connecting).toBe(false);
    cut.unmount();

    sockets = [];
    const refused = join();
    refused.socket.say({ type: 'error', message: 'Wrong password' });
    act(() => refused.socket.onclose?.());
    expect(refused.notify).toHaveBeenCalledTimes(1);
    expect(refused.notify).toHaveBeenCalledWith('Could Not Join Room', 'Wrong password', 'warning');
  });

  it('goes back into a lost room by itself and keeps the chat', () => {
    const { result, socket } = joined();
    socket.say({ type: 'chat', username: 'Rin', message: 'hello' });
    act(() => socket.onclose?.());
    expect(result.current).toMatchObject({ connected: false, connecting: true, isReturning: true });
    act(() => vi.advanceTimersByTime(500));
    expect(sockets).toHaveLength(2);
    act(() => sockets[1].onopen?.());
    expect(sockets[1].sent[0]).toMatchObject({ type: 'join', isReturn: true, room: 'Room' });
    sockets[1].say({ type: 'connected', username: 'Mika_2', room: 'Room' });
    expect(result.current.connected).toBe(true);
    expect(result.current.messages.map((m) => m.text)).toEqual(['Joined Room', 'hello']);

    // The old connection may still say something
    socket.say({ type: 'chat', username: 'Rin', message: 'late' });
    act(() => socket.onclose?.());
    expect(result.current.connected).toBe(true);
    expect(result.current.messages).toHaveLength(2);
  });

  it('asks the person once a room stays lost', () => {
    const { result, notify, socket } = joined();
    act(() => socket.onclose?.());
    for (let i = 0; i < 40 && result.current.connecting; i += 1) {
      act(() => vi.advanceTimersByTime(15_000));
    }
    expect(result.current).toMatchObject({ connecting: false, canReconnect: true });
    expect(result.current.connectionError).not.toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('counts a silent connection as lost', () => {
    const { result } = joined();
    act(() => vi.advanceTimersByTime(9500));
    expect(result.current.connected).toBe(true);
    act(() => vi.advanceTimersByTime(1500));
    expect(result.current.isReturning).toBe(true);
  });

  it('says why a room could not be joined, without trying again', () => {
    const { result, notify, socket } = join();
    socket.say({ type: 'error', message: 'Wrong password' });
    expect(notify).toHaveBeenCalledWith('Could Not Join Room', 'Wrong password', 'warning');
    act(() => socket.onclose?.());
    act(() => vi.advanceTimersByTime(20_000));
    expect(result.current).toMatchObject({ connected: false, connecting: false });
    expect(sockets).toHaveLength(1);
  });
});
