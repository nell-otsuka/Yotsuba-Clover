import { describe, expect, it } from 'vitest';
import { SyncMessage } from '../../types';
import { formatChatTime, popupMessages, startsChatGroup } from '../chat';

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

describe('popupMessages', () => {
  const msg = (id: number, sender: string, at: number, system = false) => ({
    id,
    sender,
    text: `message ${id}`,
    at,
    system,
  });

  it('shows new chat messages including own messages until they fade, respecting limit', () => {
    const messages = [
      msg(1, 'Peri', 900),
      msg(2, 'Peri', 2000),
      msg(3, 'Me', 2100),
      msg(4, 'System', 2200, true),
      msg(5, 'Peri', 2300),
      msg(6, 'Sam', 2400),
      msg(7, 'Me', 2500),
    ];
    expect(popupMessages(messages, 1000, 3000).map((m) => m.id)).toEqual([5, 6, 7]);
    expect(popupMessages(messages, 1000, 3000, 5).map((m) => m.id)).toEqual([2, 3, 5, 6, 7]);
    expect(popupMessages(messages, 1000, 8350).map((m) => m.id)).toEqual([6, 7]);
    expect(popupMessages(messages, 1000, 9000)).toEqual([]);
  });
});
