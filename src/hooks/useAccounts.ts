import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi } from '../api/authApi';
import { SESSION_ENDED_EVENT } from '../api/client';
import type { UserAccount, WatchThresholds } from '../types';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import { buildFaviconDataUrl } from '../utils/brandIcon';
import type { HostInfo } from '../utils/features';
import { FULL_HOST } from '../utils/features';
import { canViewAdminPages } from '../utils/roles';
import { ACCENT_PRESETS, BRAND_DEFAULT_COLOR } from '../utils/theme';
import type { AccountSessionRefs } from './accountsActions';
import {
  canApplyAvatarUpdate,
  composePendingProfile,
  createAccountAdminActions,
  createAccountProfileActions,
  mergeConfirmedProfileFields,
} from './accountsActions';
import type { NotifyFn } from './useToasts';

export { canApplyAvatarUpdate, composePendingProfile, mergeConfirmedProfileFields };

const RETRY_MS = 3000;
/** Tells the other tabs that someone signed in or out. */
const ACCOUNT_CHANNEL = 'yotsuba-account';

function useAccountThemeEffect(hasUser: boolean, activeAccent: string | undefined) {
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
}

interface SessionBootstrapDeps {
  refs: AccountSessionRefs;
  refreshAdminUsers: () => Promise<void>;
  setCurrentUser: Dispatch<SetStateAction<UserAccount | null>>;
  setWatchThresholds: Dispatch<SetStateAction<WatchThresholds>>;
  setHost: Dispatch<SetStateAction<HostInfo>>;
  setAuthLoading: Dispatch<SetStateAction<boolean>>;
  setIsServerAnswering: Dispatch<SetStateAction<boolean>>;
}

function useSessionBootstrap(deps: SessionBootstrapDeps) {
  const { refs, refreshAdminUsers, setCurrentUser, setWatchThresholds, setHost, setAuthLoading, setIsServerAnswering } = deps;
  const { sessionSeqRef, lastConfirmedUserRef, currentUserRef } = refs;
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
        if (canViewAdminPages(user?.role)) await refreshAdminUsers();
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
  }, [
    refreshAdminUsers, sessionSeqRef, lastConfirmedUserRef, currentUserRef,
    setCurrentUser, setWatchThresholds, setHost, setAuthLoading, setIsServerAnswering,
  ]);
}

function useCrossTabSessionSync(
  refs: AccountSessionRefs,
  channelRef: MutableRefObject<BroadcastChannel | null>,
  forgetSession: () => void,
  setCurrentUser: Dispatch<SetStateAction<UserAccount | null>>,
  notify: NotifyFn
) {
  const { currentUserRef, lastConfirmedUserRef, pendingProfilePatchesRef, profileSeqRef } = refs;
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
  }, [
    channelRef, currentUserRef, lastConfirmedUserRef, pendingProfilePatchesRef,
    profileSeqRef, forgetSession, setCurrentUser, notify,
  ]);
}

function useAccountSessionRefs(currentUser: UserAccount | null): AccountSessionRefs {
  const sessionSeqRef = useRef(0);
  const profileSeqRef = useRef(0);
  const avatarSeqRef = useRef(0);
  const pendingProfilePatchesRef = useRef<Map<number, Partial<UserAccount>>>(new Map());
  const profileQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastConfirmedUserRef = useRef<UserAccount | null>(null);
  const currentUserRef = useRef<UserAccount | null>(null);
  currentUserRef.current = currentUser;
  return {
    sessionSeqRef,
    profileSeqRef,
    avatarSeqRef,
    pendingProfilePatchesRef,
    profileQueueRef,
    lastConfirmedUserRef,
    currentUserRef,
  };
}

interface AccountAuthDeps extends SessionBootstrapDeps {
  channelRef: MutableRefObject<BroadcastChannel | null>;
  setAccounts: Dispatch<SetStateAction<UserAccount[]>>;
  notify: NotifyFn;
}

