import { describe, expect, it } from 'vitest';
import { UserRole } from '../../types';
import { formatUsername, sortUsersByRoleAndName } from '../roles';

interface TestUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

describe('sortUsersByRoleAndName', () => {
  it('orders admins first, moderators second, watchers last', () => {
    const users: TestUser[] = [
      { id: '1', username: 'alice', displayName: 'Alice', role: 'member' },
      { id: '2', username: 'mod', displayName: 'Mod', role: 'moderator' },
      { id: '3', username: 'Nelly', displayName: 'Nelly', role: 'admin' },
    ];
    expect(sortUsersByRoleAndName(users).map((u) => u.id)).toEqual(['3', '2', '1']);
  });

  it('sorts within each role by display name ignoring capitals and accents', () => {
    const users: TestUser[] = [
      { id: 'w-zoe', username: 'zoe', displayName: 'Zoé', role: 'member' },
      { id: 'w-elodie', username: 'elodie', displayName: 'Élodie', role: 'member' },
      { id: 'w-charlie', username: 'charlie', displayName: 'charlie', role: 'member' },
      { id: 'w-felix', username: 'felix', displayName: 'Félix', role: 'member' },
      { id: 'w-bruno', username: 'bruno', displayName: 'Bruno', role: 'member' },
      { id: 'm-yuki', username: 'yuki', displayName: 'Yuki', role: 'moderator' },
      { id: 'm-ana', username: 'ana', displayName: 'ána', role: 'moderator' },
      { id: 'a-ren', username: 'Ren', displayName: 'Ren', role: 'admin' },
      { id: 'a-akira', username: 'Akira', displayName: 'akira', role: 'admin' },
    ];

    expect(sortUsersByRoleAndName(users).map((u) => u.id)).toEqual([
      'a-akira',
      'a-ren',
      'm-ana',
      'm-yuki',
      'w-bruno',
      'w-charlie',
      'w-elodie',
      'w-felix',
      'w-zoe',
    ]);
  });

  it('does not mutate the input array', () => {
    const users: TestUser[] = [
      { id: '1', username: 'b', displayName: 'B', role: 'member' },
      { id: '2', username: 'a', displayName: 'A', role: 'admin' },
    ];
    const sorted = sortUsersByRoleAndName(users);
    expect(sorted.map((u) => u.id)).toEqual(['2', '1']);
    expect(users.map((u) => u.id)).toEqual(['1', '2']);
  });
});

describe('formatUsername', () => {
  it('shows usernames in lowercase while leaving display names untouched', () => {
    expect(formatUsername('Nelly')).toBe('nelly');
    expect(formatUsername('PerIHelie')).toBe('perihelie');
    expect(formatUsername('admin')).toBe('admin');
  });
});
