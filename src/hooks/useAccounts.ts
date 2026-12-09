import { useEffect, useMemo, useState } from 'react';
import { ACCENT_PRESETS, INITIAL_ACCOUNTS } from '../data/accounts';
import { UserAccount } from '../types';
import { NotifyFn } from './useToasts';

export function useAccounts(notify: NotifyFn) {
  const [accounts, setAccounts] = useState<UserAccount[]>(INITIAL_ACCOUNTS);
  const [currentUserId, setCurrentUserId] = useState<string | null>(INITIAL_ACCOUNTS[0].id);

  const currentUser = useMemo(
    () => accounts.find((a) => a.id === currentUserId) || null,
    [accounts, currentUserId]
  );

  const isAdmin = currentUser?.role === 'admin';

  // Keep :root CSS accent variables synced to active user
  useEffect(() => {
    const preset =
      ACCENT_PRESETS.find((p) => p.id === (currentUser?.accent || 'white')) || ACCENT_PRESETS[0];
    document.documentElement.style.setProperty('--accent', preset.hex);
    document.documentElement.style.setProperty('--accent-fg', preset.fg);
  }, [currentUser?.accent]);

  const updateUser = (userId: string, patch: Partial<UserAccount>) => {
    setAccounts((prev) => prev.map((a) => (a.id === userId ? { ...a, ...patch } : a)));
  };

  const addUser = (username: string, displayName: string, role: 'admin' | 'member') => {
    const newAcc: UserAccount = {
      id: `user-${Date.now()}`,
      username,
      displayName,
      role,
      accent: 'ice',
      defaultTab: 'anime',
      defaultPlayer: 'web',
      preferredAudio: 'original',
      preferredSubs: 'always-en',
      autoPlay: true,
      autoSkipIntro: true,
      autoNext: true,
      syncplayServer: 'syncplay.example.ts.net:8999',
      syncplayRoom: 'Watch Party',
      syncplayAutoReady: true,
      mpvPath: '',
      syncplayPath: '',
      anilistConnected: false,
      anilistAutoSync: true,
      anilistThresholdPct: 85,
      autoApproveRequests: false,
      allowedCategories: ['anime', 'movies', 'tv'],
    };
    setAccounts((prev) => [...prev, newAcc]);
    notify('Created Jellyfin User', `${displayName} (@${username}) added`, 'success');
  };

  const deleteUser = (userId: string) => {
    const target = accounts.find((a) => a.id === userId);
    setAccounts((prev) => prev.filter((a) => a.id !== userId));
    if (target) {
      notify('Removed User', `${target.displayName} removed from Jellyfin`, 'warning');
    }
  };

  const signIn = (userId: string): UserAccount | null => {
    const target = accounts.find((a) => a.id === userId) || null;
    if (!target) return null;
    setCurrentUserId(userId);
    notify(
      `Signed in as ${target.displayName}`,
      target.role === 'admin' ? 'Admin permissions active' : 'Member view'
    );
    return target;
  };

  const signOut = () => setCurrentUserId(null);

  return {
    accounts,
    currentUser,
    isAdmin,
    updateUser,
    addUser,
    deleteUser,
    signIn,
    signOut,
  };
}
