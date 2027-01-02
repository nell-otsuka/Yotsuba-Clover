import { describe, expect, it, vi } from 'vitest';
import type { EpisodeItem, MediaItem } from '../../../types';
import { FULL_HOST, readFeatures } from '../../../utils/features';
import { groupForDisplay } from '../../../utils/seasons';
import { buildEpisodeContextActions, buildSeasonContextActions } from '../episodeMenuActions';
import {
  buildTitleContextActions,
  type TitleMenuEnv,
} from '../titleMenuActions';

const features = readFeatures(FULL_HOST);
const viewerFeatures = readFeatures({ ...FULL_HOST, services: ['seerr'] });

function createEnv(overrides: Partial<TitleMenuEnv> = {}): TitleMenuEnv {
  return {
    isAdmin: true,
    hasExternalPlayers: false,
    onOpen: vi.fn(),
    onWatch: vi.fn(),
    onWatchEpisode: vi.fn(),
    onRewatch: vi.fn(),
    onStopRewatch: vi.fn(),
    onMark: vi.fn(),
    onLeaveContinueWatching: vi.fn(),
    onOpenReleases: vi.fn(),
    onToggleInCatalog: vi.fn(),
    onOpenArtwork: vi.fn(),
    onEditCollections: vi.fn(),
    onChangeLink: vi.fn(),
    onFetchSubtitles: vi.fn(),
    onDeleteTitle: vi.fn(),
    onDeleteSeason: vi.fn(),
    ...overrides,
  };
}

function createItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'jf-1',
    jellyfinId: 'jf-1',
    tmdbId: 50,
    category: 'anime',
    format: 'anime-series',
    title: 'Harbour Lights',
    year: '2026',
    rating: 8.2,
    poster: '',
    backdrop: '',
    overview: '',
    genres: ['Drama'],
    runtimeMin: 24,
    releaseStatus: 'Finished',
    studio: '',
    installedEpisodes: 4,
    sizeGB: 4.5,
    libraryStatus: 'ready',
    inWatchlist: true,
    cast: [],
    ...overrides,
  };
}

function createEpisode(number: number, overrides: Partial<EpisodeItem> = {}): EpisodeItem {
  return {
    season: 1,
    number,
    title: `Episode ${number}`,
    overview: '',
    durationMin: 24,
    airDate: '2026-01-01',
    still: '',
    downloaded: true,
    watched: false,
    ...overrides,
  };
}

describe('titleMenuActions', () => {
  it('offers full management actions for an installed admin title and hides admin items for members', () => {
    const item = createItem({ entryId: 12, resumeEpisode: 2, resumeSeason: 1, resumeMinutes: 10 });
    const adminLabels = buildTitleContextActions(item, createEnv({ hasExternalPlayers: true }), features).map((a) => a.label);
    expect(adminLabels).toEqual([
      'Resume Episode 2',
      'Open in MPV',
      'Open Details',
      'Rewatch',
      'Mark as Watched',
      'Mark as Not Watched',
      'Pick Release',
      'Change Artwork',
      'Edit Collections',
      'Change Link',
      'Manage Subtitles',
      'Delete Files (4.5 GB)',
    ]);

    const memberLabels = buildTitleContextActions(item, createEnv({ isAdmin: false }), viewerFeatures).map((a) => a.label);
    expect(memberLabels).toEqual([
      'Resume Episode 2',
      'Open Details',
      'Rewatch',
      'Mark as Watched',
      'Mark as Not Watched',
    ]);
  });

  it('uses Continue Watching and automatic download actions where applicable', () => {
    const item = createItem({
      releaseStatus: 'Releasing',
      resumeEpisode: 3,
      resumeSeason: 1,
    });
    const toggle = vi.fn();
    const labels = buildTitleContextActions(
      item,
      createEnv({ automatic: { isKnown: true, isOn: () => false, toggle } }),
      features,
      { isContinueWatching: true }
    ).map((a) => a.label);

    expect(labels).toContain('Mark Episode 3 as Watched');
    expect(labels).toContain('Remove from Continue Watching');
    expect(labels).toContain('Download Automatically');
  });

  it('hides Pick Release on unreleased or unlisted-only AniList saved titles', () => {
    const unlistedCard = createItem({
      id: 'al-3',
      entryId: 3,
      jellyfinId: undefined,
      libraryStatus: 'saved',
      installedEpisodes: 0,
      episodes: [createEpisode(1, { downloaded: false, unlisted: true, season: undefined, place: 1 })],
    });
    const labels = buildTitleContextActions(unlistedCard, createEnv(), features).map((a) => a.label);
    expect(labels).not.toContain('Pick Release');
    expect(labels).toContain('Remove from Library');
    expect(labels).toContain('Change Artwork');
    expect(labels).toContain('Edit Collections');
    expect(labels).toContain('Change Link');
  });

  it('builds season and episode actions while skipping unlisted episodes', () => {
    const ep1 = createEpisode(1, { watched: true });
    const ep2 = createEpisode(2, { downloaded: true, watched: false });
    const unlisted = createEpisode(3, { downloaded: false, unlisted: true, season: undefined, place: 3 });
    const item = createItem({ episodes: [ep1, ep2, unlisted] });
    const [group] = groupForDisplay(item);
    const onSelectEpisode = vi.fn();
    const onFetchSubtitles = vi.fn();
    const env = createEnv({ hasExternalPlayers: true, onFetchSubtitles });

    const seasonLabels = buildSeasonContextActions(item, group, env, features, { onOpenSeason: vi.fn() }).map((a) => a.label);
    expect(seasonLabels).toEqual([
      'Watch Episode 2',
      'Open in MPV',
      'Open Season 1',
      'Mark as Watched',
      'Mark as Not Watched',
      'Rewatch',
      'Pick Release',
      'Manage Subtitles',
    ]);

    expect(buildEpisodeContextActions(item, unlisted, [ep1, ep2], env, features, {
      isPlaying: false,
      canPick: true,
      onSelectEpisode,
    })).toEqual([]);

    const episodeActions = buildEpisodeContextActions(item, ep2, [ep1], env, features, {
      isPlaying: false,
      canPick: false,
      onSelectEpisode,
    });
    expect(episodeActions.map((a) => a.label)).toEqual([
      'Play Episode',
      'Open in MPV',
      'Mark as Watched',
      'Pick Release',
      'Manage Subtitles',
    ]);
    episodeActions[4].onSelect();
    expect(onFetchSubtitles).toHaveBeenCalledWith(item, 1, 2);
  });
});
