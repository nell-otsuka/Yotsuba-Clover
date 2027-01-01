import type { KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ManagedSubtitleTrack,
  ManualSubtitleResult,
  SeriesSubtitleState,
  SubtitleProviderStatus,
  SubtitleTargetQuery,
} from '../api/subtitlesApi';
import { subtitlesApi } from '../api/subtitlesApi';
import type { MediaItem } from '../types';
import { nameSeason } from '../utils/downloads';
import { isExtraSpecial, isMovieFormat, isSpecialSeason } from '../utils/format';
import { resolvePlayableJellyfinId } from '../utils/playbackHelpers';
import { groupEpisodesBySeason, pickDefaultSeason } from '../utils/seasons';
import { useIsOpen } from './useIsOpen';
import { listCardEpisodes, useSubtitleActions } from './useSubtitlesModalActions';
import type { SubtitleScope } from './useSubtitlesModalActions';

export interface SubtitlesModalRequestData {
  item: MediaItem;
  season?: number;
  episode?: number;
}

interface UseSubtitlesModalStateArgs {
  request: SubtitlesModalRequestData;
  subtitleSearch: boolean;
  onChanged?: (jellyfinItemId: string) => void;
  onFailed: (item: MediaItem, reason: string) => void;
}

function buildScopeTabs(
  item: MediaItem,
  season: number | undefined,
  episode: number | undefined,
  seasonCount: number
): { id: SubtitleScope; label: string }[] {
  const isSpecial =
    season !== undefined && (episode !== undefined ? isExtraSpecial(item, season, episode) : isSpecialSeason(item, season));
  const tabs: { id: SubtitleScope; label: string }[] = [{ id: 'episode', label: isSpecial ? 'This Special' : 'This Episode' }];
  // A card is no season, and its series has more than what is on it
  if (item.entryId) return [...tabs, { id: 'all', label: 'All Episodes' }];
  if (season !== undefined) {
    tabs.push({ id: 'season', label: nameSeason({ joined: item.joined }, season) });
  }
  if (seasonCount > 1) {
    tabs.push({ id: 'all', label: item.joined ? 'All Episodes' : 'All Seasons' });
  }
  return tabs;
}

