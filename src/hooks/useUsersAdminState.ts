import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { UserAccount, UserRole } from '../types';
import { sortUsersByRoleAndName } from '../utils/roles';

interface UseUsersAdminStateArgs {
  accounts: UserAccount[];
  onAddUser: (
    username: string,
    password: string,
    displayName: string | undefined,
    role: UserRole
  ) => Promise<boolean>;
  onResetPassword: (userId: string, newPassword: string) => Promise<boolean>;
}

function useResetPasswordForm(
  onResetPassword: (userId: string, newPassword: string) => Promise<boolean>
) {
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const handleResetSubmit = async (e: FormEvent, userId: string) => {
    e.preventDefault();
    if (resetPw.length < 4) return;
    setResetBusy(true);
    try {
      const ok = await onResetPassword(userId, resetPw);
      if (ok) {
        setResetUserId(null);
        setResetPw('');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const toggleReset = (userId: string) => {
    setResetUserId((current) => (current === userId ? null : userId));
    setResetPw('');
  };

  const cancelReset = () => {
    setResetUserId(null);
    setResetPw('');
  };

  return {
    resetUserId,
    resetPw,
    setResetPw,
    resetBusy,
    handleResetSubmit,
    toggleReset,
    cancelReset,
  };
}

export function useUsersAdminState({
  accounts,
  onAddUser,
  onResetPassword,
}: UseUsersAdminStateArgs) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');
  const [addingUser, setAddingUser] = useState(false);
  const reset = useResetPasswordForm(onResetPassword);

  const sortedAccounts = useMemo(() => sortUsersByRoleAndName(accounts), [accounts]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || password.length < 4 || addingUser) return;
    setAddingUser(true);
    try {
      const ok = await onAddUser(
        username.trim(),
        password,
        displayName.trim() || undefined,
        newRole
      );
      if (ok) {
        setUsername('');
        setPassword('');
        setDisplayName('');
        setNewRole('member');
      }
    } finally {
      setAddingUser(false);
    }
  };

  return {
    username,
    setUsername,
    password,
    setPassword,
    displayName,
    setDisplayName,
    newRole,
    setNewRole,
    addingUser,
    ...reset,
    sortedAccounts,
    handleSubmit,
  };
}
