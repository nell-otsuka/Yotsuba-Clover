import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FastForward,
  MoreHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { anilistApi } from '../../api/anilistApi';
import {
  pickPreferredAudioIndex,
  pickPreferredSubtitleIndex,
  playbackApi,
  PlaybackInfo,
  resolvePlayableJellyfinId,
} from '../../api/playbackApi';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { useClickOutside } from '../../hooks/useClickOutside';
import { usePlayer } from '../../hooks/usePlayer';
import { useSyncplay } from '../../hooks/useSyncplay';
import { NotifyFn } from '../../hooks/useToasts';
import { MediaItem, UserAccount } from '../../types';
import { formatEpisodeCode } from '../../utils/format';
import { getAdjacentDownloadedEpisodes, groupEpisodesBySeason } from '../../utils/seasons';
import { getLatestIncomingMessageId, hasUnreadIncomingMessages } from '../../utils/syncplayUnread';
import { isTauriRuntime } from '../../utils/tauriDesktop';
import { shouldAutoSkipIntro } from '../../utils/introSkip';
import { WatchProgressUpdate } from '../../utils/watchProgress';
import { AniListPromptPill } from './AniListPromptPill';
import { PlayerControls } from './PlayerControls';
import { PlayerPopoverId, TrackOption } from './PlayerMenus';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayPanel } from './SyncplayPanel';
import { VideoViewport } from './VideoViewport';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

interface WatchViewProps {
  item: MediaItem;
  currentUser: UserAccount;
  initialSeason?: number;
  initialEpisode?: number;
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onBackToDetail: () => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onDownloadSeason: (item: MediaItem, seasonNum: number) => void;
  hasExternalPlayers: boolean;
  onLaunchExternalMpv: (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSec?: number
  ) => void;
  onLaunchExternalSyncplay: (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSec?: number
  ) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onNotify: NotifyFn;
}

