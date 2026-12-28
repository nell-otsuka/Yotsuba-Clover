import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { authApi } from '../api/authApi';
import type { UserAccount, UserRole } from '../types';
import { canViewAdminPages, formatRoleLabel, formatUsername } from '../utils/roles';
import type { NotifyFn } from './useToasts';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const SERVER_FALLBACK = 'Yotsuba does not answer';

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The picture could not be read'));
    reader.readAsDataURL(file);
  });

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

export interface AccountSessionRefs {
  sessionSeqRef: MutableRefObject<number>;
  profileSeqRef: MutableRefObject<number>;
  avatarSeqRef: MutableRefObject<number>;
  pendingProfilePatchesRef: MutableRefObject<Map<number, Partial<UserAccount>>>;
  profileQueueRef: MutableRefObject<Promise<void>>;
  lastConfirmedUserRef: MutableRefObject<UserAccount | null>;
  currentUserRef: MutableRefObject<UserAccount | null>;
}

interface ProfileActionDeps {
  refs: AccountSessionRefs;
  setCurrentUser: Dispatch<SetStateAction<UserAccount | null>>;
  setAccounts: Dispatch<SetStateAction<UserAccount[]>>;
  notify: NotifyFn;
}

function applySnapshot(nextUser: UserAccount, deps: ProfileActionDeps): void {
  deps.refs.currentUserRef.current = nextUser;
  deps.setCurrentUser(nextUser);
  if (canViewAdminPages(nextUser.role)) {
    deps.setAccounts((prev) => prev.map((a) => (a.id === nextUser.id ? nextUser : a)));
  }
}

function applyPendingSnapshot(base: UserAccount, deps: ProfileActionDeps): void {
  applySnapshot(composePendingProfile(base, deps.refs.pendingProfilePatchesRef.current.values()), deps);
}

function applyAvatarResult(
  userId: string,
  sessionSeq: number,
  avatarSeq: number,
  avatarUrl: string | undefined,
  deps: ProfileActionDeps
): void {
  const { refs, setCurrentUser, setAccounts } = deps;
  const canApply = canApplyAvatarUpdate(
    sessionSeq,
    refs.sessionSeqRef.current,
    avatarSeq,
    refs.avatarSeqRef.current,
    userId,
    refs.currentUserRef.current?.id
  );
  if (!canApply) return;
  if (refs.lastConfirmedUserRef.current?.id === userId) {
    refs.lastConfirmedUserRef.current = { ...refs.lastConfirmedUserRef.current, avatarUrl };
  }
  setCurrentUser((prev) => {
    if (!prev || prev.id !== userId) return prev;
    const next = { ...prev, avatarUrl };
    refs.currentUserRef.current = next;
    return next;
  });
  if (canViewAdminPages(refs.currentUserRef.current?.role)) {
    setAccounts((prev) => prev.map((a) => (a.id === userId ? { ...a, avatarUrl } : a)));
  }
}

async function runAvatarMutation(
  deps: ProfileActionDeps,
  work: () => Promise<{ user: UserAccount }>,
  failTitle: string,
  fallbackError: string
): Promise<void> {
  const activeUser = deps.refs.currentUserRef.current;
  if (!activeUser) return;
  const sessionSeq = deps.refs.sessionSeqRef.current;
  const userId = activeUser.id;
  const avatarSeq = ++deps.refs.avatarSeqRef.current;
  deps.refs.profileSeqRef.current += 1;
  try {
    const { user } = await work();
    applyAvatarResult(userId, sessionSeq, avatarSeq, user.avatarUrl, deps);
  } catch (err) {
    if (
      deps.refs.sessionSeqRef.current !== sessionSeq ||
      deps.refs.currentUserRef.current?.id !== userId
    ) {
      return;
    }
    deps.notify(failTitle, err instanceof Error ? err.message : fallbackError, 'warning');
  }
}

function resolveBaseUser(refs: AccountSessionRefs, userId: string): UserAccount | null {
  const confirmed = refs.lastConfirmedUserRef.current;
  return confirmed && confirmed.id === userId ? confirmed : refs.currentUserRef.current;
}

