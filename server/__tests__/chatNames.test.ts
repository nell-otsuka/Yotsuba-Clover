import { describe, expect, it } from 'vitest';
import { ChatNames } from '../services/chatNames.js';

describe('ChatNames', () => {
  it('gives the avatar of the user chatting under a name', () => {
    const names = new ChatNames();
    names.claim('Nelly', 'u1');
    expect(names.avatarFor('nelly ')).toBe('/api/users/avatar/u1');
    expect(names.avatarFor('Guest')).toBeUndefined();
  });

  it('keeps a name that another user claimed since', () => {
    const names = new ChatNames();
    names.claim('Nelly', 'u1');
    names.claim('Nelly', 'u2');
    names.release('Nelly', 'u1');
    expect(names.avatarFor('Nelly')).toBe('/api/users/avatar/u2');
    names.release('Nelly', 'u2');
    expect(names.avatarFor('Nelly')).toBeUndefined();
  });
});
