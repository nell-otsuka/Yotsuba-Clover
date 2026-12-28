import { useRef } from 'react';
import { useScrollEdges } from '../../hooks/useScrollEdges';
import type { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import type { UserAccount } from '../../types';
import { normalizeChatColor } from '../../utils/chatColor';
import { resolveSyncUsername } from '../../utils/syncplayUnread';
import { peerFileNote } from '../../utils/watchParty';
import { UserAvatar } from '../ui/UserAvatar';

interface SyncplayPeopleProps {
  currentUser: UserAccount;
  assignedUsername?: string;
  isReady: boolean;
  others: SyncplayPeerInfo[];
  currentFileName: string;
}

/**
 * Everyone in the room on one line that scrolls sideways. The dot is green when ready, blue
 * when ready in the Syncplay program, grey when not ready. What that means, and what someone plays, shows on hover.
 */
export function SyncplayPeople({
  currentUser,
  assignedUsername,
  isReady,
  others,
  currentFileName,
}: SyncplayPeopleProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { isDragging, update, fadeStyle } = useScrollEdges(rowRef, others);
  const effectiveUsername = resolveSyncUsername(assignedUsername, currentUser);

  return (
    <div
      ref={rowRef}
      onScroll={update}
      style={fadeStyle}
      className={`edge-fade no-scrollbar flex items-center gap-1.5 overflow-x-auto ${
        isDragging ? 'cursor-grabbing select-none' : ''
      }`}
    >
      <Pill
        name={effectiveUsername}
        avatarUrl={currentUser.avatarUrl}
        color={normalizeChatColor(currentUser.chatColor)}
        dot={isReady ? 'bg-emerald-400' : 'bg-zinc-500'}
        title={isReady ? 'Ready' : 'Not Ready'}
        self
      />
      {others.map((member) => {
        const file = peerFileNote(member, currentFileName);
        const dot = !member.isReady
          ? 'bg-zinc-500'
          : member.inApp
            ? 'bg-emerald-400'
            : 'bg-sky-400';
        const status = !member.isReady
          ? 'Not Ready'
          : member.inApp
            ? 'Ready'
            : 'Ready in the Syncplay Program';
        return (
          <Pill
            key={member.username}
            name={member.username}
            avatarUrl={member.avatarUrl}
            color={normalizeChatColor(member.chatColor)}
            dot={dot}
            title={file ? `${status}, playing ${file}` : status}
          />
        );
      })}
      {others.length === 0 && (
        <span className="shrink-0 px-1 text-[11px] text-zinc-500">
          Waiting for others to join...
        </span>
      )}
    </div>
  );
}

interface PillProps {
  name: string;
  avatarUrl?: string;
  color: string;
  /** The status dot color class. */
  dot: string;
  title: string;
  self?: boolean;
}

function Pill({ name, avatarUrl, color, dot, title, self = false }: PillProps) {
  return (
    <div
      title={title}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] py-0.5 pl-1 pr-2.5 text-[11px]"
    >
      <div className="relative shrink-0">
        <UserAvatar
          name={name}
          avatarUrl={avatarUrl}
          color={color}
          size="sm"
          className="!h-5 !w-5 !rounded-full !text-[9px]"
        />
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-surface-dim ${dot}`}
        />
      </div>
      <span
        style={{ color }}
        className={`max-w-[96px] truncate ${self ? 'font-semibold' : 'font-medium'}`}
      >
        {name}
      </span>
    </div>
  );
}
