import { useEffect, useState } from 'react';
import type { SyncMessage } from '../types';
import { DEFAULT_POPUP_LIMIT, POPUP_MS, popupMessages } from '../utils/chat';

/** The new messages to show over the video right now, while `active`. */
export function useChatPopups(
  messages: readonly SyncMessage[],
  active: boolean,
  maxMessages = DEFAULT_POPUP_LIMIT,
): SyncMessage[] {
  const [since, setSince] = useState(Infinity);
  const [, setExpired] = useState(0);

  useEffect(() => {
    setSince(active ? Date.now() : Infinity);
  }, [active]);

  const popups = active ? popupMessages(messages, since, Date.now(), maxMessages) : [];
  const nextExpiry = popups.length > 0 ? popups[0].at + POPUP_MS : null;

  useEffect(() => {
    if (nextExpiry === null) return;
    const id = window.setTimeout(() => setExpired((n) => n + 1), nextExpiry - Date.now() + 20);
    return () => window.clearTimeout(id);
  }, [nextExpiry]);

  return popups;
}
