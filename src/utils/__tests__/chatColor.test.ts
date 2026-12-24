import { describe, expect, it } from 'vitest';
import {
  chatColorForeground,
  DEFAULT_CHAT_COLOR,
  normalizeChatColor,
  resolveChatColor,
} from '../chatColor';

describe('chatColor utilities', () => {
  it('validates hex colors and falls back to neutral default', () => {
    expect(normalizeChatColor('#38BDF8')).toBe('#38bdf8');
    expect(normalizeChatColor('  #fb7185 ')).toBe('#fb7185');
    expect(normalizeChatColor('red')).toBe(DEFAULT_CHAT_COLOR);
    expect(normalizeChatColor(undefined)).toBe(DEFAULT_CHAT_COLOR);
  });

  it('picks readable foreground contrast for light and dark colors', () => {
    expect(chatColorForeground('#e4e4e7')).toBe('#09090b');
    expect(chatColorForeground('#fbbf24')).toBe('#09090b');
    expect(chatColorForeground('#1e1b4b')).toBe('#ffffff');
  });

  it('hydrates live currentUser chatColor for own messages and falls back to stored/default for others', () => {
    const me = { displayName: 'Mika', chatColor: '#f472b6' };
    expect(resolveChatColor('mika', '#38bdf8', me)).toBe('#f472b6');
    expect(resolveChatColor('Haru', '#34d399', me)).toBe('#34d399');
    expect(resolveChatColor('Guest', undefined, me)).toBe(DEFAULT_CHAT_COLOR);
  });

  it('uses assignedUsername for live color hydration when renamed by the server', () => {
    const me = { displayName: 'Mika', chatColor: '#f472b6' };
    expect(resolveChatColor('mika_2', '#38bdf8', me, 'Mika_2')).toBe('#f472b6');
    expect(resolveChatColor('Mika', '#34d399', me, 'Mika_2')).toBe('#34d399');
    expect(resolveChatColor('Mika', '#34d399', me, '   ')).toBe('#f472b6');
    expect(resolveChatColor('Mika_2', '#38bdf8', null, 'Mika_2')).toBe('#38bdf8');
  });
});
