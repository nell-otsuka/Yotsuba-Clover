import { UserRole } from '../types';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  moderator: 'Moderator',
  member: 'Watcher',
};

/** What each role is for, from the least to the most. */
export const ROLE_USES: Record<UserRole, string> = {
  member: 'Watches everything in the library',
  moderator: 'Sees Discover, Downloads and System too, without changing anything',
  admin: 'Changes everything, and is an admin in Jellyfin too',
};

const ROLE_ORDER: Record<UserRole, number> = {
  admin: 0,
  moderator: 1,
  member: 2,
};

export const ROLE_OPTIONS: { value: UserRole; label: string }[] = (
  ['member', 'moderator', 'admin'] as const
).map((value) => ({ value, label: ROLE_LABELS[value] }));

export function formatRoleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

export function formatUsername(username: string): string {
  return username.toLowerCase();
}

export function sortUsersByRoleAndName<
  T extends { role: UserRole; displayName: string; username: string },
>(users: readonly T[]): T[] {
  return [...users].sort((a, b) => {
    const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
    if (roleDiff !== 0) return roleDiff;
    const nameDiff = a.displayName.localeCompare(b.displayName, undefined, {
      sensitivity: 'base',
    });
    if (nameDiff !== 0) return nameDiff;
    return a.username.localeCompare(b.username, undefined, { sensitivity: 'base' });
  });
}

/** Admins and Moderators can open admin pages. Only Admins can change anything there. */
export function canViewAdminPages(role?: UserRole): boolean {
  return role === 'admin' || role === 'moderator';
}
