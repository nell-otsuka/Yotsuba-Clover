import { describe, expect, it } from 'vitest';
import { SYNC_RULES } from '../services/syncplay/syncClient.js';
import { Simulation } from './helpers/syncplaySimulation.js';

const NEAR = { browser: 0.01, server: 0.03 };
const FAR = { browser: 0.08, server: 0.15 };

/** Two people in a room, both paused at `at`, the second one far away. */
function pairPausedAt(at: number) {
  const party = new Simulation();
  const nelly = party.join('Nelly', { position: at, playing: false }, NEAR);
  party.run(3);
  const peri = party.join('perihelie', { position: 0, playing: false }, FAR);
  party.run(3);
  return { party, nelly, peri };
}

describe('watch party simulation', () => {
  it('starts a new room where the first person is, not at 0:00', () => {
    const party = new Simulation();
    const nelly = party.join('Nelly', { position: 600, playing: false }, NEAR);
    party.run(5);
    expect(nelly.position).toBe(600);
    expect(nelly.seeks).toBe(0);
  });

  it('puts someone who joins on the room position', () => {
    const { nelly, peri } = pairPausedAt(600);
    expect(peri.position).toBeCloseTo(600, 1);
    expect(nelly.position).toBe(600);
    expect(peri.playing).toBe(false);
  });

  it('plays together for an hour without a single correction', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(5);
    expect(peri.playing).toBe(true);
    const seeksBefore = nelly.seeks + peri.seeks;
    for (let minute = 0; minute < 60; minute++) {
      party.run(60);
      expect(party.spread()).toBeLessThan(0.4);
      // The server must know where the videos really are, or it sends everyone back
      expect(Math.abs(party.roomPosition() - nelly.position)).toBeLessThan(1);
    }
    expect(nelly.seeks + peri.seeks).toBe(seeksBefore);
    expect(nelly.position).toBeGreaterThan(600 + 3600);
  });

  it('follows a pause and a play from either side, on the same frame', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(30);
    peri.pause();
    party.run(3);
    expect(nelly.playing).toBe(false);
    expect(party.spread()).toBeLessThan(0.05);
    nelly.play();
    party.run(3);
    expect(peri.playing).toBe(true);
    party.run(30);
    expect(party.spread()).toBeLessThan(0.4);
  });

  it('follows a jump from either side', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    peri.seek(3000);
    party.run(3);
    expect(nelly.position).toBeGreaterThan(3000);
    expect(party.spread()).toBeLessThan(0.4);
    nelly.seek(100);
    party.run(3);
    expect(peri.position).toBeLessThan(110);
    party.run(30);
    expect(party.spread()).toBeLessThan(0.4);
  });

  it('slows down whoever is ahead when someone falls behind, then returns to normal speed', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    peri.stall(2.5, false);
    party.run(5);
    expect(nelly.rateChanges).toEqual([SYNC_RULES.slowdownRate]);
    // 2.5s at 0.95x takes about 50s to win back
    party.run(70);
    expect(nelly.rateChanges).toEqual([SYNC_RULES.slowdownRate, 1]);
    expect(party.spread()).toBeLessThan(0.4);
    expect(nelly.seeks + peri.seeks).toBeLessThanOrEqual(2);
  });

  it('jumps whoever is ahead back when someone falls far behind, then evens out the rest slowly', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    const seeksBefore = nelly.seeks;
    peri.stall(8, false);
    party.run(10);
    expect(nelly.seeks).toBe(seeksBefore + 1);
    expect(party.spread()).toBeLessThan(SYNC_RULES.rewindThreshold);
    party.run(90);
    expect(party.spread()).toBeLessThan(0.4);
    expect(nelly.rate).toBe(1);
    expect(nelly.seeks).toBe(seeksBefore + 1);
  });

  it('settles when both act at the same moment', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    nelly.pause();
    peri.seek(900);
    party.run(5);
    expect(nelly.playing).toBe(peri.playing);
    expect(party.spread()).toBeLessThan(0.4);
    const seeks = nelly.seeks + peri.seeks;
    party.run(60);
    expect(nelly.seeks + peri.seeks).toBe(seeks);
  });

  describe('waiting for someone who is loading', () => {
    function playing() {
      const pair = pairPausedAt(600);
      pair.nelly.play();
      pair.party.run(20);
      return pair;
    }

    it('pauses the room until their video plays again, then everyone resumes together', () => {
      const { party, nelly, peri } = playing();
      peri.stall(6);
      party.run(2);
      expect(nelly.playing).toBe(false);
      expect(peri.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.05);
      expect(nelly.notices).toContain('Waiting for perihelie to load');
      party.run(6);
      expect(nelly.playing).toBe(true);
      expect(peri.playing).toBe(true);
      party.run(30);
      expect(party.spread()).toBeLessThan(0.4);
      expect(nelly.rateChanges).toEqual([]);
    });

    it('does not pause anyone for a short stall', () => {
      const { party, nelly, peri } = playing();
      peri.stall(0.6);
      party.run(30);
      expect(nelly.pauses + peri.pauses).toBe(0);
      expect(nelly.notices).not.toContain('Waiting for perihelie to load');
    });

    it('does not undo a pause someone makes in the meantime', () => {
      const { party, nelly, peri } = playing();
      peri.stall(6);
      party.run(2);
      nelly.play();
      party.run(1);
      nelly.pause();
      party.run(10);
      expect(nelly.playing).toBe(false);
      expect(peri.playing).toBe(false);
    });

    it('resumes only once everyone has loaded', () => {
      const { party, nelly, peri } = playing();
      peri.stall(5);
      nelly.stall(9);
      party.run(7);
      expect(peri.playing).toBe(false);
      expect(nelly.playing).toBe(false);
      party.run(4);
      expect(peri.playing).toBe(true);
      expect(nelly.playing).toBe(true);
      party.run(30);
      expect(party.spread()).toBeLessThan(0.4);
    });

    it('does not pause someone who is alone', () => {
      const party = new Simulation();
      const nelly = party.join('Nelly', { position: 600, playing: false }, NEAR);
      party.run(3);
      nelly.play();
      party.run(5);
      nelly.stall(4);
      party.run(10);
      expect(nelly.pauses).toBe(0);
      expect(nelly.playing).toBe(true);
    });
  });

  describe('room notices', () => {
    it('tells the others who joined and left, and nothing about a quiet join', () => {
      const { party, nelly, peri } = pairPausedAt(600);
      expect(nelly.notices).toEqual(['perihelie joined']);
      expect(peri.notices).toEqual([]);
      party.leave(peri);
      party.run(2);
      expect(nelly.notices).toEqual(['perihelie joined', 'perihelie left']);
    });

    it('shows everyone the same pause, resume and jump lines', () => {
      const { party, nelly, peri } = pairPausedAt(723.4);
      nelly.play();
      party.run(10);
      nelly.pause();
      party.run(2);
      peri.seek(2410);
      party.run(2);
      peri.play();
      party.run(2);
      const lines = [
        'Nelly resumed',
        'Nelly paused at 12:13',
        'perihelie jumped to 40:10',
        'perihelie resumed',
      ];
      expect(peri.notices).toEqual(lines);
      expect(nelly.notices).toEqual(['perihelie joined', ...lines]);
    });

    it('does not announce sync corrections', () => {
      const { party, nelly, peri } = pairPausedAt(600);
      nelly.play();
      party.run(20);
      peri.stall(8, false);
      party.run(60);
      expect(nelly.notices).toEqual(['perihelie joined', 'Nelly resumed']);
      expect(peri.notices).toEqual(['Nelly resumed']);
    });

    it('says who the room waits for, without calling it their pause', () => {
      const { party, nelly, peri } = pairPausedAt(600);
      nelly.play();
      party.run(20);
      peri.stall(5);
      party.run(10);
      expect(nelly.playing).toBe(true);
      expect(nelly.notices).toEqual([
        'perihelie joined',
        'Nelly resumed',
        'Waiting for perihelie to load',
      ]);
      expect(peri.notices).toEqual(['Nelly resumed', 'Waiting for perihelie to load']);
    });
  });

  describe('someone leaving', () => {
    it('pauses everyone left when it happens during playback', () => {
      const party = new Simulation();
      const nelly = party.join('Nelly', { position: 600, playing: false }, NEAR);
      party.run(3);
      const peri = party.join('perihelie', { position: 0, playing: false }, FAR);
      const ann = party.join('Ann', { position: 0, playing: false }, NEAR);
      party.run(3);
      nelly.play();
      party.run(20);
      party.leave(nelly);
      party.run(3);
      expect(peri.playing).toBe(false);
      expect(ann.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.4);
      expect(peri.notices.at(-1)).toMatch(/^Nelly left, paused at 10:[12]\d$/);
      expect(ann.notices.at(-1)).toMatch(/^Nelly left, paused at 10:[12]\d$/);
      // Each paused on their own, so nobody is told the other paused
      expect(peri.notices.filter((n) => n.includes('Ann paused'))).toEqual([]);
      party.run(30);
      expect(peri.playing).toBe(false);
    });

    it('just says so when the room is paused', () => {
      const { party, nelly, peri } = pairPausedAt(600);
      party.leave(peri);
      party.run(3);
      expect(nelly.notices.at(-1)).toBe('perihelie left');
      expect(nelly.pauses).toBe(0);
    });
  });

  describe('when someone is not ready', () => {
    function playing() {
      const room = pairPausedAt(600);
      room.nelly.play();
      room.party.run(10);
      return room;
    }

    it('pauses everyone, on the same frame', () => {
      const { party, nelly, peri } = playing();
      peri.session?.setReady(false);
      party.run(3);
      expect(peri.playing).toBe(false);
      expect(nelly.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.05);
      expect(nelly.notices.at(-1)).toMatch(/^perihelie isn't ready, paused at 10:\d\d$/);
      expect(peri.notices.at(-1)).toMatch(/^You aren't ready, paused at /);
      expect(nelly.notices.filter((text) => text.startsWith('perihelie paused'))).toEqual([]);
    });

    it('pauses again if the room is played anyway', () => {
      const { party, nelly, peri } = playing();
      peri.session?.setReady(false);
      party.run(3);
      nelly.play();
      party.run(3);
      expect(nelly.playing).toBe(false);
      expect(peri.playing).toBe(false);
    });

    it('pauses for someone who joins while not ready', () => {
      const { party, nelly } = playing();
      const sam = party.join('Sam', { position: 0, playing: false }, NEAR);
      sam.session?.setReady(false);
      party.run(5);
      expect(nelly.playing).toBe(false);
      expect(sam.playing).toBe(false);
    });

    it('plays again once everyone is ready', () => {
      const { party, nelly, peri } = playing();
      peri.session?.setReady(false);
      party.run(3);
      peri.session?.setReady(true);
      party.run(3);
      nelly.play();
      party.run(5);
      expect(nelly.playing).toBe(true);
      expect(peri.playing).toBe(true);
    });
  });

  it('passes an episode someone picks to the others in the room', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    const choice = { itemId: 'show', season: 1, episode: 3, label: 'Show - E3', chosen: true };
    nelly.session?.pick(choice);
    party.run(1);
    expect(peri.picks).toEqual([{ type: 'picked', username: 'Nelly', ...choice }]);
    expect(nelly.picks).toEqual([]);
  });
});
