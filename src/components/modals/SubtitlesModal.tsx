import { KeyboardEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  RefreshCw,
  Subtitles,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '../../api/client';
import { resolvePlayableJellyfinId } from '../../api/playbackApi';
import {
  ManagedSubtitleTrack,
  ManualSubtitleResult,
  SeriesSubtitleState,
  SeriesSubtitleTrack,
  SubtitleProviderStatus,
  subtitlesApi,
} from '../../api/subtitlesApi';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useIsOpen } from '../../hooks/useIsOpen';
import { usePresence } from '../../hooks/usePresence';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { formatSeason, isMovieFormat } from '../../utils/format';
import { deleteSubtitleRequest } from '../../utils/confirmations';
import { groupEpisodesBySeason, pickDefaultSeason } from '../../utils/seasons';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';
import { ToggleSwitch } from '../ui/ToggleSwitch';
import { ConfirmRequest } from './ConfirmDialog';
import { ModalShell } from './ModalShell';

export interface SubtitlesModalRequest {
  item: MediaItem;
  season?: number;
  episode?: number;
}

interface SubtitlesModalProps {
  request: SubtitlesModalRequest | null;
  onClose: () => void;
  onChanged?: (jellyfinItemId: string) => void;
  onAskConfirm: (request: ConfirmRequest) => void;
  /** Something went wrong after this was closed. */
  onFailed: (item: MediaItem, reason: string) => void;
}

const FIT_LABELS: Partial<Record<NonNullable<ManagedSubtitleTrack['fit']>, string>> = {
  fits: 'In Sync',
  fixed: 'Timing Fixed',
  wrong: 'Does Not Fit',
};

type SubtitleScope = 'episode' | 'season' | 'all';

function TriStateToggle({
  state,
  disabled,
  onClick,
  ariaLabel,
  title,
}: {
  state: 'on' | 'mixed' | 'off';
  disabled?: boolean;
  onClick: () => void;
  ariaLabel: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-50 ${
        state === 'on' ? 'bg-accent' : state === 'mixed' ? 'bg-accent/45' : 'bg-white/15'
      }`}
    >
      <div
        className={`h-5 w-5 rounded-full transition-transform ${
          state === 'on'
            ? 'translate-x-4 bg-black'
            : state === 'mixed'
              ? 'translate-x-2 bg-white'
              : 'translate-x-0 bg-zinc-400'
        }`}
      />
    </button>
  );
}

function formatProviderWarning(p: SubtitleProviderStatus): string {
  const reason =
    p.status === 'DownloadLimitExceeded'
      ? 'Daily limit reached'
      : p.status === 'AuthenticationError'
        ? 'Login failed'
        : p.status === 'HTTPError'
          ? 'Unavailable'
          : p.status;
  return p.retry ? `${reason} (${p.retry})` : reason;
}

function ProviderWarningBadge({ provider }: { provider: SubtitleProviderStatus }) {
  const warning = formatProviderWarning(provider);
  const tooltipId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<'left' | 'right'>('left');
  const [shiftX, setShiftX] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEscapeKey(focused && !dismissed, () => setDismissed(true));

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tooltip = tooltipRef.current;
    if (!trigger || !tooltip) return;
    const triggerRect = trigger.getBoundingClientRect();
    const tooltipWidth = tooltip.getBoundingClientRect().width;
    const boundary = trigger.closest('[role="dialog"]') ?? trigger.parentElement?.parentElement;
    const boundRect = boundary
      ? boundary.getBoundingClientRect()
      : { left: 0, right: window.innerWidth };
    const margin = 12;

    if (triggerRect.left + tooltipWidth <= boundRect.right - margin) {
      setPlacement('left');
      setShiftX(null);
    } else if (triggerRect.right - tooltipWidth >= boundRect.left + margin) {
      setPlacement('right');
      setShiftX(null);
    } else {
      const clampedLeft = Math.max(
        boundRect.left + margin,
        boundRect.right - margin - tooltipWidth
      );
      setPlacement('left');
      setShiftX(Math.round(clampedLeft - triggerRect.left));
    }
  }, []);

  const showTooltip = () => {
    setDismissed(false);
    updatePosition();
  };

  return (
    <span className="inline-flex items-center gap-1.5 text-amber-300">
      <span className="group relative inline-flex items-center">
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${provider.name} warning`}
          aria-describedby={tooltipId}
          onMouseEnter={showTooltip}
          onMouseLeave={() => setDismissed(false)}
          onFocus={() => {
            setFocused(true);
            showTooltip();
          }}
          onBlur={() => {
            setFocused(false);
            setDismissed(false);
          }}
          className="inline-flex items-center rounded p-0.5 text-amber-400 transition-colors hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
        >
          <AlertTriangle className="h-3 w-3" />
        </button>
        <span
          ref={tooltipRef}
          id={tooltipId}
          role="tooltip"
          style={shiftX !== null ? { left: `${shiftX}px` } : undefined}
          className={`pointer-events-none absolute top-full z-40 mt-1.5 w-max max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal rounded-lg border border-white/15 bg-[#111117] px-2.5 py-1 text-[11px] font-medium text-amber-200 shadow-xl transition-opacity duration-150 sm:whitespace-nowrap ${
            shiftX === null ? (placement === 'right' ? 'right-0' : 'left-0') : ''
          } ${
            dismissed
              ? 'opacity-0'
              : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }`}
        >
          {warning}
        </span>
      </span>
      <span>{provider.name}</span>
    </span>
  );
}

