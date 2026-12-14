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

  it('slows down whoever is ahead after a short stall, then returns to normal speed', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    peri.stall(2.5);
    party.run(5);
    expect(nelly.rateChanges).toEqual([SYNC_RULES.slowdownRate]);
    // 2.5s at 0.95x takes about 50s to win back
    party.run(70);
    expect(nelly.rateChanges).toEqual([SYNC_RULES.slowdownRate, 1]);
    expect(party.spread()).toBeLessThan(0.4);
    expect(nelly.seeks + peri.seeks).toBeLessThanOrEqual(2);
  });

  it('jumps whoever is ahead back after a long stall, then evens out the rest slowly', () => {
    const { party, nelly, peri } = pairPausedAt(600);
    nelly.play();
    party.run(20);
    const seeksBefore = nelly.seeks;
    peri.stall(8);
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
});
