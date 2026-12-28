import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyncMessage } from '../types';
import { getFirstUnreadIncomingMessageId } from '../utils/syncplayUnread';

interface SyncChatUnreadOptions {
  /** The chat is on screen, so its messages count as seen. */
  visible: boolean;
  messages: readonly SyncMessage[];
  username: string;
  lastSeenMessageId: number | null;
  onSeen: () => void;
}

/** Where the new messages start. Set when the chat opens, and kept until it closes. */
export function useSyncChatUnreadDivider(options: SyncChatUnreadOptions) {
  const { visible, messages, username, lastSeenMessageId, onSeen } = options;
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      wasVisibleRef.current = false;
      setUnreadDividerId(null);
      return;
    }
    if (!wasVisibleRef.current) {
      wasVisibleRef.current = true;
      setUnreadDividerId(getFirstUnreadIncomingMessageId(messages, username, lastSeenMessageId));
    }
    onSeen();
  }, [visible, messages, username, lastSeenMessageId, onSeen]);

  const clearUnreadDivider = useCallback(() => setUnreadDividerId(null), []);
  return { unreadDividerId, clearUnreadDivider };
}
