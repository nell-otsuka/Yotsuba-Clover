import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi } from '../api/authApi';
import { BRAND_DEFAULT_COLOR, buildFaviconDataUrl } from '../utils/brandIcon';
import { ACCENT_PRESETS } from '../data/accounts';
import { DEFAULT_WATCH_THRESHOLDS, UserAccount, UserRole, WatchThresholds } from '../types';
import { canViewAdminPages, formatRoleLabel, formatUsername } from '../utils/roles';
import { NotifyFn } from './useToasts';

export function useAccounts(notify: NotifyFn) {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [watchThresholds, setWatchThresholds] = useState<WatchThresholds>(DEFAULT_WATCH_THRESHOLDS);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const profileSeqRef = useRef(0);
  const lastConfirmedUserRef = useRef<UserAccount | null>(null);
  const currentUserRef = useRef<UserAccount | null>(null);
  currentUserRef.current = currentUser;

  const isAdmin = currentUser?.role === 'admin';
  const canViewAdmin = canViewAdminPages(currentUser?.role);

  // Apply per-user dynamic CSS accent variables and sync the browser tab favicon
  const hasUser = Boolean(currentUser);
  const activeAccent = currentUser?.accent;
  useEffect(() => {
    const preset =
      ACCENT_PRESETS.find((p) => p.id === (activeAccent || 'white')) || ACCENT_PRESETS[0];
    document.documentElement.style.setProperty('--accent', preset.hex);
    document.documentElement.style.setProperty('--accent-fg', preset.fg);

    const faviconLink = document.querySelector<HTMLLinkElement>(
      'link[rel="icon"][type="image/svg+xml"]'
    );
    if (faviconLink) {
      faviconLink.href = hasUser
        ? buildFaviconDataUrl(preset.hex)
        : buildFaviconDataUrl(BRAND_DEFAULT_COLOR);
    }
  }, [hasUser, activeAccent]);

  const refreshAdminUsers = useCallback(async () => {
    try {
      const { users } = await authApi.listUsers();
      setAccounts(users);
    } catch {
      // Non-admin or server offline
    }
  }, []);

  // Bootstrap real Jellyfin session on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { user, watchThresholds: thresholds } = await authApi.getMe();
        if (!active) return;
        lastConfirmedUserRef.current = user;
        setCurrentUser(user);
        setWatchThresholds(thresholds ?? DEFAULT_WATCH_THRESHOLDS);
        if (canViewAdminPages(user?.role)) {
          await refreshAdminUsers();
        }
      } catch {
        // Backend unreachable
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshAdminUsers]);

  const login = async (username: string, password: string): Promise<UserAccount> => {
    const { user, watchThresholds: thresholds } = await authApi.login(username, password);
    profileSeqRef.current += 1;
    lastConfirmedUserRef.current = user;
    setCurrentUser(user);
    setWatchThresholds(thresholds ?? DEFAULT_WATCH_THRESHOLDS);
    if (canViewAdminPages(user.role)) {
      await refreshAdminUsers();
    } else {
      setAccounts([]);
    }
    return user;
  };

  const signOut = async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    }
    profileSeqRef.current += 1;
    lastConfirmedUserRef.current = null;
    setCurrentUser(null);
    setWatchThresholds(DEFAULT_WATCH_THRESHOLDS);
    setAccounts([]);
  };

  const updateMyProfile = async (patch: Partial<UserAccount>) => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    const seq = ++profileSeqRef.current;
    const rollbackUser = lastConfirmedUserRef.current ?? activeUser;
    // Optimistic update for snappy sliders/accent clicks
    setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const { user } = await authApi.updateMyProfile(patch);
      if (seq !== profileSeqRef.current) return;
      lastConfirmedUserRef.current = user;
      setCurrentUser(user);
      if (canViewAdminPages(user.role)) {
        setAccounts((prev) => prev.map((a) => (a.id === user.id ? user : a)));
      }
    } catch (err) {
      if (seq === profileSeqRef.current) {
        setCurrentUser(rollbackUser);
        if (canViewAdminPages(rollbackUser.role)) {
          setAccounts((prev) => prev.map((a) => (a.id === rollbackUser.id ? rollbackUser : a)));
        }
      }
      notify(
        'Failed to save preference',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    }
  };

  const uploadAvatar = async (dataUrl: string) => {
    try {
      const { user } = await authApi.uploadMyAvatar(dataUrl);
      lastConfirmedUserRef.current = user;
      setCurrentUser(user);
      if (canViewAdminPages(user.role)) {
        setAccounts((prev) => prev.map((a) => (a.id === user.id ? user : a)));
      }
    } catch (err) {
      notify(
        'Avatar Upload Failed',
        err instanceof Error ? err.message : 'Check image format',
        'warning'
      );
    }
  };

  const removeAvatar = async () => {
    try {
      const { user } = await authApi.deleteMyAvatar();
      lastConfirmedUserRef.current = user;
      setCurrentUser(user);
      if (canViewAdminPages(user.role)) {
        setAccounts((prev) => prev.map((a) => (a.id === user.id ? user : a)));
      }
    } catch (err) {
      notify(
        'Failed to remove avatar',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    }
  };

  const createUser = async (
    username: string,
    password: string,
    displayName?: string
  ): Promise<boolean> => {
    try {
      const { user } = await authApi.createUser(username, password, displayName);
      setAccounts((prev) => [...prev, user]);
      notify(
        'Account Created',
        `${user.displayName} (@${formatUsername(user.username)})`,
        'success'
      );
      return true;
    } catch (err) {
      notify(
        'Could not create account',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
      return false;
    }
  };

  const changeMyPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<boolean> => {
    try {
      await authApi.changeMyPassword(currentPassword, newPassword);
      notify('Password Updated', 'Your password has been changed', 'success');
      return true;
    } catch (err) {
      notify(
        'Could not update password',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
      return false;
    }
  };

  const resetUserPassword = async (userId: string, newPassword: string): Promise<boolean> => {
    const target = accounts.find((a) => a.id === userId);
    try {
      await authApi.resetUserPassword(userId, newPassword);
      notify(
        'Password Reset',
        target ? `Updated password for ${target.displayName}` : 'User password updated',
        'success'
      );
      return true;
    } catch (err) {
      notify(
        'Could not reset password',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
      return false;
    }
  };

  const changeUserRole = async (userId: string, role: UserRole) => {
    try {
      const { user } = await authApi.updateUserRole(userId, role);
      setAccounts((prev) => prev.map((a) => (a.id === user.id ? user : a)));
      notify('Role Updated', `${user.displayName} is now ${formatRoleLabel(user.role)}`, 'success');
    } catch (err) {
      notify(
        'Could not change role',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    }
  };

  const deleteUser = async (userId: string) => {
    const target = accounts.find((a) => a.id === userId);
    try {
      await authApi.deleteUser(userId);
      setAccounts((prev) => prev.filter((a) => a.id !== userId));
      if (target) {
        notify('Account Deleted', `${target.displayName} removed`, 'warning');
      }
    } catch (err) {
      notify(
        'Could not delete user',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    }
  };

  return {
    accounts,
    currentUser,
    watchThresholds,
    isAdmin,
    canViewAdmin,
    authLoading,
    login,
    signOut,
    updateMyProfile,
    uploadAvatar,
    removeAvatar,
    changeMyPassword,
    createUser,
    changeUserRole,
    resetUserPassword,
    deleteUser,
  };
}
