import { MEDIA_FROST_PILL_CLASS } from '../../components/ui/overlayClasses';
import type { SyncMessage, UserAccount } from '../../types';
import { resolveChatColor } from '../../utils/chatColor';

interface ChatPopupsProps {
  messages: readonly SyncMessage[];
  currentUser?: Pick<UserAccount, 'displayName' | 'chatColor'> | null;
  assignedUsername?: string;
}

/** New watch party messages, shown over the video for a few seconds. */
export function ChatPopups({ messages, currentUser, assignedUsername }: ChatPopupsProps) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute top-4 left-4 pointer-coarse:top-16 z-30 flex max-w-[min(360px,70%)] flex-col items-start gap-1.5"
    >
      {messages.map((message) => {
        const color = resolveChatColor(
          message.sender,
          message.chatColor,
          currentUser,
          assignedUsername
        );
        return (
          <p
            key={message.id}
            className={`rounded-xl border border-white/10 ${MEDIA_FROST_PILL_CLASS} px-3 py-1.5 text-sm break-words text-zinc-100 shadow-lg`}
          >
            <span className="mr-2 font-bold" style={{ color }}>
              {message.sender}
            </span>
            {message.text}
          </p>
        );
      })}
    </div>
  );
}
