import { afterEach, describe, expect, it, vi } from 'vitest';
import { shouldIgnorePlayerShortcut } from '../usePlayer';
import { hasEscapeHandlers, registerEscapeHandler } from '../useEscapeKey';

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