export function SubtitlesModal({
  request,
  onClose,
  onChanged,
  onAskConfirm,
  onFailed,
}: SubtitlesModalProps) {
  const lastRequest = useRef(request);
  if (request) lastRequest.current = request;
  const { mounted, closing } = usePresence(Boolean(request), 140);
  if (!lastRequest.current) return null;

  const shown = lastRequest.current;
  const managerKey = `${shown.item.id}:${shown.season ?? ''}:${shown.episode ?? ''}`;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabelledBy="subtitles-modal-title"
      panelClassName="flex h-full w-full max-w-3xl flex-col overflow-hidden border-white/15 bg-[#111117] shadow-2xl sm:h-[min(88dvh,780px)] sm:rounded-2xl sm:border"
    >
      <SubtitlesManager
        key={managerKey}
        request={shown}
        onClose={onClose}
        onChanged={onChanged}
        onAskConfirm={onAskConfirm}
        onFailed={onFailed}
      />
    </ModalShell>
  );
}

function SubtitlesManager({
  request: { item, season: initialSeason, episode: initialEpisode },
  onClose,
  onChanged,
  onAskConfirm,
  onFailed,
}: {
  request: SubtitlesModalRequest;
  onClose: () => void;
  onChanged?: (jellyfinItemId: string) => void;
  onAskConfirm: (request: ConfirmRequest) => void;
  onFailed: (item: MediaItem, reason: string) => void;
}) {
  const isOpen = useIsOpen();
  const { subtitleSearch } = useFeatures();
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
    () =>
      resolvePlayableJellyfinId(item, isMovie ? undefined : episode, isMovie ? undefined : season),
    [item, isMovie, episode, season]
  );

  const [scope, setScope] = useState<SubtitleScope>('episode');
  const [providers, setProviders] = useState<SubtitleProviderStatus[]>([]);
  const [tracks, setTracks] = useState<ManagedSubtitleTrack[]>([]);
  const [seriesState, setSeriesState] = useState<SeriesSubtitleState | null>(null);
  const [loadingSeriesState, setLoadingSeriesState] = useState(false);
  const [results, setResults] = useState<ManualSubtitleResult[]>([]);
  const [languageFilter, setLanguageFilter] = useState('all');
  const [loadingState, setLoadingState] = useState(true);
  const [searching, setSearching] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [togglingSignature, setTogglingSignature] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const stateReqIdRef = useRef(0);
  const searchReqIdRef = useRef(0);
  const seriesReqIdRef = useRef(0);
  const tabRefs = useRef<Partial<Record<SubtitleScope, HTMLButtonElement | null>>>({});
  const activeItemIdRef = useRef<string | null>(jellyfinItemId);
  activeItemIdRef.current = jellyfinItemId;
  const scopeRef = useRef<SubtitleScope>(scope);
  scopeRef.current = scope;

  const totalDownloadedEpisodes = useMemo(
    () => seasons.reduce((sum, s) => sum + s.downloadedCount, 0),
    [seasons]
  );
  const canBatchScope = !isMovie && Boolean(item.jellyfinId) && totalDownloadedEpisodes > 1;
  const canBatchScopeRef = useRef(canBatchScope);
  canBatchScopeRef.current = canBatchScope;
  const scopeTabs = useMemo(() => {
    const tabs: { id: SubtitleScope; label: string }[] = [{ id: 'episode', label: 'This Episode' }];
    if (season !== undefined) {
      tabs.push({ id: 'season', label: formatSeason(season) });
    }
    if (seasons.length > 1) {
      tabs.push({ id: 'all', label: 'All Seasons' });
    }
    return tabs;
  }, [season, seasons.length]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (scopeTabs.length < 2) return;
    const currentIndex = scopeTabs.findIndex((t) => t.id === scope);
    let nextIndex = -1;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % scopeTabs.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + scopeTabs.length) % scopeTabs.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = scopeTabs.length - 1;
    }
    if (nextIndex === -1) return;
    e.preventDefault();
    const nextTab = scopeTabs[nextIndex];
    setScope(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const targetQuery = useMemo(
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

  const loadState = useCallback(async () => {
    const reqId = ++stateReqIdRef.current;
    if (!targetQuery) {
      setTracks([]);
      setLoadingState(false);
      return;
    }
    setLoadingState(true);
    setError(null);
    try {
      const res = await subtitlesApi.getState(targetQuery);
      if (stateReqIdRef.current !== reqId) return;
      setProviders(res.providers);
      setTracks(res.tracks);
    } catch (err) {
      if (stateReqIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : 'Could not load current subtitles');
    } finally {
      if (stateReqIdRef.current === reqId) setLoadingState(false);
    }
  }, [targetQuery]);

  const runSearch = useCallback(async () => {
    const reqId = ++searchReqIdRef.current;
    if (!targetQuery) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await subtitlesApi.search(targetQuery);
      if (searchReqIdRef.current !== reqId) return;
      setResults(res.results);
      if (res.providers.length > 0) setProviders(res.providers);
    } catch (err) {
      if (searchReqIdRef.current !== reqId) return;
      setResults([]);
      setSearchError(err instanceof Error ? err.message : 'Subtitle search failed');
    } finally {
      if (searchReqIdRef.current === reqId) setSearching(false);
    }
  }, [targetQuery]);

  const loadSeriesState = useCallback(async () => {
    if (!item.jellyfinId || scope === 'episode') return;
    const reqId = ++seriesReqIdRef.current;
    setLoadingSeriesState(true);
    setError(null);
    try {
      const res = await subtitlesApi.getSeriesState(
        item.jellyfinId,
        scope === 'season' ? season : undefined
      );
      if (seriesReqIdRef.current !== reqId) return;
      setSeriesState(res);
    } catch (err) {
      if (seriesReqIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : 'Could not load series subtitle state');
    } finally {
      if (seriesReqIdRef.current === reqId) setLoadingSeriesState(false);
    }
  }, [item.jellyfinId, scope, season]);

  const loadStateRef = useRef(loadState);
  loadStateRef.current = loadState;
  const loadSeriesStateRef = useRef(loadSeriesState);
  loadSeriesStateRef.current = loadSeriesState;

  useEffect(() => {
    setLanguageFilter('all');
    void loadState();
    if (subtitleSearch) void runSearch();
  }, [loadState, runSearch, subtitleSearch]);

  useEffect(() => {
    if (scope !== 'episode') {
      void loadSeriesState();
    }
  }, [scope, loadSeriesState]);

  const handleToggleTrack = async (track: ManagedSubtitleTrack, nextEnabled: boolean) => {
    const targetId = jellyfinItemId;
    if (!targetId || togglingKey) return;
    const nextHidden = !nextEnabled;
    setTogglingKey(track.trackKey);
    setTracks((prev) =>
      prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: nextHidden } : t))
    );
    try {
      await subtitlesApi.setVisibility(targetId, track.trackKey, nextHidden);
      onChanged?.(targetId);
    } catch (err) {
      if (activeItemIdRef.current === targetId) {
        setTracks((prev) =>
          prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: !nextHidden } : t))
        );
        setError(err instanceof Error ? err.message : 'Could not update subtitle visibility');
      }
    } finally {
      setTogglingKey(null);
    }
  };

  const handleToggleSeriesTrack = async (track: SeriesSubtitleTrack) => {
    const targetId = jellyfinItemId;
    if (!item.jellyfinId || togglingSignature) return;
    const allVisible = track.hiddenCount === 0;
    const nextHidden = allVisible;
    setTogglingSignature(track.signature);
    setError(null);
    const showHidden = (hiddenCount: number) =>
      setSeriesState(
        (prev) =>
          prev && {
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.signature === track.signature ? { ...t, hiddenCount } : t
            ),
          }
      );
    showHidden(nextHidden ? track.episodeCount : 0);
    try {
      await subtitlesApi.setVisibilityBatch({
        seriesJellyfinId: item.jellyfinId,
        season: scope === 'season' ? season : undefined,
        signature: track.signature,
        hidden: nextHidden,
      });
      const refreshes: Promise<void>[] = [];
      if (canBatchScopeRef.current && scopeRef.current !== 'episode') {
        refreshes.push(loadSeriesStateRef.current());
      }
      if (activeItemIdRef.current === targetId) {
        refreshes.push(loadStateRef.current());
      }
      await Promise.all(refreshes);
      if (targetId) onChanged?.(targetId);
    } catch (err) {
      showHidden(track.hiddenCount);
      setError(
        err instanceof Error ? err.message : 'Could not update subtitle visibility across episodes'
      );
    } finally {
      setTogglingSignature(null);
    }
  };

  const handleDeleteTrack = async (track: ManagedSubtitleTrack) => {
    const query = targetQuery;
    if (!query || !track.path || deletingKey) return;
    setDeletingKey(track.trackKey);
    setError(null);
    try {
      await subtitlesApi.remove(query, {
        language: track.language,
        forced: track.forced,
        hi: track.hi,
        path: track.path,
      });
      if (activeItemIdRef.current === query.jellyfinItemId) {
        await loadStateRef.current();
      }
      onChanged?.(query.jellyfinItemId);
    } catch (err) {
      if (!isOpen.current) {
        onFailed(item, err instanceof Error ? err.message : 'Could not delete subtitle');
      } else if (activeItemIdRef.current === query.jellyfinItemId) {
        setError(err instanceof Error ? err.message : 'Could not delete subtitle');
      }
    } finally {
      setDeletingKey(null);
    }
  };

  const handleDownload = async (candidate: ManualSubtitleResult) => {
    const query = targetQuery;
    if (!query || downloadingId) return;
    setDownloadingId(candidate.id);
    setSearchError(null);
    try {
      await subtitlesApi.download(query, {
        provider: candidate.provider,
        subtitle: candidate.subtitle,
        releaseInfo: candidate.releaseInfo,
        hi: candidate.hi,
        forced: candidate.forced,
      });
      if (activeItemIdRef.current === query.jellyfinItemId) {
        await loadStateRef.current();
      }
      if (canBatchScopeRef.current && scopeRef.current !== 'episode') {
        await loadSeriesStateRef.current();
      }
      onChanged?.(query.jellyfinItemId);
    } catch (err) {
      if (!isOpen.current) {
        onFailed(item, err instanceof Error ? err.message : 'Could not download subtitle');
      } else if (activeItemIdRef.current === query.jellyfinItemId) {
        setSearchError(err instanceof Error ? err.message : 'Could not download subtitle');
        if (err instanceof ApiError && err.status === 422) {
          setResults((prev) =>
            prev.map((r) => (r.id === candidate.id ? { ...r, wrong: true } : r))
          );
          await loadStateRef.current();
        }
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const r of results) if (r.language) set.add(r.language);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [results]);

  const filteredResults = useMemo(
    () =>
      languageFilter === 'all' ? results : results.filter((r) => r.language === languageFilter),
    [results, languageFilter]
  );

  const showSeasonPicker =
    !isMovie && seasons.length > 1 && season !== undefined && scope !== 'all';
  const showEpisodePicker =
    !isMovie && downloadedEpisodes.length > 0 && episode !== undefined && scope === 'episode';
  const showPickers = showSeasonPicker || showEpisodePicker;
  const pickers = (
    <>
      {showSeasonPicker && (
        <SelectMenu
          fullWidth
          ariaLabel="Season"
          value={String(season)}
          options={seasons.map((s) => ({
            value: String(s.seasonNum),
            label: formatSeason(s.seasonNum),
          }))}
          onChange={(value) => setSeason(Number(value))}
        />
      )}

      {showEpisodePicker && (
        <SelectMenu
          fullWidth
          ariaLabel="Episode"
          value={String(episode)}
          options={downloadedEpisodes.map((ep) => ({
            value: String(ep.number),
            label: `Episode ${ep.number}`,
          }))}
          onChange={(value) => setEpisode(Number(value))}
        />
      )}
    </>
  );

  return (
    <>
      <header className="border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <MediaImage
            src={item.poster}
            className="h-12 w-8 shrink-0 rounded-md border border-white/10"
          />
          <div className="min-w-0 flex-1">
            <h2
              id="subtitles-modal-title"
              className="truncate font-display text-base font-bold text-white"
            >
              {item.title}
            </h2>
            <p className="text-xs text-zinc-400">Manage Subtitles</p>
          </div>

          {showPickers && (
            <div className="hidden shrink-0 items-center gap-3 sm:flex">{pickers}</div>
          )}

          <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {showPickers && (
          <div className="mt-3 grid auto-cols-fr grid-flow-col gap-2 sm:hidden">{pickers}</div>
        )}

        {canBatchScope && (
          <div
            role="tablist"
            aria-label="Subtitle management scope"
            onKeyDown={handleTabKeyDown}
            className="mt-3 grid w-full auto-cols-fr grid-flow-col rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:inline-flex sm:w-auto sm:items-center"
          >
            {scopeTabs.map((tab) => {
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`subtitles-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="subtitles-scope-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => setScope(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {scope === 'episode' && subtitleSearch && (
        <div className="flex items-center justify-between gap-3 px-4 pt-3 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-zinc-400">
            {providers.length > 0 ? (
              providers.map((p) =>
                p.healthy ? (
                  <span key={p.name} className="inline-flex items-center gap-1.5">
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span>{p.name}</span>
                  </span>
                ) : (
                  <ProviderWarningBadge key={p.name} provider={p} />
                )
              )
            ) : (
              <span className="text-zinc-500">Checking subtitle providers...</span>
            )}
          </div>

          <button
            type="button"
            disabled={searching}
            onClick={() => void runSearch()}
            className="glass-pill inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${searching ? 'animate-spin' : ''}`} />
            Search Again
          </button>
        </div>
      )}

      <div
        id="subtitles-scope-panel"
        role={canBatchScope ? 'tabpanel' : undefined}
        aria-labelledby={canBatchScope ? `subtitles-tab-${scope}` : undefined}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5 pointer-fine:sm:pr-3.5 [scrollbar-gutter:stable]"
      >
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {error}
          </p>
        )}

        {scope === 'episode' ? (
          <>
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Installed Subtitles
              </h3>
              {loadingState ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading tracks...
                </div>
              ) : tracks.length === 0 ? (
                <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-500">
                  No subtitle tracks found for this video yet.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
                  {tracks.map((track) => (
                    <div
                      key={track.trackKey}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-xs font-medium ${
                            track.hidden || track.fit === 'wrong'
                              ? 'text-zinc-500'
                              : 'text-zinc-100'
                          }`}
                        >
                          {track.label}
                        </div>
                        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
                          <span>{track.isExternal ? 'Downloaded' : 'Embedded'}</span>
                          {track.fit && FIT_LABELS[track.fit] && (
                            <span>{FIT_LABELS[track.fit]}</span>
                          )}
                          <span className="uppercase">{track.codec}</span>
                        </MetaLine>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        {subtitleSearch && track.isExternal && track.path && (
                          <button
                            type="button"
                            disabled={deletingKey === track.trackKey}
                            onClick={() =>
                              onAskConfirm(
                                deleteSubtitleRequest(
                                  track.label,
                                  () => void handleDeleteTrack(track)
                                )
                              )
                            }
                            title="Delete Subtitle"
                            aria-label={`Delete ${track.label}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-red-400/30 hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
                          >
                            {deletingKey === track.trackKey ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <ToggleSwitch
                          checked={!track.hidden && track.fit !== 'wrong'}
                          disabled={track.fit === 'wrong'}
                          onChange={(enabled) => void handleToggleTrack(track, enabled)}
                          ariaLabel={`${track.hidden ? 'Show' : 'Hide'} ${track.label}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Below the installed ones, so it waits for them */}
            {subtitleSearch && !loadingState && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Available Subtitles {!searching && `(${filteredResults.length})`}
                  </h3>
                  {languages.length > 1 && (
                    <SelectMenu
                      ariaLabel="Filter subtitle language"
                      value={languageFilter}
                      options={[
                        { value: 'all', label: 'All Languages' },
                        ...languages.map((lang) => ({ value: lang, label: lang.toUpperCase() })),
                      ]}
                      onChange={setLanguageFilter}
                    />
                  )}
                </div>

                {searchError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    {searchError}
                  </p>
                )}

                {searching ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Searching subtitle providers...
                  </div>
                ) : filteredResults.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] py-10 text-center text-zinc-400">
                    <Subtitles className="h-6 w-6 text-zinc-600" />
                    <p className="text-xs font-medium text-zinc-300">No subtitles found</p>
                    <p className="text-[11px] text-zinc-500">
                      Check the provider statuses above for rate limits or errors.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredResults.map((cand) => {
                      const isBusy = downloadingId === cand.id;
                      return (
                        <div
                          key={cand.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-semibold tabular-nums text-white">
                                {cand.score}%
                              </span>
                              <span className="font-medium uppercase text-zinc-200">
                                {cand.language}
                              </span>
                              <span className="text-zinc-400">{cand.provider}</span>
                              {cand.hi && (
                                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-zinc-300">
                                  HI
                                </span>
                              )}
                              {cand.forced && (
                                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-zinc-300">
                                  Forced
                                </span>
                              )}
                              {cand.uploader && (
                                <span className="truncate text-[11px] text-zinc-500">
                                  {cand.uploader}
                                </span>
                              )}
                            </div>
                            <p
                              title={cand.releaseInfo}
                              className="mt-1 truncate font-mono text-[11px] text-zinc-400"
                            >
                              {cand.releaseInfo?.replaceAll(' · ', ', ')}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(downloadingId) || cand.wrong}
                            onClick={() => void handleDownload(cand)}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-white/10 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              !cand.wrong && <Download className="h-3.5 w-3.5" />
                            )}
                            {isBusy ? 'Checking...' : cand.wrong ? 'Does Not Fit' : 'Download'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        ) : (
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {scope === 'season'
                  ? `${formatSeason(season ?? 1)} Subtitles`
                  : 'All Seasons Subtitles'}
              </h3>
              {seriesState && !loadingSeriesState && (
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-300">
                  {seriesState.totalEpisodes} episodes
                </span>
              )}
            </div>

            {loadingSeriesState ? (
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading series tracks...
              </div>
            ) : !seriesState || seriesState.tracks.length === 0 ? (
              <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-500">
                No subtitle tracks found across these episodes.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
                {seriesState.tracks.map((track) => {
                  const allHidden =
                    track.episodeCount > 0 && track.hiddenCount === track.episodeCount;
                  const allVisible = track.hiddenCount === 0;
                  const toggleState: 'on' | 'mixed' | 'off' = allVisible
                    ? 'on'
                    : allHidden
                      ? 'off'
                      : 'mixed';
                  const isBusy = togglingSignature === track.signature;
                  const visibleCount = track.episodeCount - track.hiddenCount;
                  const variantTooltip =
                    track.variantLabels.length > 0
                      ? `Variants:\n${track.variantLabels.join('\n')}`
                      : undefined;

                  return (
                    <div
                      key={track.signature}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1" title={variantTooltip}>
                        <div
                          className={`truncate text-xs font-medium ${
                            allHidden ? 'text-zinc-500' : 'text-zinc-100'
                          }`}
                        >
                          {track.label}
                        </div>
                        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
                          <span className="tabular-nums">
                            {track.episodeCount} / {seriesState.totalEpisodes} Episodes
                          </span>
                          {toggleState === 'mixed' && (
                            <span className="tabular-nums">{visibleCount} Shown</span>
                          )}
                          <span>{track.isExternal ? 'Downloaded' : 'Embedded'}</span>
                          <span className="uppercase">{track.codec}</span>
                        </MetaLine>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
                        <TriStateToggle
                          state={toggleState}
                          disabled={Boolean(togglingSignature)}
                          onClick={() => void handleToggleSeriesTrack(track)}
                          ariaLabel={`${allVisible ? 'Hide' : 'Show'} ${track.label} on all ${track.episodeCount} episodes`}
                          title={
                            allVisible
                              ? `Hide on all ${track.episodeCount} episodes`
                              : `Show on all ${track.episodeCount} episodes`
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
