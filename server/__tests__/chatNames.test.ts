import { describe, expect, it } from 'vitest';
import { ChatNames } from '../services/chatNames.js';

describe('ChatNames', () => {
  it('gives the avatar of the user chatting under a name', () => {
    const names = new ChatNames();
    names.claim('Mika', 'u1');
    expect(names.avatarFor('mika ')).toBe('/api/users/avatar/u1');
    expect(names.avatarFor('Guest')).toBeUndefined();
  });

  it('keeps a name that another user claimed since', () => {
    const names = new ChatNames();
    names.claim('Mika', 'u1');
    names.claim('Mika', 'u2');
    names.release('Mika', 'u1');
    expect(names.avatarFor('Mika')).toBe('/api/users/avatar/u2');
    names.release('Mika', 'u2');
    expect(names.avatarFor('Mika')).toBeUndefined();
  });
});
