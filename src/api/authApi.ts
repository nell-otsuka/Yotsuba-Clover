import { UserAccount, UserRole, WatchThresholds } from '../types';
import { OptionalService } from '../utils/features';
import { apiFetch } from './client';

interface SessionInfo {
  watchThresholds?: WatchThresholds;
  /** Optional services this host uses. */
  services?: OptionalService[];
}

export const authApi = {
  getMe: () => apiFetch<{ user: UserAccount | null } & SessionInfo>('/api/auth/me'),

  login: (username: string, password: string) =>
    apiFetch<{ user: UserAccount } & SessionInfo>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    apiFetch<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  updateMyProfile: (patch: Partial<UserAccount>) =>
    apiFetch<{ user: UserAccount }>('/api/users/me/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadMyAvatar: (dataUrl: string) =>
    apiFetch<{ user: UserAccount }>('/api/users/me/avatar', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),

  deleteMyAvatar: () =>
    apiFetch<{ user: UserAccount }>('/api/users/me/avatar', {
      method: 'DELETE',
    }),

  changeMyPassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>('/api/users/me/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  listUsers: () => apiFetch<{ users: UserAccount[] }>('/api/users'),

  createUser: (username: string, password: string, displayName?: string) =>
    apiFetch<{ user: UserAccount }>('/api/users', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    }),

  updateUserRole: (userId: string, role: UserRole) =>
    apiFetch<{ user: UserAccount }>(`/api/users/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  resetUserPassword: (userId: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/users/${encodeURIComponent(userId)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),

  deleteUser: (userId: string) =>
    apiFetch<{ ok: boolean }>(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
};
