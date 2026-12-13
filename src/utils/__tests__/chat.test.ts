import { describe, expect, it } from 'vitest';
import { SyncMessage } from '../../types';
import { formatChatTime, startsChatGroup } from '../chat';

const message = (sender: string, minute: number, system = false): SyncMessage => ({
  id: minute,
  sender,
  text: 'hi',
  at: Date.UTC(2026, 11, 13, 21, minute),
  system,
});

describe('formatChatTime', () => {
  it('shows the clock time', () => {
    const at = new Date(2026, 11, 13, 21, 42).getTime();
    expect(formatChatTime(at, 'en-US').replace(/\s/g, ' ')).toBe('9:42 PM');
  });
});

describe('startsChatGroup', () => {
  it('joins messages from one person close together', () => {
    expect(startsChatGroup(message('Nelly', 0), message('nelly', 4))).toBe(false);
  });

  it('starts a new group for another person, a long pause or after a notice', () => {
    expect(startsChatGroup(null, message('Nelly', 0))).toBe(true);
    expect(startsChatGroup(message('Alice', 0), message('Nelly', 1))).toBe(true);
    expect(startsChatGroup(message('Nelly', 0), message('Nelly', 6))).toBe(true);
    expect(startsChatGroup(message('System', 0, true), message('Nelly', 1))).toBe(true);
  });
});
