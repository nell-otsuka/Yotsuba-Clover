import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { UserAccount } from '../../types';

interface UsersAdminSectionProps {
  accounts: UserAccount[];
  onAddUser: (username: string, password: string, displayName?: string) => void;
  onDeleteUser: (userId: string) => void;
}

export function UsersAdminSection({
  accounts,
  onAddUser,
  onDeleteUser,
}: UsersAdminSectionProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    onAddUser(username.trim(), password, displayName.trim() || undefined);
    setUsername('');
    setPassword('');
    setDisplayName('');
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Jellyfin Accounts</h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Members are Watchers only — only Admins can discover, download, or manage server files.
        </p>
      </div>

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
                    {acc.role === 'admin' ? 'Admin' : 'Watcher'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500">@{acc.username}</div>
              </div>
            </div>

            {acc.role !== 'admin' && (
              <button
                onClick={() => onDeleteUser(acc.id)}
                title="Delete Jellyfin user"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        autoComplete="off"
        className="grid grid-cols-1 gap-2 border-t border-white/[0.07] pt-4 sm:grid-cols-[1fr_1fr_1fr_auto]"
      >
        <input
          type="text"
          name="new-watcher-username"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Username"
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <input
          type="password"
          name="new-watcher-password"
          autoComplete="new-password"
          data-lpignore="true"
          data-1p-ignore="true"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <input
          type="text"
          name="new-watcher-display-name"
          autoComplete="off"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Display name (optional)"
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <button
          type="submit"
          className="bg-accent text-accent-fg inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Watcher
        </button>
      </form>
    </section>
  );
}
