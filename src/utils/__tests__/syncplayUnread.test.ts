import { describe, expect, it } from 'vitest';
import { SyncMessage } from '../../types';
import { getLatestIncomingMessageId, hasUnreadIncomingMessages } from '../syncplayUnread';

describe('syncplayUnread', () => {
  const msgs: SyncMessage[] = [
    { id: 1, sender: 'System', text: 'Joined room', time: 'Now', system: true },
    { id: 2, sender: 'Nelly', text: 'hey', time: 'Now' },
    { id: 3, sender: 'Alice', text: 'ready!', time: 'Now' },
    { id: 4, sender: 'System', text: 'Bob joined', time: 'Now', system: true },
  ];

  it('ignores system notices and messages sent by the current user', () => {
    expect(getLatestIncomingMessageId(msgs.slice(0, 2), 'Nelly')).toBeNull();
    expect(hasUnreadIncomingMessages(msgs.slice(0, 2), 'Nelly', null)).toBe(false);
  });

  it('detects unread incoming messages and clears once marked seen', () => {
    expect(getLatestIncomingMessageId(msgs, 'Nelly')).toBe(3);
    expect(hasUnreadIncomingMessages(msgs, 'Nelly', null)).toBe(true);
    expect(hasUnreadIncomingMessages(msgs, 'Nelly', 3)).toBe(false);
  });

  it('flags unread again when another incoming message arrives later', () => {
    const next = [...msgs, { id: 5, sender: 'Bob', text: 'starting?', time: 'Now' }];
    expect(hasUnreadIncomingMessages(next, 'Nelly', 3)).toBe(true);
    expect(hasUnreadIncomingMessages(next, 'Nelly', 5)).toBe(false);
  });
});
