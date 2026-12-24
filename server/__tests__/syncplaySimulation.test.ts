import { describe, expect, it } from 'vitest';
import { SYNC_RULES } from '../services/syncplay/syncClient.js';
import { Simulation } from './helpers/syncplaySimulation.js';

const NEAR = { browser: 0.01, server: 0.03 };
const FAR = { browser: 0.08, server: 0.15 };

/** Two people in a room, both paused at `at`, the second one far away. */
function pairPausedAt(at: number) {
  const party = new Simulation();
  const mika = party.join('Mika', { position: at, playing: false }, NEAR);
  party.run(3);
  const haru = party.join('haru', { position: 0, playing: false }, FAR);
  party.run(3);
  return { party, mika, haru };
}

describe('watch party simulation', () => {
  it('starts a new room where the first person is, not at 0:00', () => {
    const party = new Simulation();
    const mika = party.join('Mika', { position: 600, playing: false }, NEAR);
    party.run(5);
    expect(mika.position).toBe(600);
    expect(mika.seeks).toBe(0);
  });

  it('puts someone who joins on the room position', () => {
    const { mika, haru } = pairPausedAt(600);
    expect(haru.position).toBeCloseTo(600, 1);
    expect(mika.position).toBe(600);
    expect(haru.playing).toBe(false);
  });

  it('plays together for an hour without a single correction', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(5);
    expect(haru.playing).toBe(true);
    const seeksBefore = mika.seeks + haru.seeks;
    for (let minute = 0; minute < 60; minute++) {
      party.run(60);
      expect(party.spread()).toBeLessThan(0.4);
      // The server must know where the videos really are, or it sends everyone back
      expect(Math.abs(party.roomPosition() - mika.position)).toBeLessThan(1);
    }
    expect(mika.seeks + haru.seeks).toBe(seeksBefore);
    expect(mika.position).toBeGreaterThan(600 + 3600);
  });

  it('follows a pause and a play from either side, on the same frame', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(30);
    haru.pause();
    party.run(3);
    expect(mika.playing).toBe(false);
    expect(party.spread()).toBeLessThan(0.05);
    mika.play();
    party.run(3);
    expect(haru.playing).toBe(true);
    party.run(30);
    expect(party.spread()).toBeLessThan(0.4);
  });

  it('follows a jump from either side', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(20);
    haru.seek(3000);
    party.run(3);
    expect(mika.position).toBeGreaterThan(3000);
    expect(party.spread()).toBeLessThan(0.4);
    mika.seek(100);
    party.run(3);
    expect(haru.position).toBeLessThan(110);
    party.run(30);
    expect(party.spread()).toBeLessThan(0.4);
  });

  it('slows down whoever is ahead when someone falls behind, then returns to normal speed', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(20);
    haru.stall(2.5, false);
    party.run(5);
    expect(mika.rateChanges).toEqual([SYNC_RULES.slowdownRate]);
    // 2.5s at 0.95x takes about 50s to win back
    party.run(70);
    expect(mika.rateChanges).toEqual([SYNC_RULES.slowdownRate, 1]);
    expect(party.spread()).toBeLessThan(0.4);
    expect(mika.seeks + haru.seeks).toBeLessThanOrEqual(2);
  });

  it('jumps whoever is ahead back when someone falls far behind, then evens out the rest slowly', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(20);
    const seeksBefore = mika.seeks;
    haru.stall(8, false);
    party.run(10);
    expect(mika.seeks).toBe(seeksBefore + 1);
    expect(party.spread()).toBeLessThan(SYNC_RULES.rewindThreshold);
    party.run(90);
    expect(party.spread()).toBeLessThan(0.4);
    expect(mika.rate).toBe(1);
    expect(mika.seeks).toBe(seeksBefore + 1);
  });

  it('settles when both act at the same moment', () => {
    const { party, mika, haru } = pairPausedAt(600);
    mika.play();
    party.run(20);
    mika.pause();
    haru.seek(900);
    party.run(5);
    expect(mika.playing).toBe(haru.playing);
    expect(party.spread()).toBeLessThan(0.4);
    const seeks = mika.seeks + haru.seeks;
    party.run(60);
    expect(mika.seeks + haru.seeks).toBe(seeks);
  });

  describe('waiting for someone who is loading', () => {
    function playing() {
      const pair = pairPausedAt(600);
      pair.mika.play();
      pair.party.run(20);
      return pair;
    }

    it('pauses the room until their video plays again, then everyone resumes together', () => {
      const { party, mika, haru } = playing();
      haru.stall(6);
      party.run(2);
      expect(mika.playing).toBe(false);
      expect(haru.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.05);
      expect(mika.notices).toContain('Waiting for haru to load');
      party.run(6);
      expect(mika.playing).toBe(true);
      expect(haru.playing).toBe(true);
      party.run(30);
      expect(party.spread()).toBeLessThan(0.4);
      expect(mika.rateChanges).toEqual([]);
    });

    it('does not pause anyone for a short stall', () => {
      const { party, mika, haru } = playing();
      haru.stall(0.6);
      party.run(30);
      expect(mika.pauses + haru.pauses).toBe(0);
      expect(mika.notices).not.toContain('Waiting for haru to load');
    });

    it('does not undo a pause someone makes in the meantime', () => {
      const { party, mika, haru } = playing();
      haru.stall(6);
      party.run(2);
      mika.play();
      party.run(1);
      mika.pause();
      party.run(10);
      expect(mika.playing).toBe(false);
      expect(haru.playing).toBe(false);
    });

    it('resumes only once everyone has loaded', () => {
      const { party, mika, haru } = playing();
      haru.stall(5);
      mika.stall(9);
      party.run(7);
      expect(haru.playing).toBe(false);
      expect(mika.playing).toBe(false);
      party.run(4);
      expect(haru.playing).toBe(true);
      expect(mika.playing).toBe(true);
      party.run(30);
      expect(party.spread()).toBeLessThan(0.4);
    });

    it('does not pause someone who is alone', () => {
      const party = new Simulation();
      const mika = party.join('Mika', { position: 600, playing: false }, NEAR);
      party.run(3);
      mika.play();
      party.run(5);
      mika.stall(4);
      party.run(10);
      expect(mika.pauses).toBe(0);
      expect(mika.playing).toBe(true);
    });
  });

  describe('room notices', () => {
    it('tells the others who joined and left, and nothing about a quiet join', () => {
      const { party, mika, haru } = pairPausedAt(600);
      expect(mika.notices).toEqual(['haru joined']);
      expect(haru.notices).toEqual([]);
      party.leave(haru);
      party.run(2);
      expect(mika.notices).toEqual(['haru joined', 'haru left']);
    });

    it('shows everyone the same pause, resume and jump lines', () => {
      const { party, mika, haru } = pairPausedAt(723.4);
      mika.play();
      party.run(10);
      mika.pause();
      party.run(2);
      haru.seek(2410);
      party.run(2);
      haru.play();
      party.run(2);
      const lines = [
        'Mika resumed',
        'Mika paused at 12:13',
        'haru jumped to 40:10',
        'haru resumed',
      ];
      expect(haru.notices).toEqual(lines);
      expect(mika.notices).toEqual(['haru joined', ...lines]);
    });

    it('does not announce sync corrections', () => {
      const { party, mika, haru } = pairPausedAt(600);
      mika.play();
      party.run(20);
      haru.stall(8, false);
      party.run(60);
      expect(mika.notices).toEqual(['haru joined', 'Mika resumed']);
      expect(haru.notices).toEqual(['Mika resumed']);
    });

    it('says who the room waits for, without calling it their pause', () => {
      const { party, mika, haru } = pairPausedAt(600);
      mika.play();
      party.run(20);
      haru.stall(5);
      party.run(10);
      expect(mika.playing).toBe(true);
      expect(mika.notices).toEqual([
        'haru joined',
        'Mika resumed',
        'Waiting for haru to load',
      ]);
      expect(haru.notices).toEqual(['Mika resumed', 'Waiting for haru to load']);
    });
  });

  describe('someone leaving', () => {
    it('pauses everyone left when it happens during playback', () => {
      const party = new Simulation();
      const mika = party.join('Mika', { position: 600, playing: false }, NEAR);
      party.run(3);
      const haru = party.join('haru', { position: 0, playing: false }, FAR);
      const ann = party.join('Ann', { position: 0, playing: false }, NEAR);
      party.run(3);
      mika.play();
      party.run(20);
      party.leave(mika);
      party.run(3);
      expect(haru.playing).toBe(false);
      expect(ann.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.4);
      expect(haru.notices.at(-1)).toMatch(/^Mika left, paused at 10:[12]\d$/);
      expect(ann.notices.at(-1)).toMatch(/^Mika left, paused at 10:[12]\d$/);
      // Each paused on their own, so nobody is told the other paused
      expect(haru.notices.filter((n) => n.includes('Ann paused'))).toEqual([]);
      party.run(30);
      expect(haru.playing).toBe(false);
    });

    it('just says so when the room is paused', () => {
      const { party, mika, haru } = pairPausedAt(600);
      party.leave(haru);
      party.run(3);
      expect(mika.notices.at(-1)).toBe('haru left');
      expect(mika.pauses).toBe(0);
    });
  });

  describe('when someone is not ready', () => {
    function playing() {
      const room = pairPausedAt(600);
      room.mika.play();
      room.party.run(10);
      return room;
    }

    it('pauses everyone, on the same frame', () => {
      const { party, mika, haru } = playing();
      haru.session?.setReady(false);
      party.run(3);
      expect(haru.playing).toBe(false);
      expect(mika.playing).toBe(false);
      expect(party.spread()).toBeLessThan(0.05);
      expect(mika.notices.at(-1)).toMatch(/^haru isn't ready, paused at 10:\d\d$/);
      expect(haru.notices.at(-1)).toMatch(/^You aren't ready, paused at /);
      expect(mika.notices.filter((text) => text.startsWith('haru paused'))).toEqual([]);
    });

    it('pauses again if the room is played anyway', () => {
      const { party, mika, haru } = playing();
      haru.session?.setReady(false);
      party.run(3);
      mika.play();
      party.run(3);
      expect(mika.playing).toBe(false);
      expect(haru.playing).toBe(false);
    });

    it('pauses for someone who joins while not ready', () => {
      const { party, mika } = playing();
      const sam = party.join('Sam', { position: 0, playing: false }, NEAR);
      sam.session?.setReady(false);
      party.run(5);
      expect(mika.playing).toBe(false);
      expect(sam.playing).toBe(false);
    });

    it('plays again once everyone is ready', () => {
      const { party, mika, haru } = playing();
      haru.session?.setReady(false);
      party.run(3);
      haru.session?.setReady(true);
      party.run(3);
      mika.play();
      party.run(5);
      expect(mika.playing).toBe(true);
      expect(haru.playing).toBe(true);
    });
  });

  it('passes an episode someone picks to the others in the room', () => {
    const { party, mika, haru } = pairPausedAt(600);
    const choice = { itemId: 'show', season: 1, episode: 3, label: 'Show - E3', chosen: true };
    mika.session?.pick(choice);
    party.run(1);
    expect(haru.picks).toEqual([{ type: 'picked', username: 'Mika', ...choice }]);
    expect(mika.picks).toEqual([]);
  });
});
