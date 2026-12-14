import { SyncMessage } from '../../types';

/** New watch party messages, shown over the video for a few seconds. */
export function ChatPopups({ messages }: { messages: readonly SyncMessage[] }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute top-4 left-4 z-30 flex max-w-[min(360px,70%)] flex-col items-start gap-1.5"
    >
      {messages.map((message) => (
        <p
          key={message.id}
          className="rounded-xl border border-white/10 bg-black/75 px-3 py-1.5 text-sm break-words text-zinc-100 shadow-lg backdrop-blur-md"
        >
          <span className="mr-2 font-bold text-[var(--accent)]">{message.sender}</span>
          {message.text}
        </p>
      ))}
    </div>
  );
}
