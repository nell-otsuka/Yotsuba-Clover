import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi } from '../api/authApi';
import { SESSION_ENDED_EVENT } from '../api/client';
import { BRAND_DEFAULT_COLOR, buildFaviconDataUrl } from '../utils/brandIcon';
import { ACCENT_PRESETS } from '../data/accounts';
import { DEFAULT_WATCH_THRESHOLDS, UserAccount, UserRole, WatchThresholds } from '../types';
import { canViewAdminPages, formatRoleLabel, formatUsername } from '../utils/roles';
import { FULL_HOST, HostInfo } from '../utils/features';
import type { NotifyFn } from './useToasts';

const RETRY_MS = 3000;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The picture could not be read'));
    reader.readAsDataURL(file);
  });
/** Tells the other tabs that someone signed in or out. */
const ACCOUNT_CHANNEL = 'yotsuba-account';

function copyProfileField<K extends keyof UserAccount>(
  target: UserAccount,
  source: UserAccount,
  key: K
): void {
  target[key] = source[key];
}

export function mergeConfirmedProfileFields(
  base: UserAccount,
  serverUser: UserAccount,
  patch: Partial<UserAccount>
): UserAccount {
  const next: UserAccount = { ...base };
  for (const key of Object.keys(patch) as (keyof UserAccount)[]) {
    if (key in serverUser) {
      copyProfileField(next, serverUser, key);
    }
  }
  return next;
}

export function composePendingProfile(
  confirmed: UserAccount,
  pendingPatches: Iterable<Partial<UserAccount>>
): UserAccount {
  let next = confirmed;
  for (const patch of pendingPatches) {
    next = { ...next, ...patch };
  }
  return next;
}

export function canApplyAvatarUpdate(
  sessionSeq: number,
  currentSessionSeq: number,
  avatarSeq: number,
  currentAvatarSeq: number,
  userId: string,
  currentUserId: string | null | undefined
): boolean {
  return (
    sessionSeq === currentSessionSeq &&
    avatarSeq === currentAvatarSeq &&
    Boolean(currentUserId) &&
    currentUserId === userId
  );
}

