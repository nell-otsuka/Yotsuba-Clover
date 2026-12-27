import { describe, expect, it } from 'vitest';
import { playLockReason } from '../syncplayReady';

const peer = (username: string, isReady: boolean) => ({ username, isReady });

describe('playLockReason', () => {
  it('never locks outside a watch party', () => {
    expect(playLockReason(false, 'Mika', false, [peer('haru', false)])).toBeNull();
  });

  it('unlocks once everyone is ready', () => {
    expect(
      playLockReason(true, 'Mika', true, [peer('Mika', true), peer('haru', true)]),
    ).toBeNull();
  });

  it('names who is not ready, you first', () => {
    expect(playLockReason(true, 'Mika', true, [peer('haru', false)])).toBe(
      'Waiting for haru to be ready',
    );
    expect(playLockReason(true, 'Mika', false, [peer('Ann', false), peer('Bo', false)])).toBe(
      'Waiting for you, Ann and Bo to be ready',
    );
  });

  it('says what to do when it is only you', () => {
    expect(playLockReason(true, 'Mika', false, [peer('Ann', true)])).toBe(
      'Mark yourself as ready to play',
    );
  });

  it('uses your own ready state, not the copy of you in the room list', () => {
    expect(playLockReason(true, 'Mika', true, [peer('mika', false)])).toBeNull();
  });
});
