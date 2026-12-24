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
    const me = { displayName: 'Nelly', chatColor: '#f472b6' };
    expect(resolveChatColor('nelly', '#38bdf8', me)).toBe('#f472b6');
    expect(resolveChatColor('Peri', '#34d399', me)).toBe('#34d399');
    expect(resolveChatColor('Guest', undefined, me)).toBe(DEFAULT_CHAT_COLOR);
  });

  it('uses assignedUsername for live color hydration when renamed by the server', () => {
    const me = { displayName: 'Nelly', chatColor: '#f472b6' };
    expect(resolveChatColor('nelly_2', '#38bdf8', me, 'Nelly_2')).toBe('#f472b6');
    expect(resolveChatColor('Nelly', '#34d399', me, 'Nelly_2')).toBe('#34d399');
    expect(resolveChatColor('Nelly', '#34d399', me, '   ')).toBe('#f472b6');
    expect(resolveChatColor('Nelly_2', '#38bdf8', null, 'Nelly_2')).toBe('#38bdf8');
  });
});
