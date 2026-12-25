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
      isSeen={false}
      onStopRewatch={() => {}}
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

  it('hides Pick Release and promotes Add to Library on unreleased Upcoming titles', () => {
    const html = renderBar({
      libraryStatus: 'discover',
      inWatchlist: false,
      releaseStatus: 'Upcoming',
    });
    expect(html).not.toContain('Pick Release');
    expect(html).toContain('Add to Library');
    expect(html).toContain('bg-accent text-accent-fg');
    expect(html).toContain('rounded-xl border ');
    expect(html).toContain('border-transparent');
  });

  it('uses canonical ActionMenu for overflow actions on ready and saved titles', () => {
    const readyHtml = renderBar({ format: 'tv', libraryStatus: 'ready', jellyfinId: 'jf-1' });
    expect(readyHtml).toContain('aria-label="More actions"');
    expect(readyHtml).toContain('aria-haspopup="menu"');
    expect(readyHtml).toContain('h-11 w-11');

    const savedHtml = renderToStaticMarkup(
      <DetailActionBar
        item={createItem({ libraryStatus: 'saved', inWatchlist: true, tmdbId: 42 })}
        isMultiSeason={false}
        hasPlayableMedia={false}
        isAdmin={true}
        hasExternalPlayers={false}
        isSeen={false}
        onStopRewatch={() => {}}
        onWatchNow={noop}
        onPlayMpv={noop}
        onOpenReleases={noop}
        onOpenArtwork={noop}
        onDeleteTitle={noop}
        onFetchSubtitles={noop}
        onToggleInCatalog={noop}
      />
    );
    expect(savedHtml).toContain('aria-label="More actions"');
    expect(savedHtml).not.toContain('Change Artwork');
  });

  it('hides Pick Release and promotes In Library on saved Upcoming titles', () => {
    const html = renderBar({
      libraryStatus: 'saved',
      inWatchlist: true,
      releaseStatus: 'Upcoming',
    });
    expect(html).not.toContain('Pick Release');
    expect(html).toContain('In Library');
    expect(html).not.toContain('bg-accent text-accent-fg');
    expect(html).toContain('border-white/25 bg-white/15');
    expect(html).toContain('text-sm font-semibold text-white');
  });

  it('handles lowercase upcoming status on uninstalled titles', () => {
    const html = renderBar({
      libraryStatus: 'discover',
      inWatchlist: false,
      releaseStatus: 'upcoming',
    });
    expect(html).not.toContain('Pick Release');
    expect(html).toContain('Add to Library');
  });

  it('keeps Pick Release on already-installed Upcoming titles', () => {
    const html = renderBar({
      libraryStatus: 'ready',
      releaseStatus: 'Upcoming',
    });
    expect(html).toContain('Pick Release');
  });

  it('keeps Pick Release for Releasing, Released, and Finished uninstalled titles', () => {
    for (const releaseStatus of ['Releasing', 'Released', 'Finished']) {
      const html = renderBar({
        libraryStatus: 'discover',
        inWatchlist: false,
        releaseStatus,
      });
      expect(html).toContain('Pick Release');
      expect(html).toContain('bg-accent text-accent-fg');
    }
  });
});