function useAccountAuthActions(deps: AccountAuthDeps) {
  const { refs, channelRef, refreshAdminUsers, setCurrentUser, setWatchThresholds, setHost, setAccounts, notify } = deps;
  const { sessionSeqRef, profileSeqRef, avatarSeqRef, pendingProfilePatchesRef, lastConfirmedUserRef, currentUserRef } = refs;

  const resetSequences = useCallback((user: UserAccount | null) => {
    sessionSeqRef.current += 1;
    profileSeqRef.current += 1;
    avatarSeqRef.current += 1;
    pendingProfilePatchesRef.current.clear();
    lastConfirmedUserRef.current = user;
    currentUserRef.current = user;
  }, [sessionSeqRef, profileSeqRef, avatarSeqRef, pendingProfilePatchesRef, lastConfirmedUserRef, currentUserRef]);

  const forgetSession = useCallback(() => {
    resetSequences(null);
    setCurrentUser(null);
    setWatchThresholds(DEFAULT_WATCH_THRESHOLDS);
    setAccounts([]);
  }, [resetSequences, setCurrentUser, setWatchThresholds, setAccounts]);

  const login = async (username: string, password: string): Promise<UserAccount> => {
    const { user, watchThresholds: thresholds, host: info } = await authApi.login(username, password);
    resetSequences(user);
    setCurrentUser(user);
    setWatchThresholds(thresholds ?? DEFAULT_WATCH_THRESHOLDS);
    setHost(info ?? FULL_HOST);
    if (canViewAdminPages(user.role)) await refreshAdminUsers();
    else setAccounts([]);
    channelRef.current?.postMessage('changed');
    return user;
  };

  /** Reads again what this host has, after an admin changed it. */
  const refreshHost = useCallback(async () => {
    const session = sessionSeqRef.current;
    const { host: info } = await authApi.getMe();
    if (info && session === sessionSeqRef.current) setHost(info);
  }, [sessionSeqRef, setHost]);

  const signOut = async (): Promise<boolean> => {
    try {
      await authApi.logout();
    } catch {
      // Saying it worked would leave the account open for the next person
      notify('Could Not Sign Out', 'Yotsuba does not answer', 'warning');
      return false;
    }
    forgetSession();
    channelRef.current?.postMessage('changed');
    return true;
  };

  return { forgetSession, login, refreshHost, signOut };
}

export function useAccounts(notify: NotifyFn) {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [watchThresholds, setWatchThresholds] = useState<WatchThresholds>(DEFAULT_WATCH_THRESHOLDS);
  const [host, setHost] = useState<HostInfo>(FULL_HOST);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [isServerAnswering, setIsServerAnswering] = useState(true);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const refs = useAccountSessionRefs(currentUser);

  useAccountThemeEffect(Boolean(currentUser), currentUser?.accent);

  const { sessionSeqRef } = refs;
  const refreshAdminUsers = useCallback(async () => {
    const session = sessionSeqRef.current;
    try {
      const { users } = await authApi.listUsers();
      if (session === sessionSeqRef.current) setAccounts(users);
    } catch {
      // Non-admin or server offline
    }
  }, [sessionSeqRef]);

  const sessionDeps: SessionBootstrapDeps = {
    refs,
    refreshAdminUsers,
    setCurrentUser,
    setWatchThresholds,
    setHost,
    setAuthLoading,
    setIsServerAnswering,
  };
  const { forgetSession, login, refreshHost, signOut } = useAccountAuthActions({
    ...sessionDeps,
    channelRef,
    setAccounts,
    notify,
  });

  useSessionBootstrap(sessionDeps);
  useCrossTabSessionSync(refs, channelRef, forgetSession, setCurrentUser, notify);

  const profileActions = createAccountProfileActions({ refs, setCurrentUser, setAccounts, notify });
  // What an admin started is not told to whoever signs in next
  const session = refs.sessionSeqRef.current;
  const isSameSession = () => session === refs.sessionSeqRef.current;
  const adminActions = createAccountAdminActions(
    accounts,
    (next) => isSameSession() && setAccounts(next),
    (...notice) => isSameSession() && notify(...notice)
  );

  return {
    accounts,
    currentUser,
    watchThresholds,
    host,
    refreshHost,
    isAdmin: currentUser?.role === 'admin',
    canViewAdmin: canViewAdminPages(currentUser?.role),
    authLoading,
    isServerAnswering,
    login,
    signOut,
    ...profileActions,
    ...adminActions,
  };
}
