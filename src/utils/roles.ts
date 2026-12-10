import { UserRole } from '../types';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  moderator: 'Moderator',
  member: 'Watcher',
};

export const ROLE_OPTIONS: { value: UserRole; label: string }[] = (
  ['member', 'moderator', 'admin'] as const
).map((value) => ({ value, label: ROLE_LABELS[value] }));

export function formatRoleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

/** Admins and Moderators can open admin pages. Only Admins can change anything there. */
export function canViewAdminPages(role?: UserRole): boolean {
  return role === 'admin' || role === 'moderator';
}
