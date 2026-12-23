import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DetailActionBar } from '../DetailActionBar';
import { createDownload, createItem } from '../../../utils/__tests__/fixtures';

const noop = () => {};

function renderBar(itemPatch: Parameters<typeof createItem>[0], isAdmin = true) {
  return renderToStaticMarkup(
    <DetailActionBar
      item={createItem(itemPatch)}
      isMultiSeason={false}
      hasPlayableMedia={true}
      isAdmin={isAdmin}
      hasExternalPlayers={false}
      onWatchNow={noop}
      onPlayMpv={noop}
      onOpenReleases={noop}
      onDeleteTitle={noop}
      onFetchSubtitles={noop}
      onToggleInCatalog={noop}
    />
  );
}

describe('DetailActionBar Pick Release label', () => {
  it('uses Pick Release with primary accent style on Discover and Not Installed titles', () => {
    const discoverHtml = renderBar({ libraryStatus: 'discover', inWatchlist: false });
    expect(discoverHtml).toContain('Pick Release');
    expect(discoverHtml).toContain('bg-accent text-accent-fg');
    expect(discoverHtml).not.toContain('Replace Release');

    const savedHtml = renderBar({ libraryStatus: 'saved', inWatchlist: true });
    expect(savedHtml).toContain('Pick Release');
    expect(savedHtml).toContain('bg-accent text-accent-fg');
    expect(savedHtml).toContain('In Library');
  });

  it('uses Pick Release with secondary glass-pill style on installed movies and series', () => {
    const movieHtml = renderBar({ format: 'movie', libraryStatus: 'ready', sizeGB: 3.8 });
    expect(movieHtml).toContain('Pick Release');
    expect(movieHtml).toContain('glass-pill');
    expect(movieHtml).not.toContain('Replace Release');

    const seriesHtml = renderBar({ format: 'tv', libraryStatus: 'ready' });
    expect(seriesHtml).toContain('Pick Release');
    expect(seriesHtml).toContain('glass-pill');
    expect(seriesHtml).not.toContain('Replace Release');
  });

  it('shows Replacing... spinner while a replacement download is running', () => {
    const html = renderBar({
      format: 'movie',
      libraryStatus: 'ready',
      downloads: [createDownload({ format: 'movie', season: null, step: 'downloading', replacing: true })],
    });
    expect(html).toContain('Replacing...');
    expect(html).not.toContain('Pick Release');
  });
});