export function WatchView({
  item,
  currentUser,
  initialSeason,
  initialEpisode,
  onEpisodeChange,
  onBackToDetail,
  onWatchProgress,
  onDownloadSeason,
  hasExternalPlayers,
  onLaunchExternalMpv,
  onLaunchExternalSyncplay,
  onFetchSubtitles,
  onNotify,
}: WatchViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const hasEpisodes = seasonGroups.length > 0;
  const isMultiSeason = seasonGroups.length > 1;
  const hasRightRail = hasEpisodes || currentUser.syncplayEnabled;

  const [playingSeason, setPlayingSeason] = useState(
    initialSeason || item.resumeSeason || seasonGroups[0]?.seasonNum || 1
  );
  const [browsingSeason, setBrowsingSeason] = useState(playingSeason);
  const [epNum, setEpNum] = useState(
    initialEpisode || item.resumeEpisode || (hasEpisodes ? 1 : 0)
  );
  const [railTab, setRailTab] = useState<'episodes' | 'syncplay'>(
    hasEpisodes ? 'episodes' : 'syncplay'
  );
  const [openMenu, setOpenMenu] = useState<PlayerPopoverId>(null);

  // The last loaded video keeps playing while the next episode loads, so it remembers its episode
  const [loaded, setLoaded] = useState<{ id: string; info: PlaybackInfo } | null>(null);
  const playbackInfo = loaded?.info ?? null;
  const [loadingStream, setLoadingStream] = useState(false);
  const [liveDurationSec, setLiveDurationSec] = useState<number | null>(null);
  const [bufferedPct, setBufferedPct] = useState<number>(0);
  const [selectedAudioIdx, setSelectedAudioIdx] = useState<number | undefined>(undefined);
  const [selectedSubIdx, setSelectedSubIdx] = useState<number | null>(null);
  const [seekRequest, setSeekRequest] = useState<{ sec: number; nonce: number } | null>(null);
  const [mouseActive, setMouseActive] = useState(true);
  const [anilistSyncBusy, setAnilistSyncBusy] = useState(false);
  const [dismissedPromptKey, setDismissedPromptKey] = useState<string | null>(null);
  const [syncedPromptKey, setSyncedPromptKey] = useState<string | null>(null);
  const [syncConnected, setSyncConnected] = useState(false);
  const [fsChatOpen, setFsChatOpen] = useState(false);
  const [lastSeenMsgId, setLastSeenMsgId] = useState<number | null>(null);

  const playerRef = useRef<HTMLDivElement>(null);
  const externalMenuRef = useRef<HTMLDivElement>(null);
  const playerMenusRef = useRef<HTMLDivElement>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const autoSkippedRef = useRef(false);
  const scrobbledKeyRef = useRef<string | null>(null);
  const progressDirtyRef = useRef(false);
  const latestProgressRef = useRef<{
    item: MediaItem;
    positionSec: number;
    durationSec: number;
    seasonNumber?: number;
    episodeNumber?: number;
  }>({ item, positionSec: 0, durationSec: 0 });
  const onWatchProgressRef = useRef(onWatchProgress);
  onWatchProgressRef.current = onWatchProgress;

  useClickOutside([externalMenuRef, playerMenusRef], Boolean(openMenu), () => setOpenMenu(null));

  useEffect(() => {
    const nextSeason = initialSeason || item.resumeSeason || 1;
    const nextEp = initialEpisode || item.resumeEpisode || (item.episodes?.length ? 1 : 0);
    setPlayingSeason(nextSeason);
    setBrowsingSeason(nextSeason);
    setEpNum(nextEp);
    setRailTab(item.episodes?.length ? 'episodes' : 'syncplay');
  }, [
    item.id,
    item.resumeSeason,
    item.resumeEpisode,
    item.episodes?.length,
    initialSeason,
    initialEpisode,
  ]);

  const currentEpisode = useMemo(
    () =>
      item.episodes?.find((e) => (e.season || 1) === playingSeason && e.number === epNum) ||
      item.episodes?.[0],
    [item.episodes, playingSeason, epNum]
  );

  const playableJellyfinId = useMemo(
    () => resolvePlayableJellyfinId(item, currentEpisode?.number, playingSeason),
    [item, currentEpisode?.number, playingSeason]
  );

  // Load real Jellyfin stream metadata + audio/subtitle tracks
  useEffect(() => {
    autoSkippedRef.current = false;
    // A seek in the last episode must not be replayed onto this one, and saved there
    setSeekRequest(null);
    setLiveDurationSec(null);
    setBufferedPct(0);

    if (!playableJellyfinId) {
      setLoaded(null);
      return;
    }

    let cancelled = false;
    setLoadingStream(true);
    playbackApi
      .getInfo(playableJellyfinId)
      .then((info) => {
        if (cancelled) return;
        setLoaded({ id: playableJellyfinId, info });
        if (info.durationSec > 0) setLiveDurationSec(info.durationSec);
        setSelectedAudioIdx(
          pickPreferredAudioIndex(info.audioTracks, item.category === 'anime')
        );
        setSelectedSubIdx(
          pickPreferredSubtitleIndex(info.subtitleTracks, currentUser.preferredSubs)
        );
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingStream(false);
      });

    return () => {
      cancelled = true;
    };
  }, [playableJellyfinId, currentUser.preferredSubs, item.category]);

  const durationSec =
    liveDurationSec || (currentEpisode?.durationMin || item.runtimeMin || 24) * 60;
  const startSec = playbackInfo
    ? playbackInfo.resumeSec
    : item.resumeMinutes && (!hasEpisodes || epNum === item.resumeEpisode)
    ? Math.min(durationSec - 30, item.resumeMinutes * 60)
    : 0;

  const triggerSeek = useCallback((sec: number) => {
    progressDirtyRef.current = true;
    setSeekRequest((prev) => ({ sec, nonce: (prev?.nonce || 0) + 1 }));
  }, []);

  const speedLocked = currentUser.syncplayEnabled && syncConnected;
  const togglePlayRef = useRef<() => void>(() => {});
  const fsChatOpenRef = useRef(fsChatOpen);
  fsChatOpenRef.current = fsChatOpen;

  const player = usePlayer({
    item,
    currentUser,
    durationSec,
    initialTimeSec: startSec,
    isLiveVideo: Boolean(playbackInfo),
    speedLocked,
    playerRef,
    onKeyboardSeek: triggerSeek,
    onKeyboardTogglePlay: () => togglePlayRef.current(),
    onBeforeEscape: () => {
      if (!fsChatOpenRef.current) return false;
      setFsChatOpen(false);
      return true;
    },
  });

  latestProgressRef.current = {
    item,
    positionSec: player.currentTime,
    durationSec,
    seasonNumber: currentEpisode ? playingSeason : undefined,
    episodeNumber: currentEpisode?.number,
  };

  // Flush the latest watch position into the library state whenever the player closes
  useEffect(() => {
    return () => {
      if (!progressDirtyRef.current) return;
      const snap = latestProgressRef.current;
      onWatchProgressRef.current(snap.item, {
        positionSec: snap.positionSec,
        durationSec: snap.durationSec,
        seasonNumber: snap.seasonNumber,
        episodeNumber: snap.episodeNumber,
      });
    };
  }, []);

  const syncFileName = currentEpisode
    ? `${item.title} - ${formatEpisodeCode(currentEpisode.number, playingSeason, isMultiSeason)}`
    : item.title;

  const sync = useSyncplay({
    currentUser,
    fileName: syncFileName,
    durationSec,
    notify: onNotify,
    onRemoteState: (remote) => {
      if (remote.doSeek || Math.abs(remote.position - player.currentTime) > 2.5) {
        player.setCurrentTime(remote.position);
        triggerSeek(remote.position);
      }
      player.setIsPlaying(!remote.paused);
    },
  });

  useEffect(() => {
    setSyncConnected(sync.connected);
    if (!sync.connected) setFsChatOpen(false);
  }, [sync.connected]);

  useEffect(() => {
    if (!player.isFullscreen) setFsChatOpen(false);
  }, [player.isFullscreen]);

  const effectiveTheaterMode = !hasRightRail || player.theaterMode;
  const isChatVisible =
    currentUser.syncplayEnabled &&
    sync.connected &&
    (player.isFullscreen
      ? fsChatOpen
      : !effectiveTheaterMode && (!hasEpisodes || railTab === 'syncplay'));

  useEffect(() => {
    if (!isChatVisible) return;
    const latestId = getLatestIncomingMessageId(sync.messages, currentUser.displayName);
    if (latestId !== null) setLastSeenMsgId(latestId);
  }, [isChatVisible, sync.messages, currentUser.displayName]);

  const hasUnreadChat =
    currentUser.syncplayEnabled &&
    sync.connected &&
    !isChatVisible &&
    hasUnreadIncomingMessages(sync.messages, currentUser.displayName, lastSeenMsgId);

  const scrobbleKey = `${item.id}:${playingSeason}:${currentEpisode?.number || 1}`;
  const watchedPct = durationSec > 60 ? (player.currentTime / durationSec) * 100 : 0;

  // Automatic AniList scrobbling when anime crosses user's threshold
  useEffect(() => {
    if (
      item.category !== 'anime' ||
      !currentUser.anilistConnected ||
      !currentUser.anilistAutoSync ||
      durationSec <= 60
    ) {
      return;
    }
    if (watchedPct >= currentUser.anilistThresholdPct && scrobbledKeyRef.current !== scrobbleKey) {
      scrobbledKeyRef.current = scrobbleKey;
      void anilistApi
        .scrobble({
          title: item.title,
          episodeNumber: currentEpisode?.number || 1,
          isMovie: item.format === 'anime-movie',
        })
        .then((res) => {
          if (res.ok && res.result) {
            setSyncedPromptKey(scrobbleKey);
            onNotify(
              'AniList Updated',
              `${res.result.title} · Episode ${res.result.progress}`,
              'success'
            );
          }
        })
        .catch(() => {});
    }
  }, [
    item.category,
    item.title,
    item.format,
    currentUser.anilistConnected,
    currentUser.anilistAutoSync,
    currentUser.anilistThresholdPct,
    durationSec,
    watchedPct,
    scrobbleKey,
    currentEpisode?.number,
    onNotify,
  ]);

  const showManualAniListPrompt =
    item.category === 'anime' &&
    currentUser.anilistConnected &&
    !currentUser.anilistAutoSync &&
    watchedPct >= currentUser.anilistThresholdPct &&
    dismissedPromptKey !== scrobbleKey &&
    syncedPromptKey !== scrobbleKey;

  const handleManualAniListSync = async () => {
    setAnilistSyncBusy(true);
    try {
      const res = await anilistApi.scrobble({
        title: item.title,
        episodeNumber: currentEpisode?.number || 1,
        isMovie: item.format === 'anime-movie',
        manual: true,
      });
      if (res.ok && res.result) {
        scrobbledKeyRef.current = scrobbleKey;
        setSyncedPromptKey(scrobbleKey);
        onNotify(
          'AniList Updated',
          `${res.result.title} · Episode ${res.result.progress}`,
          'success'
        );
      }
    } catch (err) {
      onNotify(
        'Could Not Update AniList',
        err instanceof Error ? err.message : 'Could not update AniList',
        'warning'
      );
    } finally {
      setAnilistSyncBusy(false);
    }
  };

  const { prev: prevEpObj, next: nextEpObj } = useMemo(
    () => getAdjacentDownloadedEpisodes(item.episodes, playingSeason, epNum),
    [item.episodes, playingSeason, epNum]
  );

  // Openings and endings only count for the episode that is chosen, not the one still playing before it
  const chosenInfo = loaded?.id === playableJellyfinId ? loaded.info : null;
  const introStart = chosenInfo?.intro?.startSec;
  const introEnd = chosenInfo?.intro?.endSec;
  const inIntro =
    introStart !== undefined &&
    introEnd !== undefined &&
    player.currentTime >= introStart &&
    player.currentTime <= introEnd;

  const outroStart = chosenInfo?.outro?.startSec;
  const outroEnd = chosenInfo?.outro?.endSec;
  const inOutro =
    outroStart !== undefined &&
    outroEnd !== undefined &&
    player.currentTime >= outroStart &&
    player.currentTime <= outroEnd;
  const outroEndsVideo = outroEnd !== undefined && outroEnd >= durationSec - 6;

  const handleSeek = useCallback(
    (sec: number) => {
      progressDirtyRef.current = true;
      player.setCurrentTime(sec);
      triggerSeek(sec);
      if (sync.connected) {
        sync.sendState(sec, !player.isPlaying, true);
      }
    },
    [player, triggerSeek, sync]
  );

  // Skip the opening of an episode that starts from the beginning
  useEffect(() => {
    if (
      chosenInfo?.intro &&
      shouldAutoSkipIntro({
        enabled: player.autoSkipIntro,
        alreadySkipped: autoSkippedRef.current,
        resumeSec: chosenInfo.resumeSec,
        positionSec: player.currentTime,
        intro: chosenInfo.intro,
      })
    ) {
      autoSkippedRef.current = true;
      handleSeek(chosenInfo.intro.endSec + 1);
    }
  }, [chosenInfo, player.autoSkipIntro, player.currentTime, handleSeek]);

  const selectEpisode = useCallback(
    (nextEp: number, nextSeason = playingSeason) => {
      if (progressDirtyRef.current) {
        const snap = latestProgressRef.current;
        onWatchProgressRef.current(snap.item, {
          positionSec: snap.positionSec,
          durationSec: snap.durationSec,
          seasonNumber: snap.seasonNumber,
          episodeNumber: snap.episodeNumber,
        });
        progressDirtyRef.current = false;
      }
      setPlayingSeason(nextSeason);
      setBrowsingSeason(nextSeason);
      setEpNum(nextEp);
      onEpisodeChange?.(nextSeason, nextEp);
      player.setCurrentTime(0);
      player.setIsPlaying(true);
      if (sync.connected) {
        sync.pushSystem(`Switched to ${formatEpisodeCode(nextEp, nextSeason, isMultiSeason)}`);
      }
    },
    [playingSeason, onEpisodeChange, player, sync, isMultiSeason]
  );

  const handleTogglePlay = useCallback(() => {
    const next = !player.isPlaying;
    player.setIsPlaying(next);
    if (sync.connected) {
      sync.sendState(player.currentTime, !next, false);
    }
  }, [player, sync]);
  togglePlayRef.current = handleTogglePlay;

  // Auto-hide bottom player bar + cursor after 2.5s of mouse stillness while playing
  const controlsVisible = !player.isPlaying || Boolean(openMenu) || mouseActive;

  const bumpControlsVisibility = useCallback(() => {
    setMouseActive(true);
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      setMouseActive(false);
    }, 2500);
  }, []);

  useEffect(() => {
    if (!player.isPlaying) {
      setMouseActive(true);
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
      return;
    }
    bumpControlsVisibility();
    return () => {
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [player.isPlaying, bumpControlsVisibility]);

  // Build real track options for PlayerMenus when playbackInfo is loaded
  const subOptions: TrackOption[] = useMemo(() => {
    if (!playbackInfo || playbackInfo.subtitleTracks.length === 0) return [];
    return [
      ...playbackInfo.subtitleTracks.map((t) => ({
        id: String(t.index),
        label: t.label,
        shortLabel: (t.language || 'SUB').slice(0, 2).toUpperCase(),
      })),
      { id: 'off', label: 'Off', shortLabel: 'Off' },
    ];
  }, [playbackInfo]);

  const audioOptions: TrackOption[] = useMemo(() => {
    if (!playbackInfo || playbackInfo.audioTracks.length === 0) return [];
    return playbackInfo.audioTracks.map((t) => ({
      id: String(t.index),
      label: t.label,
      shortLabel: (t.language || 'AUD').slice(0, 2).toUpperCase(),
    }));
  }, [playbackInfo]);

  const selectedSubtitleObj = useMemo(() => {
    if (!playbackInfo || selectedSubIdx === null) return null;
    return playbackInfo.subtitleTracks.find((t) => t.index === selectedSubIdx) || null;
  }, [playbackInfo, selectedSubIdx]);

  const activeSubId = playbackInfo
    ? selectedSubIdx === null
      ? 'off'
      : String(selectedSubIdx)
    : player.subTrack;

  const activeAudioId = playbackInfo
    ? selectedAudioIdx !== undefined
      ? String(selectedAudioIdx)
      : String(playbackInfo.audioTracks[0]?.index ?? '')
    : player.audioTrack;

  const infoRuntimeMin = currentEpisode?.durationMin || item.runtimeMin || 0;
  const infoDescription = (currentEpisode?.overview || item.overview || '').trim();

  return (
    <div className="relative flex flex-col gap-5 pb-16">
      {/* Top Strip (z-[35] floats above z-[25] cinema grid) */}
      <div className="relative z-[35] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToDetail}
            className="glass-pill inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Details
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-sm font-bold text-white sm:text-base">
                {item.title}
              </h1>
              {currentEpisode && (
                <span className="shrink-0 rounded-md border border-white/15 bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                  {formatEpisodeCode(currentEpisode.number, playingSeason, isMultiSeason)}
                </span>
              )}
            </div>
            {currentEpisode && (
              <p className="truncate text-xs text-zinc-400">{currentEpisode.title}</p>
            )}
          </div>
        </div>

        {hasExternalPlayers && (
          <div ref={externalMenuRef} className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'external' ? null : 'external')}
              aria-label="External players"
              className="glass-pill inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-300 hover:text-white"
            >
              <MoreHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">External</span>
            </button>

            <PopoverPanel
              open={openMenu === 'external'}
              className="absolute right-0 top-full z-50 mt-2 w-52 origin-top-right rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl"
            >
              <button
                onClick={() => {
                  player.setIsPlaying(false);
                  onLaunchExternalMpv(
                    item,
                    currentEpisode?.number,
                    playingSeason,
                    player.currentTime
                  );
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                Open in MPV
              </button>
              {currentUser.syncplayEnabled && (
                <button
                  onClick={() => {
                    player.setIsPlaying(false);
                    onLaunchExternalSyncplay(
                      item,
                      currentEpisode?.number,
                      playingSeason,
                      player.currentTime
                    );
                    setOpenMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                >
                  <Users className="h-3.5 w-3.5 text-zinc-400" />
                  Open in Syncplay
                </button>
              )}
            </PopoverPanel>
          </div>
        )}
      </div>

      {/* Main Cinema Grid */}
      <div
        className={`relative z-[25] grid grid-cols-1 gap-5 ${
          effectiveTheaterMode ? '' : 'xl:grid-cols-[1fr_340px]'
        }`}
      >
        <div className="flex flex-col gap-3.5">
          {/* Viewport (+ optional side-by-side fullscreen Syncplay chat) */}
          <div
            ref={playerRef}
            className={`group flex w-full overflow-hidden border border-white/[0.12] bg-black shadow-[0_24px_70px_-20px_rgba(0,0,0,0.95)] select-none ${
              player.isFullscreen
                ? isTauriRuntime()
                  ? 'window-fullscreen fixed inset-0 h-screen w-screen rounded-none border-0'
                  : 'relative h-screen rounded-none border-0'
                : effectiveTheaterMode
                ? 'relative h-[calc(100vh-164px)] min-h-[380px] rounded-2xl'
                : 'relative aspect-video max-h-[calc(100vh-180px)] rounded-2xl'
            }`}
          >
            <div
              onMouseMove={bumpControlsVisibility}
              onMouseLeave={() => {
                if (player.isPlaying && !openMenu) setMouseActive(false);
              }}
              onClick={() => setOpenMenu(null)}
              className={`relative h-full min-w-0 flex-1 ${!controlsVisible ? 'cursor-none' : ''}`}
            >
              <VideoViewport
                playbackInfo={playbackInfo}
                loadingStream={loadingStream}
                fallbackImage={currentEpisode?.still || item.backdrop}
                title={item.title}
                isPlaying={player.isPlaying}
                controlsVisible={controlsVisible}
                volume={player.volume}
                muted={player.muted}
                playbackRate={player.playbackRate}
                theaterMode={effectiveTheaterMode}
                isFullscreen={player.isFullscreen}
                selectedAudioIndex={selectedAudioIdx}
                selectedSubtitle={selectedSubtitleObj}
                seekRequest={seekRequest}
                onTogglePlay={handleTogglePlay}
                onToggleFullscreen={player.toggleFullscreen}
                onTimeUpdate={(sec) => {
                  progressDirtyRef.current = true;
                  player.setCurrentTime(sec);
                }}
                onDurationChange={setLiveDurationSec}
                onBufferedChange={setBufferedPct}
                onPlayingStateChange={player.setIsPlaying}
                onEnded={() => {
                  progressDirtyRef.current = false;
                  onWatchProgressRef.current(item, {
                    positionSec: durationSec,
                    durationSec,
                    seasonNumber: currentEpisode ? playingSeason : undefined,
                    episodeNumber: currentEpisode?.number,
                  });
                  if (player.autoNext && nextEpObj) {
                    selectEpisode(nextEpObj.number, nextEpObj.season || 1);
                  } else {
                    player.setIsPlaying(false);
                  }
                }}
              />

              {player.isBoosted && (
                <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3 py-1 font-mono text-xs font-semibold text-white shadow-lg backdrop-blur-md">
                    <FastForward className="h-3.5 w-3.5 text-accent" />
                    2x
                  </span>
                </div>
              )}

              <AniListPromptPill
                visible={showManualAniListPrompt}
                label={
                  currentEpisode
                    ? `AniList · ${formatEpisodeCode(currentEpisode.number, playingSeason, isMultiSeason)}`
                    : 'AniList'
                }
                busy={anilistSyncBusy}
                onConfirm={() => void handleManualAniListSync()}
                onDismiss={() => setDismissedPromptKey(scrobbleKey)}
              />

              {inIntro && introEnd !== undefined && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSeek(introEnd + 1);
                  }}
                  className="absolute bottom-24 right-5 z-20 inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/80 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-md transition-colors hover:bg-white hover:text-black"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Skip Intro
                </button>
              )}

              {!inIntro && inOutro && outroEnd !== undefined && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (outroEndsVideo && nextEpObj) {
                      selectEpisode(nextEpObj.number, nextEpObj.season || 1);
                    } else {
                      handleSeek(Math.min(durationSec - 1, outroEnd + 1));
                    }
                  }}
                  className="absolute bottom-24 right-5 z-20 inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/80 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-md transition-colors hover:bg-white hover:text-black"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  {outroEndsVideo && nextEpObj ? 'Next Episode' : 'Skip Outro'}
                </button>
              )}

              <PlayerControls
                menusRef={playerMenusRef}
                visible={controlsVisible}
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                durationSec={durationSec}
                bufferedPct={playbackInfo ? bufferedPct : undefined}
                introStart={introStart}
                introEnd={introEnd}
                outroStart={outroStart}
                outroEnd={outroEnd}
                trickplay={playbackInfo?.trickplay}
                showSeekThumbnails={currentUser.seekThumbnails}
                volume={player.volume}
                muted={player.muted}
                subOptions={subOptions}
                audioOptions={audioOptions}
                subTrack={activeSubId}
                audioTrack={activeAudioId}
                speedIdx={player.speedIdx}
                speedLocked={speedLocked}
                autoPlay={player.autoPlay}
                autoSkipIntro={player.autoSkipIntro}
                autoNext={player.autoNext}
                theaterMode={effectiveTheaterMode}
                canToggleTheater={hasRightRail && !player.isFullscreen}
                isFullscreen={player.isFullscreen}
                showFullscreenChat={
                  player.isFullscreen && currentUser.syncplayEnabled && sync.connected
                }
                fullscreenChatOpen={fsChatOpen}
                hasUnreadChat={hasUnreadChat}
                onToggleFullscreenChat={() => setFsChatOpen((v) => !v)}
                openMenu={openMenu}
                onToggleMenu={setOpenMenu}
                onTogglePlay={handleTogglePlay}
                onSeekSec={handleSeek}
                onSkipDelta={(d) =>
                  handleSeek(Math.max(0, Math.min(durationSec, player.currentTime + d)))
                }
                onToggleMute={() => player.setMuted((m) => !m)}
                onChangeVolume={player.setVolumeSafe}
                onSelectSub={(id) => {
                  if (playbackInfo) {
                    setSelectedSubIdx(id === 'off' ? null : Number(id));
                  } else {
                    player.setSubTrack(id);
                  }
                }}
                onSelectAudio={(id) => {
                  if (playbackInfo) {
                    setSelectedAudioIdx(Number(id));
                  } else {
                    player.setAudioTrack(id);
                  }
                }}
                onSelectSpeedIdx={player.setSpeedIdx}
                onToggleAutoPlay={() => player.setAutoPlay((v) => !v)}
                onToggleAutoSkipIntro={() => player.setAutoSkipIntro((v) => !v)}
                onToggleAutoNext={() => player.setAutoNext((v) => !v)}
                onToggleTheater={() => player.setTheaterMode((v) => !v)}
                onToggleFullscreen={player.toggleFullscreen}
                onFetchSubtitles={isAdmin ? () => onFetchSubtitles(item) : undefined}
              />
            </div>

            {player.isFullscreen && currentUser.syncplayEnabled && sync.connected && fsChatOpen && (
              <aside
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="flex h-full w-80 shrink-0 flex-col border-l border-white/10 bg-[#0c0c12] select-text sm:w-[340px]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                    <span className="truncate text-xs font-semibold text-white">
                      {currentUser.syncplayRoom?.trim() || 'Watch Party'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFsChatOpen(false)}
                    aria-label="Close chat"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <SyncplayChat
                  messages={sync.messages}
                  currentUserName={currentUser.displayName}
                  onSendMessage={sync.sendMessage}
                  autoFocusInput
                />
              </aside>
            )}
          </div>

          {/* Title & Episode Info Section */}
          <div className="glass-panel relative z-10 flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-start sm:gap-5 sm:p-5">
            <button
              type="button"
              onClick={onBackToDetail}
              className="w-20 shrink-0 self-start overflow-hidden rounded-xl border border-white/10 transition-opacity hover:opacity-90 sm:w-24"
            >
              <img
                src={item.poster}
                alt={item.title}
                className="aspect-[2/3] w-full object-cover"
              />
            </button>

            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {currentEpisode ? (
                    <>
                      <button
                        type="button"
                        onClick={onBackToDetail}
                        className="block max-w-full truncate text-left text-xs font-semibold text-zinc-400 transition-colors hover:text-white"
                      >
                        {item.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="shrink-0 rounded-md border border-white/15 bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                          {formatEpisodeCode(currentEpisode.number, playingSeason, isMultiSeason)}
                        </span>
                        <h2 className="font-display text-base font-bold text-white sm:text-lg">
                          {currentEpisode.title}
                        </h2>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={onBackToDetail}
                      className="block max-w-full text-left font-display text-base font-bold text-white transition-colors hover:underline sm:text-lg"
                    >
                      {item.title}
                    </button>
                  )}
                </div>

                {hasEpisodes && (
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    <button
                      type="button"
                      disabled={!prevEpObj}
                      onClick={() =>
                        prevEpObj && selectEpisode(prevEpObj.number, prevEpObj.season || 1)
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={!nextEpObj}
                      onClick={() =>
                        nextEpObj && selectEpisode(nextEpObj.number, nextEpObj.season || 1)
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <MediaMetaBar
                year={item.year}
                rating={item.rating}
                runtimeMin={infoRuntimeMin}
              />

              {item.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.genres.map((g) => (
                    <span
                      key={g}
                      className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {infoDescription && (
                <p className="max-w-3xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {infoDescription}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right Sidebar */}
        {!effectiveTheaterMode && hasRightRail && (
          <aside className="glass-panel relative z-10 flex h-[540px] xl:h-[620px] flex-col overflow-hidden rounded-2xl">
            {hasEpisodes && currentUser.syncplayEnabled ? (
              <div className="flex items-center gap-1 border-b border-white/[0.08] p-2">
                <button
                  onClick={() => setRailTab('episodes')}
                  className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-colors ${
                    railTab === 'episodes'
                      ? 'bg-accent text-accent-fg'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                  }`}
                >
                  Episodes ({item.episodes?.length})
                </button>
                <button
                  onClick={() => setRailTab('syncplay')}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
                    railTab === 'syncplay'
                      ? 'bg-accent text-accent-fg'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  Syncplay
                  {sync.connected && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        railTab === 'syncplay' ? 'bg-emerald-600' : 'bg-emerald-400'
                      }`}
                    />
                  )}
                </button>
              </div>
            ) : hasEpisodes ? (
              <div className="border-b border-white/[0.08] px-4 py-3 text-xs font-semibold text-zinc-200">
                Episodes ({item.episodes?.length})
              </div>
            ) : (
              <div className="flex items-center gap-1.5 border-b border-white/[0.08] px-4 py-3 text-xs font-semibold text-zinc-200">
                <Users className="h-3.5 w-3.5 text-zinc-400" />
                Syncplay
                {sync.connected && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
              </div>
            )}

            {(hasEpisodes && (!currentUser.syncplayEnabled || railTab === 'episodes')) ? (
              <WatchEpisodeSidebar
                item={item}
                seasonGroups={seasonGroups}
                browsingSeason={browsingSeason}
                playingSeason={playingSeason}
                playingEpisode={epNum}
                isAdmin={isAdmin}
                onSelectBrowsingSeason={setBrowsingSeason}
                onSelectEpisode={selectEpisode}
                onDownloadSeason={onDownloadSeason}
              />
            ) : (
              <SyncplayPanel
                currentUser={currentUser}
                currentFileName={syncFileName}
                connected={sync.connected}
                connecting={sync.connecting}
                connectionError={sync.connectionError}
                isReady={sync.isReady}
                peers={sync.peers}
                messages={sync.messages}
                onToggleConnect={sync.toggleConnect}
                onToggleReady={sync.toggleReady}
                onSendMessage={sync.sendMessage}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
