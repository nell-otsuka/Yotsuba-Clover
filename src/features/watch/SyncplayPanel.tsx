import { useState } from 'react';
import { CheckCircle2, Circle, Loader2, Send } from 'lucide-react';
import { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import { MediaItem, SyncMessage, UserAccount } from '../../types';

interface SyncplayPanelProps {
  currentUser: UserAccount;
  connected: boolean;
  connecting?: boolean;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  upNextItems: MediaItem[];
  showUpNext: boolean;
  onToggleConnect: () => void;
  onToggleReady: () => void;
  onSendMessage: (text: string) => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
}

export function SyncplayPanel({
  currentUser,
  connected,
  connecting = false,
  isReady,
  peers,
  messages,
  upNextItems,
  showUpNext,
  onToggleConnect,
  onToggleReady,
  onSendMessage,
  onOpenItem,
  onWatchItem,
}: SyncplayPanelProps) {
  const [chatInput, setChatInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendMessage(chatInput);
    setChatInput('');
  };

  const otherPeers = peers.filter(
    (p) => p.username.toLowerCase() !== currentUser.displayName.toLowerCase()
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2.5 border-b border-white/[0.08] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">
              {currentUser.syncplayRoom || 'Syncplay Room'}
            </div>
            <div className="truncate font-mono text-[10px] text-zinc-500">
              {currentUser.syncplayServer}
            </div>
          </div>
          <button
            onClick={onToggleConnect}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              connected
                ? 'border-red-400/30 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                : 'bg-accent text-accent-fg border-transparent'
            }`}
          >
            {connecting && <Loader2 className="h-3 w-3 animate-spin" />}
            {connected ? 'Leave' : connecting ? 'Connecting...' : 'Connect'}
          </button>
        </div>

        {connected && (
          <div className="flex flex-col gap-1.5 rounded-xl border border-white/[0.07] bg-black/35 p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  onClick={onToggleReady}
                  title="Toggle Ready state"
                  className="text-emerald-400"
                >
                  {isReady ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-zinc-500" />
                  )}
                </button>
                <span className="font-medium text-white">{currentUser.displayName} (You)</span>
              </div>
              <span className="text-[10px] text-zinc-400">Web Player</span>
            </div>

            {otherPeers.map((peer) => (
              <div key={peer.username} className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {peer.isReady ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  )}
                  <span className="truncate text-zinc-200">{peer.username}</span>
                </div>
                <span className="max-w-[110px] truncate text-[10px] text-zinc-500">
                  {peer.fileName || 'In room'}
                </span>
              </div>
            ))}

            {otherPeers.length === 0 && (
              <div className="text-[10px] text-zinc-500">Waiting for peers to join room...</div>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3.5 text-xs">
        {messages.map((msg) => (
          <div key={msg.id}>
            {msg.system ? (
              <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-zinc-400">
                {msg.text}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-zinc-300">{msg.sender}</span>
                <div className="rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-zinc-100">
                  {msg.text}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/[0.08] p-2.5"
      >
        <input
          type="text"
          autoComplete="off"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          disabled={!connected}
          placeholder={connected ? 'Message Syncplay room...' : 'Connect to chat...'}
          className="h-8 flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25 disabled:opacity-40"
        />
        <button
          type="submit"
          disabled={!connected}
          aria-label="Send message"
          className="bg-accent text-accent-fg flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>

      {showUpNext && upNextItems.length > 0 && (
        <div className="border-t border-white/[0.08] p-3">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Up Next
          </div>
          <div className="flex flex-col gap-1.5">
            {upNextItems.slice(0, 2).map((u) => (
              <button
                key={u.id}
                onClick={() => (u.libraryStatus === 'ready' ? onWatchItem(u) : onOpenItem(u))}
                className="flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-white/[0.06]"
              >
                <img src={u.poster} alt={u.title} className="h-10 w-7 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-zinc-200">{u.title}</div>
                  <div className="text-[10px] text-zinc-500">
                    {u.year} · ★ {u.rating.toFixed(1)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
