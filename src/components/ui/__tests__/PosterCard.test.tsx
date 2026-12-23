import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PosterCard } from '../PosterCard';
import { createItem } from '../../../utils/__tests__/fixtures';

const noop = () => {};

function renderCard(itemPatch: Parameters<typeof createItem>[0]) {
  return renderToStaticMarkup(
    <PosterCard
      item={createItem(itemPatch)}
      onOpen={noop}
      onQuickPlay={noop}
      onDownload={noop}
      onToggleInCatalog={noop}
    />
  );
}

describe('PosterCard upcoming title actions', () => {
  it('hides Download button while keeping Add to Library on unreleased Upcoming titles', () => {
    const html = renderCard({
      libraryStatus: 'discover',
      inWatchlist: false,
      releaseStatus: 'Upcoming',
    });
    expect(html).not.toContain('aria-label="Download"');
    expect(html).toContain('aria-label="Add to Library"');
  });

  it('keeps Download button on Releasing, Released, and Finished uninstalled titles', () => {
    for (const releaseStatus of ['Releasing', 'Released', 'Finished']) {
      const html = renderCard({
        libraryStatus: 'discover',
        inWatchlist: false,
        releaseStatus,
      });
      expect(html).toContain('aria-label="Download"');
      expect(html).toContain('aria-label="Add to Library"');
    }
  });

  it('keeps Watch Now button on installed Upcoming titles', () => {
    const html = renderCard({
      libraryStatus: 'ready',
      releaseStatus: 'Upcoming',
    });
    expect(html).toContain('aria-label="Watch Now"');
  });
});