function nextScopeIndex(key: string, currentIndex: number, length: number): number {
  if (key === 'ArrowRight') return (currentIndex + 1) % length;
  if (key === 'ArrowLeft') return (currentIndex - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return -1;
}

function useSubtitleSelection(
  item: MediaItem,
  initialSeason?: number,
  initialEpisode?: number
) {
  const isMovie = isMovieFormat(item.format);
  const seasons = useMemo(
    () => groupEpisodesBySeason(item.episodes).filter((g) => g.downloadedCount > 0),
    [item.episodes]
  );
  const [season, setSeason] = useState<number | undefined>(() =>
    isMovie ? undefined : (initialSeason ?? pickDefaultSeason(seasons) ?? 1)
  );
  const downloadedEpisodes = useMemo(() => {
    if (isMovie || season === undefined) return [];
    const group = seasons.find((s) => s.seasonNum === season);
    return (group?.episodes || []).filter((e) => e.downloaded);
  }, [isMovie, seasons, season]);
  const [episode, setEpisode] = useState<number | undefined>(() =>
    isMovie ? undefined : (initialEpisode ?? downloadedEpisodes[0]?.number ?? 1)
  );

  useEffect(() => {
    if (isMovie || downloadedEpisodes.length === 0) return;
    if (!downloadedEpisodes.some((e) => e.number === episode)) {
      setEpisode(downloadedEpisodes[0].number);
    }
  }, [isMovie, downloadedEpisodes, episode]);

  const jellyfinItemId = useMemo(
    () => resolvePlayableJellyfinId(item, isMovie ? undefined : episode, isMovie ? undefined : season),
    [item, isMovie, episode, season]
  );
  const targetQuery = useMemo<SubtitleTargetQuery | null>(
    () =>
      jellyfinItemId
        ? {
            tmdbId: item.tmdbId,
            format: item.format,
            jellyfinItemId,
            season: isMovie ? undefined : season,
            episode: isMovie ? undefined : episode,
          }
        : null,
    [item.tmdbId, item.format, jellyfinItemId, isMovie, season, episode]
  );

  return {
    isMovie,
    seasons,
    season,
    setSeason,
    downloadedEpisodes,
    episode,
    setEpisode,
    jellyfinItemId,
    targetQuery,
  };
}

interface GuardedQueryArgs<T> {
  reqIds: { current: Record<'state' | 'search' | 'series', number> };
  key: 'state' | 'search' | 'series';
  ready: boolean;
  setLoading: (loading: boolean) => void;
  setError: (err: string | null) => void;
  fallbackError: string;
  run: () => Promise<T>;
  onSuccess: (res: T) => void;
  onEmpty?: () => void;
  onError?: () => void;
}

async function runGuardedQuery<T>(args: GuardedQueryArgs<T>) {
  const reqId = ++args.reqIds.current[args.key];
  if (!args.ready) {
    args.onEmpty?.();
    args.setLoading(false);
    return;
  }
  args.setLoading(true);
  args.setError(null);
  try {
    const res = await args.run();
    if (args.reqIds.current[args.key] === reqId) args.onSuccess(res);
  } catch (err) {
    if (args.reqIds.current[args.key] !== reqId) return;
    args.onError?.();
    args.setError(err instanceof Error ? err.message : args.fallbackError);
  } finally {
    if (args.reqIds.current[args.key] === reqId) args.setLoading(false);
  }
}

function useSubtitleQueries(args: {
  seriesJellyfinId?: string;
  /** Only these of the series. */
  cardEpisodes?: string;
  scope: SubtitleScope;
  season: number | undefined;
  targetQuery: SubtitleTargetQuery | null;
  subtitleSearch: boolean;
}) {
  const [providers, setProviders] = useState<SubtitleProviderStatus[]>([]);
  const [tracks, setTracks] = useState<ManagedSubtitleTrack[]>([]);
  const [seriesState, setSeriesState] = useState<SeriesSubtitleState | null>(null);
  const [loadingSeriesState, setLoadingSeriesState] = useState(false);
  const [results, setResults] = useState<ManualSubtitleResult[]>([]);
  const [languageFilter, setLanguageFilter] = useState('all');
  const [loadingState, setLoadingState] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const reqIds = useRef<Record<'state' | 'search' | 'series', number>>({ state: 0, search: 0, series: 0 });
  const { seriesJellyfinId, cardEpisodes, scope, season, targetQuery, subtitleSearch } = args;

  const loadState = useCallback(
    () =>
      runGuardedQuery({
        reqIds, key: 'state', ready: Boolean(targetQuery), setLoading: setLoadingState, setError,
        fallbackError: 'Could not load the subtitles',
        run: () => subtitlesApi.getState(targetQuery!),
        onEmpty: () => setTracks([]),
        onSuccess: (res) => { setProviders(res.providers); setTracks(res.tracks); },
      }),
    [targetQuery]
  );

  const runSearch = useCallback(
    () =>
      runGuardedQuery({
        reqIds, key: 'search', ready: Boolean(targetQuery), setLoading: setSearching, setError: setSearchError,
        fallbackError: 'Subtitle search failed',
        run: () => subtitlesApi.search(targetQuery!),
        onEmpty: () => setResults([]),
        onError: () => setResults([]),
        onSuccess: (res) => { setResults(res.results); if (res.providers.length > 0) setProviders(res.providers); },
      }),
    [targetQuery]
  );

  const loadSeriesState = useCallback(() => {
    if (!seriesJellyfinId || scope === 'episode') return Promise.resolve();
    return runGuardedQuery({
      reqIds, key: 'series', ready: true, setLoading: setLoadingSeriesState, setError,
      fallbackError: 'Could not load the subtitles',
      run: () => subtitlesApi.getSeriesState(seriesJellyfinId, scope === 'season' ? season : undefined, cardEpisodes),
      onSuccess: setSeriesState,
    });
  }, [seriesJellyfinId, cardEpisodes, scope, season]);

  useEffect(() => { setLanguageFilter('all'); void loadState(); if (subtitleSearch) void runSearch(); }, [loadState, runSearch, subtitleSearch]);
  useEffect(() => { if (scope !== 'episode') void loadSeriesState(); }, [scope, loadSeriesState]);

  return {
    providers, tracks, setTracks, seriesState, setSeriesState, loadingSeriesState,
    results, setResults, languageFilter, setLanguageFilter, loadingState, searching,
    error, setError, searchError, setSearchError, loadState, runSearch, loadSeriesState,
  };
}

/** Coordinates scope, target selection, fetching, filtering, and mutations for SubtitlesModal. */
export function useSubtitlesModalState({
  request: { item, season: initialSeason, episode: initialEpisode },
  subtitleSearch,
  onChanged,
  onFailed,
}: UseSubtitlesModalStateArgs) {
  const isOpenRef = useIsOpen();
  const selection = useSubtitleSelection(item, initialSeason, initialEpisode);
  const [scope, setScope] = useState<SubtitleScope>('episode');
  const tabRefs = useRef<Partial<Record<SubtitleScope, HTMLButtonElement | null>>>({});
  const totalDownloaded = useMemo(
    () => selection.seasons.reduce((sum, s) => sum + s.downloadedCount, 0),
    [selection.seasons]
  );
  const canBatchScope = !selection.isMovie && Boolean(item.jellyfinId) && totalDownloaded > 1;
  const scopeTabs = useMemo(
    () => buildScopeTabs(item, selection.season, selection.episode, selection.seasons.length),
    [item, selection.season, selection.episode, selection.seasons.length]
  );
  const cardEpisodes = useMemo(() => listCardEpisodes(item), [item]);
  const queries = useSubtitleQueries({
    seriesJellyfinId: item.jellyfinId,
    cardEpisodes,
    scope,
    season: selection.season,
    targetQuery: selection.targetQuery,
    subtitleSearch,
  });

  const activeItemIdRef = useRef<string | null>(selection.jellyfinItemId);
  activeItemIdRef.current = selection.jellyfinItemId;
  const scopeRef = useRef<SubtitleScope>(scope);
  scopeRef.current = scope;
  const seasonRef = useRef<number | undefined>(selection.season);
  seasonRef.current = selection.season;
  const canBatchScopeRef = useRef(canBatchScope);
  canBatchScopeRef.current = canBatchScope;
  const loadStateRef = useRef(queries.loadState);
  loadStateRef.current = queries.loadState;
  const loadSeriesStateRef = useRef(queries.loadSeriesState);
  loadSeriesStateRef.current = queries.loadSeriesState;

  const actions = useSubtitleActions({
    item, cardEpisodes, season: selection.season, jellyfinItemId: selection.jellyfinItemId,
    targetQuery: selection.targetQuery, scope, isOpenRef, activeItemIdRef, scopeRef, seasonRef,
    canBatchScopeRef, loadStateRef, loadSeriesStateRef, setTracks: queries.setTracks,
    setSeriesState: queries.setSeriesState, setResults: queries.setResults,
    setError: queries.setError, setSearchError: queries.setSearchError, onChanged, onFailed,
  });

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const r of queries.results) if (r.language) set.add(r.language);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [queries.results]);
  const filteredResults = useMemo(
    () => queries.languageFilter === 'all' ? queries.results : queries.results.filter((r) => r.language === queries.languageFilter),
    [queries.results, queries.languageFilter]
  );

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (scopeTabs.length < 2) return;
    const nextIndex = nextScopeIndex(e.key, scopeTabs.findIndex((t) => t.id === scope), scopeTabs.length);
    if (nextIndex === -1) return;
    e.preventDefault();
    const nextTab = scopeTabs[nextIndex];
    setScope(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  return {
    ...selection, ...queries, ...actions,
    scope, setScope, tabRefs, canBatchScope, scopeTabs,
    languages, filteredResults, handleTabKeyDown,
  };
}
