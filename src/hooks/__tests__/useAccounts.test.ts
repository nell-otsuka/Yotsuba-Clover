import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../../api/authApi';
import { UserAccount } from '../../types';
import {
  canApplyAvatarUpdate,
  composePendingProfile,
  mergeConfirmedProfileFields,
  useAccounts,
} from '../useAccounts';

function makeUser(overrides: Partial<UserAccount> = {}): UserAccount {
  return {
    id: 'u1',
    username: 'mika',
    displayName: 'Mika',
    role: 'admin',
    avatarUrl: '/old-avatar.png',
    accent: 'white',
    detailBackdrop: true,
    defaultPlayer: 'web',
    preferredSubs: 'on',
    subtitleSize: 'normal',
    subtitleHonorifics: false,
    subtitleSoundDescriptions: false,
    autoPlay: false,
    autoSkipSegments: false,
    skipRecaps: false,
    autoNext: false,
    seekThumbnails: false,
    syncplayEnabled: false,
    syncplayServer: '',
    syncplayAutoReady: false,
    chatPopupModes: { fullscreen: false, cinema: false, normal: false, maxMessages: 3 },
    chatSound: false,
    chatSoundVolume: 0.5,
    lastSyncplayRoom: '',
    anilistConnected: false,
    anilistAutoSync: false,
    anilistHistory: false,
    ...overrides,
  };
}

describe('useAccounts profile and avatar concurrency guards', () => {
  it('merges only patched fields from server response so concurrent updates are not clobbered', () => {
    const current = makeUser({
      accent: 'emerald',
      detailBackdrop: false,
      avatarUrl: '/new-avatar.png',
    });
    const staleServer = makeUser({
      accent: 'emerald',
      detailBackdrop: true,
      avatarUrl: '/old-avatar.png',
    });

    const merged = mergeConfirmedProfileFields(current, staleServer, { accent: 'emerald' });
    expect(merged.accent).toBe('emerald');
    expect(merged.detailBackdrop).toBe(false);
    expect(merged.avatarUrl).toBe('/new-avatar.png');
  });

  it('preserves confirmed fields when rolling back a later failed patch', () => {
    const initial = makeUser({ accent: 'white', detailBackdrop: true, autoPlay: false });
    const afterFirstConfirmed = mergeConfirmedProfileFields(
      initial,
      makeUser({ accent: 'violet' }),
      { accent: 'violet' }
    );
    const optimistic = composePendingProfile(afterFirstConfirmed, [
      { detailBackdrop: false },
      { autoPlay: true },
    ]);
    expect(optimistic.accent).toBe('violet');
    expect(optimistic.detailBackdrop).toBe(false);
    expect(optimistic.autoPlay).toBe(true);

    // If { detailBackdrop: false } fails while { autoPlay: true } is still pending,
    // accent stays confirmed and autoPlay stays optimistic.
    const afterSecondFailed = composePendingProfile(afterFirstConfirmed, [{ autoPlay: true }]);
    expect(afterSecondFailed.accent).toBe('violet');
    expect(afterSecondFailed.detailBackdrop).toBe(true);
    expect(afterSecondFailed.autoPlay).toBe(true);
  });

  it('blocks stale avatar updates, sign-out resurrection, and cross-user overwrites', () => {
    expect(canApplyAvatarUpdate(1, 1, 2, 2, 'u1', 'u1')).toBe(true);
    expect(canApplyAvatarUpdate(1, 2, 2, 2, 'u1', 'u1')).toBe(false);
    expect(canApplyAvatarUpdate(1, 1, 1, 2, 'u1', 'u1')).toBe(false);
    expect(canApplyAvatarUpdate(1, 1, 2, 2, 'u1', null)).toBe(false);
    expect(canApplyAvatarUpdate(1, 1, 2, 2, 'u1', 'u2')).toBe(false);
  });
});

describe('useAccounts signOut', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns false and keeps the session when authApi.logout rejects, and returns true on success', async () => {
    const user = makeUser({ role: 'member' });
    vi.spyOn(authApi, 'getMe').mockResolvedValue({ user });
    const logout = vi.spyOn(authApi, 'logout').mockRejectedValueOnce(new Error('offline'));
    const notify = vi.fn();

    const { result } = renderHook(() => useAccounts(notify));
    await waitFor(() => expect(result.current.currentUser?.id).toBe('u1'));

    let ok = true;
    await act(async () => {
      ok = await result.current.signOut();
    });
    expect(ok).toBe(false);
    expect(result.current.currentUser?.id).toBe('u1');
    expect(notify).toHaveBeenCalledWith('Could Not Sign Out', 'Yotsuba does not answer', 'warning');

    logout.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      ok = await result.current.signOut();
    });
    expect(ok).toBe(true);
    expect(result.current.currentUser).toBeNull();
  });
});
