import { describe, expect, it } from 'vitest';
import { playLockReason } from '../syncplayReady';

const peer = (username: string, isReady: boolean) => ({ username, isReady });

describe('playLockReason', () => {
  it('never locks outside a watch party', () => {
    expect(playLockReason(false, 'Nelly', false, [peer('perihelie', false)])).toBeNull();
  });

  it('unlocks once everyone is ready', () => {
    expect(
      playLockReason(true, 'Nelly', true, [peer('Nelly', true), peer('perihelie', true)]),
    ).toBeNull();
  });

  it('names who is not ready, you first', () => {
    expect(playLockReason(true, 'Nelly', true, [peer('perihelie', false)])).toBe(
      'Waiting for perihelie to be ready',
    );
    expect(playLockReason(true, 'Nelly', false, [peer('Ann', false), peer('Bo', false)])).toBe(
      'Waiting for you, Ann and Bo to be ready',
    );
  });

  it('uses your own ready state, not the copy of you in the room list', () => {
    expect(playLockReason(true, 'Nelly', true, [peer('nelly', false)])).toBeNull();
  });
});
