import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { UserAccount } from '../../types';

interface UsersAdminSectionProps {
  accounts: UserAccount[];
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onAddUser: (username: string, displayName: string, role: 'admin' | 'member') => void;
  onDeleteUser: (userId: string) => void;
}

export function UsersAdminSection({
  accounts,
  onUpdateUser,
  onAddUser,
  onDeleteUser,
}: UsersAdminSectionProps) {
  const [newUsername, setNewUsername] = useState('');
  const [newDisplay, setNewDisplay] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const u = newUsername.trim();
    if (!u) return;
    onAddUser(u, newDisplay.trim() || u, 'member');
    setNewUsername('');
    setNewDisplay('');
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Users &amp; Permissions</h2>

      <div className="flex flex-col gap-2.5">
        {accounts.map((acc) => (
          <div
            key={acc.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
          >
            <div className="flex items-center gap-3">
              <UserAvatar
                name={acc.displayName}
                avatarUrl={acc.avatarUrl}
                size="md"
                useAccent={false}
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">{acc.displayName}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-300">
                    {acc.role}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500">@{acc.username}</div>
              </div>
            </div>

            {acc.role !== 'admin' && (
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() =>
                    onUpdateUser(acc.id, {
                      autoApproveRequests: !acc.autoApproveRequests,
                    })
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                    acc.autoApproveRequests
                      ? 'bg-accent text-accent-fg font-semibold'
                      : 'border border-white/12 bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  {acc.autoApproveRequests ? 'Auto-Download: On' : 'Request Approval Only'}
                </button>
                <button
                  onClick={() => onDeleteUser(acc.id)}
                  title="Remove user"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-4">
        <input
          type="text"
          value={newUsername}
          onChange={(e) => setNewUsername(e.target.value)}
          placeholder="Jellyfin username..."
          className="h-9 min-w-[140px] flex-1 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <input
          type="text"
          value={newDisplay}
          onChange={(e) => setNewDisplay(e.target.value)}
          placeholder="Display name (optional)"
          className="h-9 min-w-[140px] flex-1 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <button
          type="submit"
          className="bg-accent text-accent-fg inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
        >
          <Plus className="h-3.5 w-3.5" />
          Add User
        </button>
      </form>
    </section>
  );
}
