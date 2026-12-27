import { Fragment, useEffect, useRef } from 'react';
import { Send } from 'lucide-react';
import { ChatColorButton } from '../../components/ui/ChatColorPicker';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useKeptState } from '../../hooks/useKeptState';
import type { SyncMessage, UserAccount } from '../../types';
import { formatChatTime, startsChatGroup } from '../../utils/chat';
import { resolveChatColor } from '../../utils/chatColor';

interface SyncplayChatProps {
  messages: SyncMessage[];
  currentUser?: Pick<UserAccount, 'displayName' | 'chatColor'> | null;
  assignedUsername?: string;
  onSendMessage: (text: string) => void;
  onChangeChatColor?: (chatColor: string) => void;
  placeholder?: string;
  autoFocusInput?: boolean;
  /** Message ID where the "New" unread separator should appear above. */
  unreadDividerMessageId?: number | null;
}

export function SyncplayChat({
  messages,
  currentUser,
  assignedUsername,
  onSendMessage,
  onChangeChatColor,
  placeholder = 'Send a message...',
  autoFocusInput = false,
  unreadDividerMessageId = null,
}: SyncplayChatProps) {
  // The chat closes while the room reconnects, which must not take the message with it
  const [chatInput, setChatInput] = useKeptState('chat', '');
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-3 text-xs"
      >
        {messages.length === 0 ? (
          <div className="my-auto py-6 text-center text-[11px] text-zinc-500">No messages yet</div>
        ) : (
          messages.map((msg, index) => {
            const showNewDivider =
              unreadDividerMessageId !== null && msg.id === unreadDividerMessageId;
            const divider = showNewDivider ? (
              <div
                className={`flex items-center gap-2 ${index === 0 ? 'mb-2.5' : 'my-2.5'}`}
                role="separator"
                aria-label="New messages"
              >
                <div className="bg-accent/45 h-px flex-1" />
                <span className="text-accent text-[10px] font-bold uppercase tracking-wider">
                  New
                </span>
                <div className="bg-accent/45 h-px flex-1" />
              </div>
            ) : null;

            if (msg.system) {
              return (
                <Fragment key={msg.id}>
                  {divider}
                  <div className="py-1.5 text-center text-[11px] text-zinc-500">
                    {msg.text}
                  </div>
                </Fragment>
              );
            }

            const prev = index > 0 ? messages[index - 1] : null;

            if (!showNewDivider && !startsChatGroup(prev, msg)) {
              return (
                <p
                  key={msg.id}
                  className="mt-0.5 break-words pl-[38px] leading-relaxed text-zinc-100"
                >
                  {msg.text}
                </p>
              );
            }

            const senderColor = resolveChatColor(
              msg.sender,
              msg.chatColor,
              currentUser,
              assignedUsername
            );

            return (
              <Fragment key={msg.id}>
                {divider}
                <div className={`flex gap-2.5 ${index === 0 || showNewDivider ? '' : 'mt-3'}`}>
                  <UserAvatar
                    name={msg.sender}
                    avatarUrl={msg.avatarUrl}
                    color={senderColor}
                    size="sm"
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span
                        className="truncate font-semibold"
                        style={{ color: senderColor }}
                      >
                        {msg.sender}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">
                        {formatChatTime(msg.at)}
                      </span>
                    </div>
                    <p className="break-words leading-relaxed text-zinc-100">{msg.text}</p>
                  </div>
                </div>
              </Fragment>
            );
          })
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/[0.08] p-2.5"
      >
        {onChangeChatColor && (
          <ChatColorButton value={currentUser?.chatColor} onChange={onChangeChatColor} />
        )}
        <input
          ref={inputRef}
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          onKeyUp={(e) => {
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          placeholder={placeholder}
          className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
        />
        <button
          type="submit"
          disabled={!chatInput.trim()}
          aria-label="Send Message"
          className="bg-accent text-accent-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-opacity disabled:opacity-35"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
