import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ServiceHealth } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';
import { SystemView } from '../SystemView';

const noop = () => {};

const SAMPLE_SERVICES: ServiceHealth[] = [
  {
    id: 'jellyfin',
    name: 'Jellyfin',
    role: 'Streaming Server',
    status: 'healthy',
    detail: 'Connected',
    metricLabel: 'Streams',
    metric: '1 active',
  },
  {
    id: 'vpn',
    name: 'Gluetun',
    role: 'WireGuard VPN',
    status: 'healthy',
    detail: 'Tunnel up',
    metricLabel: 'Region',
    metric: 'NL',
  },
];

function renderView(overrides: Partial<Parameters<typeof SystemView>[0]> = {}) {
  const readyItems = [
    createItem({
      id: 'a1',
      tmdbId: 1,
      category: 'anime',
      format: 'anime-series',
      title: 'Frieren',
      sizeGB: 28.4,
      installedEpisodes: 1,
      lastPlayedAt: '2026-12-20T00:00:00.000Z',
    }),
    createItem({
      id: 'm1',
      tmdbId: 2,
      category: 'movies',
      format: 'movie',
      title: 'Interstellar',
      sizeGB: 18.2,
    }),
    createItem({
      id: 't1',
      tmdbId: 3,
      category: 'tv',
      format: 'tv',
      title: 'Severance',
      sizeGB: 14.0,
      installedEpisodes: 2,
    }),
  ];

  return renderToStaticMarkup(
    <SystemView
      isAdmin={true}
      canSwitchVpn={false}
      services={SAMPLE_SERVICES}
      seasonsMatch={true}
      freeSpaceGB={120}
      totalSpaceGB={500}
      readyItems={readyItems}
      libraryItems={readyItems}
      onSwitchVpn={noop}
      onScanJellyfin={noop}
      onSyncProwlarr={noop}
      onMatchSeasons={noop}
      onOpenReleases={noop}
      onDeleteTitle={noop}
      onOpenItem={noop}
      {...overrides}
    />
  );
}

describe('SystemView', () => {
  it('renders service health cards before Host Media Storage', () => {
    const html = renderView();
    const serviceIdx = html.indexOf('Jellyfin');
    const storageIdx = html.indexOf('Host Media Storage');
    expect(serviceIdx).toBeGreaterThan(-1);
    expect(storageIdx).toBeGreaterThan(-1);
    expect(serviceIdx).toBeLessThan(storageIdx);
  });

  it('renders category breakdown tooltips, summary counts, and manager controls', () => {
    const html = renderView();
    expect(html).toContain('3');
    expect(html).toContain('titles');
    expect(html).toContain('60.6 GB');
    expect(html).toContain('120.0 GB free / 500 GB');
    expect(html).toContain('Anime: 28.4 GB');
    expect(html).toContain('Movies: 18.2 GB');
    expect(html).toContain('TV: 14.0 GB');
    expect(html).toContain('Other files:');
    expect(html).toContain('Free space:');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
    expect(html).toContain('Pick Release');
    expect(html).toContain('Delete');
    expect(html).toContain('Anime Series · 1 Episode');
    expect(html).toContain('TV Series · 2 Episodes');
    expect(html).toContain('Movie');
    expect(html).toContain('Never watched');
  });

  it('shows top 6 by default and displays Show all toggle when more than 6 titles exist', () => {
    const many = Array.from({ length: 8 }, (_, idx) =>
      createItem({
        id: `item-${idx}`,
        tmdbId: idx + 1,
        title: `Show ${idx + 1}`,
        sizeGB: 20 - idx,
      })
    );
    const html = renderView({ readyItems: many, libraryItems: many });
    expect(html).toContain('Show 1');
    expect(html).toContain('Show 6');
    expect(html).not.toContain('Show 7');
    expect(html).toContain('Show All (8 titles)');
  });

  it('handles unavailable disk metrics gracefully while keeping storage manager rows and raw media total', () => {
    const html = renderView({ totalSpaceGB: 0, freeSpaceGB: 0 });
    expect(html).toContain('Disk space unavailable');
    expect(html).toContain('60.6 GB');
    expect(html).toContain('Frieren');
    expect(html).toContain('Pick Release');
    expect(html).not.toContain('Other files:');
  });

  it('shows unclamped media total in the header when raw media exceeds reported used disk space', () => {
    const html = renderView({ totalSpaceGB: 100, freeSpaceGB: 90 });
    expect(html).toContain('60.6 GB');
    expect(html).toContain('90.0 GB free / 100 GB');
  });

  it('hides Pick Release and Delete buttons for non-admins', () => {
    const html = renderView({ isAdmin: false });
    expect(html).not.toContain('Pick Release');
    expect(html).not.toContain('Delete');
    expect(html).toContain('Frieren');
  });
});
