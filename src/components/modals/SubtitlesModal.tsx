import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { resolvePlayableJellyfinId } from '../../api/playbackApi';
import {
  ManagedSubtitleTrack,
  ManualSubtitleResult,
  SubtitleProviderStatus,
  subtitlesApi,
} from '../../api/subtitlesApi';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { MediaItem } from '../../types';
import { isMovieFormat } from '../../utils/format';
import { groupEpisodesBySeason } from '../../utils/seasons';
import { MediaImage } from '../ui/MediaImage';
import { SelectMenu } from '../ui/SelectMenu';
import { ToggleSwitch } from '../ui/ToggleSwitch';

export interface SubtitlesModalRequest {
  item: MediaItem;
  season?: number;
  episode?: number;
}

interface SubtitlesModalProps {
  request: SubtitlesModalRequest | null;
  onClose: () => void;
  onChanged?: (jellyfinItemId: string) => void;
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

export function SubtitlesModal({ request, onClose, onChanged }: SubtitlesModalProps) {
  const lastRequest = useRef(request);
  if (request) lastRequest.current = request;
  const { mounted, closing } = usePresence(Boolean(request), 140);
  useScrollLock(mounted);
  if (!mounted || !lastRequest.current) return null;

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-md sm:p-4 ${
        closing ? 'backdrop-exit' : 'backdrop-enter'
      }`}
    >
      <SubtitlesManager
        request={lastRequest.current}
        closing={closing}
        onClose={onClose}
        onChanged={onChanged}
      />
    </div>
  );
}

function SubtitlesManager({
  request: { item, season: initialSeason, episode: initialEpisode },
  closing,
  onClose,
  onChanged,
}: {
  request: SubtitlesModalRequest;
  closing: boolean;
  onClose: () => void;
  onChanged?: (jellyfinItemId: string) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, !closing);

  const isMovie = isMovieFormat(item.format);
  const seasons = useMemo(
    () => groupEpisodesBySeason(item.episodes).filter((g) => g.downloadedCount > 0),
    [item.episodes]
  );

  const [season, setSeason] = useState<number | undefined>(() =>
    isMovie ? undefined : initialSeason ?? seasons[0]?.seasonNum ?? 1
  );
  const downloadedEpisodes = useMemo(() => {
    if (isMovie || season === undefined) return [];
    const group = seasons.find((s) => s.seasonNum === season);
    return (group?.episodes || []).filter((e) => e.downloaded);
  }, [isMovie, seasons, season]);

  const [episode, setEpisode] = useState<number | undefined>(() =>
    isMovie ? undefined : initialEpisode ?? downloadedEpisodes[0]?.number ?? 1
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

  const [providers, setProviders] = useState<SubtitleProviderStatus[]>([]);
  const [tracks, setTracks] = useState<ManagedSubtitleTrack[]>([]);
  const [results, setResults] = useState<ManualSubtitleResult[]>([]);
  const [languageFilter, setLanguageFilter] = useState('all');
  const [loadingState, setLoadingState] = useState(true);
  const [searching, setSearching] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [lastToggle, setLastToggle] = useState<{
    label: string;
    language: string;
    codec: string;
    isExternal: boolean;
    hidden: boolean;
    episode: number;
    appliedNote?: string;
  } | null>(null);
  const [batchApplying, setBatchApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const totalDownloadedEpisodes = useMemo(
    () => seasons.reduce((sum, s) => sum + s.downloadedCount, 0),
    [seasons]
  );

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
    if (!targetQuery) return;
    setLoadingState(true);
    setError(null);
    try {
      const res = await subtitlesApi.getState(targetQuery);
      setProviders(res.providers);
      setTracks(res.tracks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load current subtitles');
    } finally {
      setLoadingState(false);
    }
  }, [targetQuery]);

  const runSearch = useCallback(async () => {
    if (!targetQuery) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await subtitlesApi.search(targetQuery);
      setResults(res.results);
      if (res.providers.length > 0) setProviders(res.providers);
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : 'Subtitle search failed');
    } finally {
      setSearching(false);
    }
  }, [targetQuery]);

  useEffect(() => {
    setLanguageFilter('all');
    setLastToggle(null);
    void loadState();
    void runSearch();
  }, [loadState, runSearch]);

  const handleToggleTrack = async (track: ManagedSubtitleTrack, nextEnabled: boolean) => {
    if (!jellyfinItemId || togglingKey) return;
    const nextHidden = !nextEnabled;
    setTogglingKey(track.trackKey);
    setTracks((prev) =>
      prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: nextHidden } : t))
    );
    try {
      await subtitlesApi.setVisibility(jellyfinItemId, track.trackKey, nextHidden);
      if (!isMovie && item.jellyfinId && totalDownloadedEpisodes > 1 && episode !== undefined) {
        setLastToggle({
          label: track.label,
          language: track.language,
          codec: track.codec,
          isExternal: track.isExternal,
          hidden: nextHidden,
          episode,
        });
      }
      onChanged?.(jellyfinItemId);
    } catch (err) {
      setTracks((prev) =>
        prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: !nextHidden } : t))
      );
      setError(err instanceof Error ? err.message : 'Could not update subtitle visibility');
    } finally {
      setTogglingKey(null);
    }
  };

  const handleApplyBatch = async (scopeSeason?: number) => {
    if (!lastToggle || !item.jellyfinId || batchApplying) return;
    setBatchApplying(true);
    setError(null);
    try {
      const res = await subtitlesApi.setVisibilityBatch({
        seriesJellyfinId: item.jellyfinId,
        season: scopeSeason,
        match: {
          label: lastToggle.label,
          language: lastToggle.language,
          codec: lastToggle.codec,
          isExternal: lastToggle.isExternal,
        },
        hidden: lastToggle.hidden,
      });
      setLastToggle((prev) =>
        prev
          ? {
              ...prev,
              appliedNote: `Applied to ${res.matchedEpisodes} of ${res.totalEpisodes} episodes`,
            }
          : null
      );
      if (jellyfinItemId) onChanged?.(jellyfinItemId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply to other episodes');
    } finally {
      setBatchApplying(false);
    }
  };

  const handleDeleteTrack = async (track: ManagedSubtitleTrack) => {
    if (!targetQuery || !track.path || deletingKey) return;
    setDeletingKey(track.trackKey);
    setError(null);
    try {
      await subtitlesApi.remove(targetQuery, {
        language: track.language,
        forced: track.forced,
        hi: track.hi,
        path: track.path,
      });
      await loadState();
      setLastToggle(null);
      onChanged?.(targetQuery.jellyfinItemId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete subtitle');
    } finally {
      setDeletingKey(null);
    }
  };

  const handleDownload = async (candidate: ManualSubtitleResult) => {
    if (!targetQuery || downloadingId) return;
    setDownloadingId(candidate.id);
    setSearchError(null);
    try {
      await subtitlesApi.download(targetQuery, {
        provider: candidate.provider,
        subtitle: candidate.subtitle,
        hi: candidate.hi,
        forced: candidate.forced,
      });
      // Give Jellyfin a brief moment to index the new external subtitle file
      await new Promise((r) => window.setTimeout(r, 1200));
      await loadState();
      setLastToggle(null);
      onChanged?.(targetQuery.jellyfinItemId);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Could not download subtitle');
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
      languageFilter === 'all'
        ? results
        : results.filter((r) => r.language === languageFilter),
    [results, languageFilter]
  );

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subtitles-modal-title"
      onClick={(e) => e.stopPropagation()}
      className={`flex h-full w-full max-w-3xl flex-col overflow-hidden border-white/15 bg-[#111117] shadow-2xl outline-none sm:h-[min(88vh,780px)] sm:rounded-2xl sm:border ${
        closing ? 'modal-exit' : 'modal-enter'
      }`}
    >
      <header className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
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
          <p className="text-xs text-zinc-400">Manage subtitles</p>
        </div>

        {!isMovie && seasons.length > 1 && season !== undefined && (
          <SelectMenu
            ariaLabel="Season"
            value={String(season)}
            options={seasons.map((s) => ({
              value: String(s.seasonNum),
              label: `Season ${s.seasonNum}`,
            }))}
            onChange={(value) => setSeason(Number(value))}
          />
        )}

        {!isMovie && downloadedEpisodes.length > 0 && episode !== undefined && (
          <SelectMenu
            ariaLabel="Episode"
            value={String(episode)}
            options={downloadedEpisodes.map((ep) => ({
              value: String(ep.number),
              label: `Ep ${ep.number}`,
            }))}
            onChange={(value) => setEpisode(Number(value))}
          />
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-1 text-xs text-zinc-400">
          {providers.length > 0 ? (
            providers.map((p) =>
              p.healthy ? (
                <span key={p.name} className="inline-flex items-center gap-1.5">
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>{p.name}</span>
                </span>
              ) : (
                <span key={p.name} className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="group relative inline-flex items-center">
                    <AlertTriangle className="h-3 w-3 text-amber-400" />
                    <span
                      role="tooltip"
                      className="pointer-events-none absolute left-0 top-full z-40 mt-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#111117] px-2.5 py-1 text-[11px] font-medium text-amber-200 opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100"
                    >
                      {formatProviderWarning(p)}
                    </span>
                  </span>
                  <span>{p.name}</span>
                </span>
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

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
        {error && (
          <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {error}
          </p>
        )}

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
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`truncate text-xs font-medium ${
                          track.hidden ? 'text-zinc-500 line-through' : 'text-zinc-100'
                        }`}
                      >
                        {track.label}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          track.isExternal
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/[0.07] text-zinc-400'
                        }`}
                      >
                        {track.isExternal ? 'Downloaded' : 'Embedded'}
                      </span>
                      <span className="text-[10px] uppercase text-zinc-500">{track.codec}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {track.isExternal && track.path && (
                      <button
                        type="button"
                        disabled={deletingKey === track.trackKey}
                        onClick={() => void handleDeleteTrack(track)}
                        title="Delete downloaded subtitle"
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
                      checked={!track.hidden}
                      onChange={(enabled) => void handleToggleTrack(track, enabled)}
                      ariaLabel={`${track.hidden ? 'Enable' : 'Disable'} ${track.label}`}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {lastToggle && !isMovie && totalDownloadedEpisodes > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2 text-xs">
              <span className="min-w-0 truncate text-zinc-300">
                {lastToggle.appliedNote ? (
                  <span className="text-emerald-300">{lastToggle.appliedNote}</span>
                ) : (
                  <>
                    {lastToggle.hidden ? 'Disabled' : 'Enabled'}{' '}
                    <span className="font-medium text-white">{lastToggle.label}</span> on Ep{' '}
                    {lastToggle.episode}
                  </>
                )}
              </span>

              {!lastToggle.appliedNote && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {seasons.length > 1 && season !== undefined && downloadedEpisodes.length > 1 && (
                    <button
                      type="button"
                      disabled={batchApplying}
                      onClick={() => void handleApplyBatch(season)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-50"
                    >
                      {batchApplying && <Loader2 className="h-3 w-3 animate-spin" />}
                      Apply to Season {season}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={batchApplying}
                    onClick={() => void handleApplyBatch(undefined)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    {batchApplying && <Loader2 className="h-3 w-3 animate-spin" />}
                    {seasons.length > 1
                      ? `All ${totalDownloadedEpisodes} episodes`
                      : `Apply to all ${totalDownloadedEpisodes} episodes`}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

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
                  { value: 'all', label: 'All languages' },
                  ...languages.map((lang) => ({ value: lang, label: lang.toUpperCase() })),
                ]}
                onChange={setLanguageFilter}
              />
            )}
          </div>

          {searchError && (
            <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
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
                        <span className="font-medium uppercase text-zinc-200">{cand.language}</span>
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
                          <span className="truncate text-[11px] text-zinc-500">{cand.uploader}</span>
                        )}
                      </div>
                      <p
                        title={cand.releaseInfo}
                        className="mt-1 truncate font-mono text-[11px] text-zinc-400"
                      >
                        {cand.releaseInfo}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(downloadingId)}
                      onClick={() => void handleDownload(cand)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-white/10 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {isBusy ? 'Saving...' : 'Download'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
