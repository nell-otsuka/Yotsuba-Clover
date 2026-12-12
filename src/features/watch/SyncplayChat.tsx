import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { SyncMessage } from '../../types';

interface SyncplayChatProps {
  messages: SyncMessage[];
  currentUserName: string;
  onSendMessage: (text: string) => void;
  placeholder?: string;
  autoFocusInput?: boolean;
}

export function SyncplayChat({
  messages,
  currentUserName,
  onSendMessage,
  placeholder = 'Send a message...',
  autoFocusInput = false,
}: SyncplayChatProps) {
  const [chatInput, setChatInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (autoFocusInput) {
      inputRef.current?.focus();
    }
  }, [autoFocusInput]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendMessage(chatInput);
    setChatInput('');
  };

  const meLower = currentUserName.trim().toLowerCase();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-3 text-xs"
      >
        {messages.length === 0 ? (
          <div className="my-auto py-6 text-center text-[11px] text-zinc-500">
            No messages yet
          </div>
        ) : (
          messages.map((msg, index) => {
            if (msg.system) {
              return (
                <div
                  key={msg.id}
                  className="py-1.5 text-center text-[11px] text-zinc-500"
                >
                  {msg.text}
                </div>
              );
            }

            const prev = index > 0 ? messages[index - 1] : null;
            const grouped = Boolean(
              prev && !prev.system && prev.sender.toLowerCase() === msg.sender.toLowerCase()
            );
            const isSelf = msg.sender.toLowerCase() === meLower;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'} ${
                  grouped ? 'mt-1' : index === 0 ? '' : 'mt-3'
                }`}
              >
                {!grouped && (
                  <span className="mb-1 px-1 text-[10px] font-semibold text-zinc-400">
                    {msg.sender}
                  </span>
                )}
                <div
                  className={`max-w-[88%] break-words rounded-xl border px-2.5 py-1.5 leading-relaxed ${
                    isSelf
                      ? 'border-white/15 bg-white/[0.11] text-white'
                      : 'border-white/[0.08] bg-white/[0.05] text-zinc-100'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/[0.08] p-2.5"
      >
        <input
          ref={inputRef}
          type="text"
          autoComplete="off"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          onKeyUp={(e) => {
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          placeholder={placeholder}
          className="h-8 flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <button
          type="submit"
          disabled={!chatInput.trim()}
          aria-label="Send message"
          className="bg-accent text-accent-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-opacity disabled:opacity-35"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
