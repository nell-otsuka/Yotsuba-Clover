import { describe, expect, it } from 'vitest';
import { resolveFullscreenContainer } from '../useFullscreenContainer';

describe('resolveFullscreenContainer', () => {
  it('returns fullscreenElement when present and falls back to body', () => {
    const body = { tagName: 'BODY' } as unknown as HTMLElement;
    const player = { tagName: 'DIV' } as unknown as Element;

    expect(resolveFullscreenContainer({ fullscreenElement: player, body })).toBe(player);
    expect(resolveFullscreenContainer({ fullscreenElement: null, body })).toBe(body);
    expect(resolveFullscreenContainer({ fullscreenElement: null, body: null })).toBeNull();
    expect(resolveFullscreenContainer(undefined)).toBeNull();
  });
});
