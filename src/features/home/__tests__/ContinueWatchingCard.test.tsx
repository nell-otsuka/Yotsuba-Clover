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
        onWatch={noop}
        onMark={noop}
        onLeave={noop}
      />
    );
    expect(html).not.toContain('role="button"');
    expect(html).toContain('aria-label="Open Dungeon Meshi"');
    expect(html).toContain('aria-label="Resume Episode 3"');
    // Open, Resume and the menu, plus the two arrows of the row, with no nesting
    const buttonOpenCount = html.match(/<button\b/g)?.length ?? 0;
    const buttonCloseCount = html.match(/<\/button>/g)?.length ?? 0;
    expect(buttonOpenCount).toBe(5);
    expect(buttonCloseCount).toBe(5);
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/s);
  });

  it('keeps Season 0 instead of falling back to Season 1 in resume labels', () => {
    const html = renderToStaticMarkup(
      <ContinueWatchingCard
        items={[
          createItem({
            id: 'cw-s0',
            title: 'Special OVA',
            seasonsCount: 2,
            resumeMinutes: 10,
            resumeRuntimeMin: 48,
            runtimeMin: 24,
            resumeEpisode: 1,
            resumeSeason: 0,
          }),
        ]}
        onOpen={noop}
        onWatch={noop}
        onMark={noop}
        onLeave={noop}
      />
    );
    expect(html).toContain('Special 1');
    expect(html).toContain('38m left');
    expect(html).not.toContain('S1 Episode 1');
  });
});