export function useAccounts(notify: NotifyFn) {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [watchThresholds, setWatchThresholds] = useState<WatchThresholds>(DEFAULT_WATCH_THRESHOLDS);
  const [host, setHost] = useState<HostInfo>(FULL_HOST);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [isServerAnswering, setIsServerAnswering] = useState(true);
  const sessionSeqRef = useRef(0);
  const profileSeqRef = useRef(0);
  const avatarSeqRef = useRef(0);
  const pendingProfilePatchesRef = useRef<Map<number, Partial<UserAccount>>>(new Map());
  const profileQueueRef = useRef<Promise<void>>(Promise.resolve());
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
    let retry: ReturnType<typeof setTimeout> | undefined;
    const initialSessionSeq = sessionSeqRef.current;
    const load = async () => {
      try {
        const { user, watchThresholds: thresholds, host: info } = await authApi.getMe();
        if (!active || sessionSeqRef.current !== initialSessionSeq) return;
        lastConfirmedUserRef.current = user;
        currentUserRef.current = user;
        setCurrentUser(user);
        setWatchThresholds(thresholds ?? DEFAULT_WATCH_THRESHOLDS);
        setHost(info ?? FULL_HOST);
        setIsServerAnswering(true);
        if (canViewAdminPages(user?.role)) {
          await refreshAdminUsers();
        }
        if (active) setAuthLoading(false);
      } catch {
        if (!active) return;
        // The server may only be restarting, which is no reason to show the sign-in
        setIsServerAnswering(false);
        retry = setTimeout(() => void load(), RETRY_MS);
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(retry);
    };
  }, [refreshAdminUsers]);

  const forgetSession = useCallback(() => {
    sessionSeqRef.current += 1;
    profileSeqRef.current += 1;
    avatarSeqRef.current += 1;
    pendingProfilePatchesRef.current.clear();
    lastConfirmedUserRef.current = null;
    currentUserRef.current = null;
    setCurrentUser(null);
    setWatchThresholds(DEFAULT_WATCH_THRESHOLDS);
    setAccounts([]);
  }, []);

  // A session can run out, and all tabs of a browser share one account
  const channelRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const endSession = () => {
      if (!currentUserRef.current) return;
      forgetSession();
      notify('Signed Out', 'Sign in again to go on', 'warning');
    };
    const check = async () => {
      const before = currentUserRef.current?.id;
      if (document.hidden || !before) return;
      const seq = profileSeqRef.current;
      const { user } = await authApi.getMe();
      if (currentUserRef.current?.id !== before) return;
      if (!user) endSession();
      else if (user.id !== before) window.location.reload();
      else if (seq === profileSeqRef.current && pendingProfilePatchesRef.current.size === 0) {
        // What another device changed, or an AniList sign-in that ran out
        lastConfirmedUserRef.current = user;
        setCurrentUser(user);
      }
    };
    const checkQuietly = () => void check().catch(() => {});
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(ACCOUNT_CHANNEL);
    channelRef.current = channel;
    if (channel) channel.onmessage = checkQuietly;
    window.addEventListener(SESSION_ENDED_EVENT, endSession);
    document.addEventListener('visibilitychange', checkQuietly);
    return () => {
      channel?.close();
      channelRef.current = null;
      window.removeEventListener(SESSION_ENDED_EVENT, endSession);
      document.removeEventListener('visibilitychange', checkQuietly);
    };
  }, [forgetSession, notify]);

  const login = async (username: string, password: string): Promise<UserAccount> => {
    const {
      user,
      watchThresholds: thresholds,
      host: info,
    } = await authApi.login(username, password);
    sessionSeqRef.current += 1;
    profileSeqRef.current += 1;
    avatarSeqRef.current += 1;
    pendingProfilePatchesRef.current.clear();
    lastConfirmedUserRef.current = user;
    currentUserRef.current = user;
    setCurrentUser(user);
    setWatchThresholds(thresholds ?? DEFAULT_WATCH_THRESHOLDS);
    setHost(info ?? FULL_HOST);
    if (canViewAdminPages(user.role)) {
      await refreshAdminUsers();
    } else {
      setAccounts([]);
    }
    channelRef.current?.postMessage('changed');
    return user;
  };

  /** Reads again what this host has, after an admin changed it. */
  const refreshHost = useCallback(async () => {
    const session = sessionSeqRef.current;
    const { host: info } = await authApi.getMe();
    if (info && session === sessionSeqRef.current) setHost(info);
  }, []);

  const signOut = async () => {
    try {
      await authApi.logout();
    } catch {
      // Saying it worked would leave the account open for the next person
      notify('Could Not Sign Out', 'Yotsuba does not answer', 'warning');
      return;
    }
    forgetSession();
    channelRef.current?.postMessage('changed');
  };

  const applyAccountSnapshot = (nextUser: UserAccount) => {
    currentUserRef.current = nextUser;
    setCurrentUser(nextUser);
    if (canViewAdminPages(nextUser.role)) {
      setAccounts((prev) => prev.map((a) => (a.id === nextUser.id ? nextUser : a)));
    }
  };

  const updateMyProfile = async (patch: Partial<UserAccount>) => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    const sessionSeq = sessionSeqRef.current;
    const userId = activeUser.id;
    const seq = ++profileSeqRef.current;
    if (!lastConfirmedUserRef.current || lastConfirmedUserRef.current.id !== userId) {
      lastConfirmedUserRef.current = activeUser;
    }
    pendingProfilePatchesRef.current.set(seq, patch);
    // Optimistic update for snappy sliders/accent clicks
    applyAccountSnapshot(
      composePendingProfile(lastConfirmedUserRef.current, pendingProfilePatchesRef.current.values())
    );

    const run = async () => {
      if (sessionSeqRef.current !== sessionSeq || currentUserRef.current?.id !== userId) {
        pendingProfilePatchesRef.current.delete(seq);
        return;
      }
      try {
        const { user } = await authApi.updateMyProfile(patch);
        pendingProfilePatchesRef.current.delete(seq);
        if (sessionSeqRef.current !== sessionSeq || currentUserRef.current?.id !== userId) return;
        const base =
          lastConfirmedUserRef.current && lastConfirmedUserRef.current.id === userId
            ? lastConfirmedUserRef.current
            : (currentUserRef.current ?? user);
        const confirmed = mergeConfirmedProfileFields(base, user, patch);
        lastConfirmedUserRef.current = confirmed;
        applyAccountSnapshot(
          composePendingProfile(confirmed, pendingProfilePatchesRef.current.values())
        );
      } catch (err) {
        pendingProfilePatchesRef.current.delete(seq);
        if (sessionSeqRef.current !== sessionSeq || currentUserRef.current?.id !== userId) return;
        const base =
          lastConfirmedUserRef.current && lastConfirmedUserRef.current.id === userId
            ? lastConfirmedUserRef.current
            : currentUserRef.current;
        if (base) {
          applyAccountSnapshot(
            composePendingProfile(base, pendingProfilePatchesRef.current.values())
          );
        }
        notify(
          'Could Not Save Setting',
          err instanceof Error ? err.message : 'Yotsuba does not answer',
          'warning'
        );
      }
    };

    const nextQueued = profileQueueRef.current.then(run, run);
    profileQueueRef.current = nextQueued;
    await nextQueued;
  };

  const applyAvatarResult = (
    userId: string,
    sessionSeq: number,
    avatarSeq: number,
    avatarUrl: string | undefined
  ) => {
    if (
      !canApplyAvatarUpdate(
        sessionSeq,
        sessionSeqRef.current,
        avatarSeq,
        avatarSeqRef.current,
        userId,
        currentUserRef.current?.id
      )
    ) {
      return;
    }
    if (lastConfirmedUserRef.current?.id === userId) {
      lastConfirmedUserRef.current = { ...lastConfirmedUserRef.current, avatarUrl };
    }
    setCurrentUser((prev) => {
      if (!prev || prev.id !== userId) return prev;
      const next = { ...prev, avatarUrl };
      currentUserRef.current = next;
      return next;
    });
    if (canViewAdminPages(currentUserRef.current?.role)) {
      setAccounts((prev) => prev.map((a) => (a.id === userId ? { ...a, avatarUrl } : a)));
    }
  };

  const uploadAvatar = async (file: File) => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    const sessionSeq = sessionSeqRef.current;
    const userId = activeUser.id;
    const avatarSeq = ++avatarSeqRef.current;
    profileSeqRef.current += 1;
    try {
      if (file.size > MAX_AVATAR_BYTES) throw new Error('The picture must be smaller than 5 MB');
      const { user } = await authApi.uploadMyAvatar(await readDataUrl(file));
      applyAvatarResult(userId, sessionSeq, avatarSeq, user.avatarUrl);
    } catch (err) {
      if (sessionSeqRef.current !== sessionSeq || currentUserRef.current?.id !== userId) return;
      notify(
        'Could Not Upload Picture',
        err instanceof Error ? err.message : 'Check image format',
        'warning'
      );
    }
  };

  const removeAvatar = async () => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    const sessionSeq = sessionSeqRef.current;
    const userId = activeUser.id;
    const avatarSeq = ++avatarSeqRef.current;
    profileSeqRef.current += 1;
    try {
      const { user } = await authApi.deleteMyAvatar();
      applyAvatarResult(userId, sessionSeq, avatarSeq, user.avatarUrl);
    } catch (err) {
      if (sessionSeqRef.current !== sessionSeq || currentUserRef.current?.id !== userId) return;
      notify(
        'Could Not Remove Picture',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
    }
  };

  const createUser = async (
    username: string,
    password: string,
    displayName?: string
  ): Promise<UserAccount | null> => {
    try {
      const { user } = await authApi.createUser(username, password, displayName);
      setAccounts((prev) => [...prev, user]);
      notify(
        'Account Created',
        `${user.displayName} (@${formatUsername(user.username)})`,
        'success'
      );
      return user;
    } catch (err) {
      notify(
        'Could Not Create Account',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
      return null;
    }
  };

  const changeMyPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<boolean> => {
    try {
      await authApi.changeMyPassword(currentPassword, newPassword);
      notify('Password Updated', undefined, 'success');
      return true;
    } catch (err) {
      notify(
        'Could Not Update Password',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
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
        target && `${target.displayName} has to sign in again`,
        'success'
      );
      return true;
    } catch (err) {
      notify(
        'Could Not Reset Password',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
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
        'Could Not Change Role',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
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
        notify('Account Deleted', target.displayName, 'success');
      }
    } catch (err) {
      notify(
        'Could Not Delete Account',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
    }
  };

  return {
    accounts,
    currentUser,
    watchThresholds,
    host,
    refreshHost,
    isAdmin,
    canViewAdmin,
    authLoading,
    isServerAnswering,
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
