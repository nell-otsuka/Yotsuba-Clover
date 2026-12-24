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
  it('hides Pick Release button while keeping Add to Library on unreleased Upcoming titles', () => {
    const html = renderCard({
      libraryStatus: 'discover',
      inWatchlist: false,
      releaseStatus: 'Upcoming',
    });
    expect(html).not.toContain('aria-label="Download"');
    expect(html).not.toContain('aria-label="Pick Release"');
    expect(html).toContain('aria-label="Add to Library"');
  });

  it('shows Pick Release button on Releasing, Released, and Finished uninstalled titles', () => {
    for (const releaseStatus of ['Releasing', 'Released', 'Finished']) {
      const html = renderCard({
        libraryStatus: 'discover',
        inWatchlist: false,
        releaseStatus,
      });
      expect(html).not.toContain('aria-label="Download"');
      expect(html).toContain('aria-label="Pick Release"');
      expect(html).toContain('title="Pick Release"');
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

  it('uses stretched sibling button pattern with keyboard focus affordances', () => {
    const html = renderCard({
      title: 'Frieren',
      libraryStatus: 'discover',
      inWatchlist: false,
      releaseStatus: 'Released',
    });
    expect(html).not.toContain('role="button"');
    expect(html).toContain('aria-label="Open Frieren"');
    expect(html).toContain('group-has-[:focus-visible]:opacity-100');
    expect(html).not.toContain('group-focus-within:opacity-100');
    expect(html).toContain('focus-visible:ring-2');
    expect(html).toContain('transition-[border-color,box-shadow]');
    expect(html).not.toContain('transition-all');
  });
});
