import { describe, expect, it } from 'vitest';
import { SyncMessage } from '../../types';
import {
  advanceLastSeenMessageId,
  getFirstUnreadIncomingMessageId,
  getLatestIncomingMessageId,
  hasUnreadIncomingMessages,
} from '../syncplayUnread';

describe('syncplayUnread', () => {
  const msgs: SyncMessage[] = [
    { id: 1, sender: 'System', text: 'Joined room', at: 0, system: true },
    { id: 2, sender: 'Mika', text: 'hey', at: 0 },
    { id: 3, sender: 'Alice', text: 'ready!', at: 0 },
    { id: 4, sender: 'System', text: 'Bob joined', at: 0, system: true },
  ];

  it('ignores system notices and messages sent by the current user', () => {
    expect(getLatestIncomingMessageId(msgs.slice(0, 2), 'Mika')).toBeNull();
    expect(hasUnreadIncomingMessages(msgs.slice(0, 2), 'Mika', null)).toBe(false);
  });

  it('detects unread incoming messages and clears once marked seen', () => {
    expect(getLatestIncomingMessageId(msgs, 'Mika')).toBe(3);
    expect(hasUnreadIncomingMessages(msgs, 'Mika', null)).toBe(true);
    expect(hasUnreadIncomingMessages(msgs, 'Mika', 3)).toBe(false);
  });

  it('flags unread again when another incoming message arrives later', () => {
    const next = [...msgs, { id: 5, sender: 'Bob', text: 'starting?', at: 0 }];
    expect(hasUnreadIncomingMessages(next, 'Mika', 3)).toBe(true);
    expect(hasUnreadIncomingMessages(next, 'Mika', 5)).toBe(false);
  });

  it('finds the first unread incoming message ID for the New divider', () => {
    const next: SyncMessage[] = [
      ...msgs,
      { id: 5, sender: 'Mika', text: 'ok', at: 0 },
      { id: 6, sender: 'Bob', text: 'first unread', at: 0 },
      { id: 7, sender: 'Alice', text: 'second unread', at: 0 },
    ];
    expect(getFirstUnreadIncomingMessageId(next, 'Mika', null)).toBe(3);
    expect(getFirstUnreadIncomingMessageId(next, 'Mika', 3)).toBe(6);
    expect(getFirstUnreadIncomingMessageId(next, 'Mika', 7)).toBeNull();
  });

  it('advances last seen ID monotonically without regressing', () => {
    expect(advanceLastSeenMessageId(null, 3)).toBe(3);
    expect(advanceLastSeenMessageId(5, 3)).toBe(5);
    expect(advanceLastSeenMessageId(5, 8)).toBe(8);
    expect(advanceLastSeenMessageId(5, null)).toBe(5);
  });

  it('matches server-assigned usernames and handles monotonic IDs aged out of buffer', () => {
    const renamedMsgs: SyncMessage[] = [
      { id: 10, sender: 'Mika_2', text: 'my renamed message', at: 0 },
      { id: 11, sender: 'Mika', text: 'someone else with original name', at: 0 },
      { id: 12, sender: 'Alice', text: 'newer message', at: 0 },
    ];
    expect(getLatestIncomingMessageId(renamedMsgs, 'Mika_2')).toBe(12);
    expect(getFirstUnreadIncomingMessageId(renamedMsgs, 'Mika_2', null)).toBe(11);
    expect(getFirstUnreadIncomingMessageId(renamedMsgs, 'Mika_2', 5)).toBe(11);
    expect(getFirstUnreadIncomingMessageId(renamedMsgs, 'Mika_2', 11)).toBe(12);
    expect(getFirstUnreadIncomingMessageId(renamedMsgs, 'Mika_2', 12)).toBeNull();
  });
});
