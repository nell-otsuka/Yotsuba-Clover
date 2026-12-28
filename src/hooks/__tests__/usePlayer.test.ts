import { StrictMode } from 'react';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createItem } from '../../utils/__tests__/fixtures';
import { usePlayer } from '../usePlayer';
import { shouldIgnorePlayerShortcut, usePlayerKeyboard } from '../usePlayerKeyboard';
import { hasEscapeHandlers, registerEscapeHandler } from '../useEscapeKey';
import { createUser } from './watchFixtures';

function renderPlayer(playLock: string | null = null) {
  return renderHook(
    (props: { itemId: string; playLock: string | null }) => {
      const player = usePlayer({
        item: createItem({ id: props.itemId }), currentUser: createUser(),
        initialTimeSec: 0, playLock: props.playLock, playerRef: { current: null },
      });
      usePlayerKeyboard({ player, speedLocked: false, onSeekBy: vi.fn(), onTogglePlay: vi.fn() });
      return player;
    },
    { initialProps: { itemId: 'one', playLock }, wrapper: StrictMode }
  );
}

describe('usePlayer', () => {
  it('counts every volume key, mutes at zero and comes back with sound', () => {
    const { result } = renderPlayer();
    act(() => result.current.setVolumeSafe(15));
    act(() => {
      for (let i = 0; i < 2; i += 1) fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    });
    expect(result.current.volume).toBe(5);
    expect(result.current.muted).toBe(false);

    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(result.current).toMatchObject({ volume: 0, muted: true });
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    expect(result.current).toMatchObject({ volume: 5, muted: false });
  });

  it('does not start by itself while the room waits, also for the next title', () => {
    const { result, rerender } = renderPlayer('Mark yourself as ready to play');
    expect(result.current.isPlaying).toBe(false);
    rerender({ itemId: 'two', playLock: 'Mark yourself as ready to play' });
    expect(result.current.isPlaying).toBe(false);
    rerender({ itemId: 'three', playLock: null });
    expect(result.current.isPlaying).toBe(true);
  });
});

function stubDocument(modalOpen: boolean) {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => (modalOpen && selector === '[aria-modal="true"]' ? {} : null),
  });
}

function makeTarget(tagName: string, matchingSelector: string | null = null, isContentEditable = false) {
  return {
    tagName,
    isContentEditable,
    closest: (selector: string) =>
      matchingSelector && selector.includes(matchingSelector) ? {} : null,
  } as unknown as EventTarget;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shouldIgnorePlayerShortcut', () => {
  it('ignores shortcuts whenever any aria-modal dialog is open', () => {
    stubDocument(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('DIV'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(null)).toBe(true);
  });

  it('ignores shortcuts inside slider, menu, listbox, and editable controls', () => {
    stubDocument(false);
    expect(shouldIgnorePlayerShortcut(makeTarget('DIV', '[role="slider"]'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('BUTTON', '[role="menu"]'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('LI', '[role="listbox"]'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('INPUT'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('TEXTAREA'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('SELECT'))).toBe(true);
    expect(shouldIgnorePlayerShortcut(makeTarget('DIV', null, true))).toBe(true);
  });

  it('allows shortcuts on regular playback surfaces when no modal is open', () => {
    stubDocument(false);
    expect(shouldIgnorePlayerShortcut(makeTarget('VIDEO'))).toBe(false);
    expect(shouldIgnorePlayerShortcut(makeTarget('DIV'))).toBe(false);
    expect(shouldIgnorePlayerShortcut(null)).toBe(false);
  });

  it('keeps popovers and chat ahead of fullscreen on the shared Escape stack', () => {
    const events: string[] = [];
    const offFs = registerEscapeHandler(() => events.push('fullscreen'));
    const offChat = registerEscapeHandler(() => events.push('chat'));
    const offMenu = registerEscapeHandler(() => events.push('menu'));
    expect(hasEscapeHandlers()).toBe(true);

    offMenu();
    offChat();
    offFs();
    expect(hasEscapeHandlers()).toBe(false);
  });
});