export function createAccountProfileActions(deps: ProfileActionDeps) {
  const { refs, notify } = deps;

  const updateMyProfile = async (patch: Partial<UserAccount>) => {
    const activeUser = refs.currentUserRef.current;
    if (!activeUser) return;
    const sessionSeq = refs.sessionSeqRef.current;
    const userId = activeUser.id;
    const seq = ++refs.profileSeqRef.current;
    if (refs.lastConfirmedUserRef.current?.id !== userId) refs.lastConfirmedUserRef.current = activeUser;
    refs.pendingProfilePatchesRef.current.set(seq, patch);
    // Optimistic update for snappy sliders/accent clicks
    applyPendingSnapshot(refs.lastConfirmedUserRef.current!, deps);

    const run = async () => {
      const isStale = () =>
        refs.sessionSeqRef.current !== sessionSeq || refs.currentUserRef.current?.id !== userId;
      if (isStale()) {
        refs.pendingProfilePatchesRef.current.delete(seq);
        return;
      }
      try {
        const { user } = await authApi.updateMyProfile(patch);
        refs.pendingProfilePatchesRef.current.delete(seq);
        if (isStale()) return;
        const confirmed = mergeConfirmedProfileFields(resolveBaseUser(refs, userId) ?? user, user, patch);
        refs.lastConfirmedUserRef.current = confirmed;
        applyPendingSnapshot(confirmed, deps);
      } catch (err) {
        refs.pendingProfilePatchesRef.current.delete(seq);
        if (isStale()) return;
        const base = resolveBaseUser(refs, userId);
        if (base) applyPendingSnapshot(base, deps);
        notify('Could Not Save Setting', err instanceof Error ? err.message : SERVER_FALLBACK, 'warning');
      }
    };

    const nextQueued = refs.profileQueueRef.current.then(run, run);
    refs.profileQueueRef.current = nextQueued;
    await nextQueued;
  };

  const uploadAvatar = (file: File) =>
    runAvatarMutation(
      deps,
      async () => {
        if (file.size > MAX_AVATAR_BYTES) throw new Error('The picture must be smaller than 5 MB');
        return authApi.uploadMyAvatar(await readDataUrl(file));
      },
      'Could Not Upload Picture',
      'Check image format'
    );

  const removeAvatar = () =>
    runAvatarMutation(deps, () => authApi.deleteMyAvatar(), 'Could Not Remove Picture', SERVER_FALLBACK);

  return { updateMyProfile, uploadAvatar, removeAvatar };
}

async function runAdminAction<T>(
  notify: NotifyFn,
  failTitle: string,
  fallback: T,
  work: () => Promise<T>
): Promise<T> {
  try {
    return await work();
  } catch (err) {
    notify(failTitle, err instanceof Error ? err.message : SERVER_FALLBACK, 'warning');
    return fallback;
  }
}

export function createAccountAdminActions(
  accounts: UserAccount[],
  setAccounts: Dispatch<SetStateAction<UserAccount[]>>,
  notify: NotifyFn
) {
  const createUser = (
    username: string,
    password: string,
    displayName?: string
  ): Promise<UserAccount | null> =>
    runAdminAction(notify, 'Could Not Create Account', null, async () => {
      const { user } = await authApi.createUser(username, password, displayName);
      setAccounts((prev) => [...prev, user]);
      notify('Account Created', `${user.displayName} (@${formatUsername(user.username)})`, 'success');
      return user;
    });

  const changeMyPassword = (currentPassword: string, newPassword: string): Promise<boolean> =>
    runAdminAction(notify, 'Could Not Update Password', false, async () => {
      await authApi.changeMyPassword(currentPassword, newPassword);
      notify('Password Updated', undefined, 'success');
      return true;
    });

  const resetUserPassword = (userId: string, newPassword: string): Promise<boolean> => {
    const target = accounts.find((a) => a.id === userId);
    return runAdminAction(notify, 'Could Not Reset Password', false, async () => {
      await authApi.resetUserPassword(userId, newPassword);
      notify('Password Reset', target && `${target.displayName} has to sign in again`, 'success');
      return true;
    });
  };

  const changeUserRole = (userId: string, role: UserRole) =>
    runAdminAction(notify, 'Could Not Change Role', undefined, async () => {
      const { user } = await authApi.updateUserRole(userId, role);
      setAccounts((prev) => prev.map((a) => (a.id === user.id ? user : a)));
      notify('Role Updated', `${user.displayName} is now ${formatRoleLabel(user.role)}`, 'success');
    });

  const deleteUser = (userId: string) => {
    const target = accounts.find((a) => a.id === userId);
    return runAdminAction(notify, 'Could Not Delete Account', undefined, async () => {
      await authApi.deleteUser(userId);
      setAccounts((prev) => prev.filter((a) => a.id !== userId));
      if (target) notify('Account Deleted', target.displayName, 'success');
    });
  };

  return { createUser, changeMyPassword, resetUserPassword, changeUserRole, deleteUser };
}
