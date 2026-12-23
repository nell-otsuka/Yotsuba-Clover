import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ContinueWatchingCard } from '../ContinueWatchingCard';

const noop = () => {};

describe('ContinueWatchingCard', () => {
  it('uses sibling native buttons instead of nested buttons or role="button" divs', () => {
    const html = renderToStaticMarkup(
      <ContinueWatchingCard
        items={[
          createItem({
            id: 'cw-1',
            title: 'Dungeon Meshi',
            resumeMinutes: 12,
            runtimeMin: 24,
            resumeEpisode: 3,
            resumeSeason: 1,
          }),
        ]}
        onOpen={noop}
        onResume={noop}
      />
    );
    expect(html).not.toContain('role="button"');
    expect(html).toContain('aria-label="Open Dungeon Meshi"');
    expect(html).toContain('aria-label="Resume Dungeon Meshi"');
    // Ensure there are two distinct <button ...>...</button> elements with no nesting
    const buttonOpenCount = html.match(/<button\b/g)?.length ?? 0;
    const buttonCloseCount = html.match(/<\/button>/g)?.length ?? 0;
    expect(buttonOpenCount).toBe(2);
    expect(buttonCloseCount).toBe(2);
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/s);
  });
});
