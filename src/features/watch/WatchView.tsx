import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  MoreHorizontal,
  Play,
  Sparkles,
  Star,
  Subtitles,
  Users,
} from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { usePlayer } from '../../hooks/usePlayer';
import { useSyncplay } from '../../hooks/useSyncplay';
import { NotifyFn } from '../../hooks/useToasts';
import { MediaItem, UserAccount } from '../../types';
import { formatEpisodeCode, formatTime } from '../../utils/format';
import { getAdjacentDownloadedEpisodes, groupEpisodesBySeason } from '../../utils/seasons';
import { PlayerControls } from './PlayerControls';
import { PlayerPopoverId } from './PlayerMenus';
import { SyncplayPanel } from './SyncplayPanel';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

interface WatchViewProps {
  item: MediaItem;
  currentUser: UserAccount;
  initialSeason?: number;
  initialEpisode?: number;
  allItems: MediaItem[];
  onBackToDetail: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onDownloadSeason: (item: MediaItem, seasonNum: number) => void;
  onLaunchExternalMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onLaunchExternalSyncplay: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onNotify: NotifyFn;
}

export function WatchView({
  item,
  currentUser,
  initialSeason,
  initialEpisode,
  allItems,
  onBackToDetail,
  onOpenItem,
  onWatchItem,
  onDownloadSeason,
  onLaunchExternalMpv,
  onLaunchExternalSyncplay,
  onFetchSubtitles,
  onNotify,
}: WatchViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const canDirectDownload = isAdmin || currentUser.autoApproveRequests;
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const hasEpisodes = seasonGroups.length > 0;
  const isMultiSeason = seasonGroups.length > 1;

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

  const playerRef = useRef<HTMLDivElement>(null);
  const externalMenuRef = useRef<HTMLDivElement>(null);
  const playerMenusRef = useRef<HTMLDivElement>(null);

  useClickOutside([externalMenuRef, playerMenusRef], Boolean(openMenu), () => setOpenMenu(null));

  useEffect(() => {
    const nextSeason = initialSeason || item.resumeSeason || 1;
    const nextEp = initialEpisode || item.resumeEpisode || (item.episodes?.length ? 1 : 0);
    setPlayingSeason(nextSeason);
    setBrowsingSeason(nextSeason);
    setEpNum(nextEp);
    setRailTab(item.episodes?.length ? 'episodes' : 'syncplay');
  }, [item.id, item.resumeSeason, item.resumeEpisode, item.episodes?.length, initialSeason, initialEpisode]);

  const currentEpisode = useMemo(
    () =>
      item.episodes?.find((e) => (e.season || 1) === playingSeason && e.number === epNum) ||
      item.episodes?.[0],
    [item.episodes, playingSeason, epNum]
  );

  const durationSec = (currentEpisode?.durationMin || item.runtimeMin || 24) * 60;
  const startSec =
    item.resumeMinutes && (!hasEpisodes || epNum === item.resumeEpisode)
      ? Math.min(durationSec - 30, item.resumeMinutes * 60)
      : 92;

  const player = usePlayer({
    item,
    currentUser,
    durationSec,
    initialTimeSec: startSec,
    playerRef,
  });

  const sync = useSyncplay(currentUser, onNotify);

  const { prev: prevEpObj, next: nextEpObj } = useMemo(
    () => getAdjacentDownloadedEpisodes(item.episodes, playingSeason, epNum),
    [item.episodes, playingSeason, epNum]
  );

  const upNextItems = useMemo(
    () => allItems.filter((m) => m.id !== item.id && m.category === item.category).slice(0, 4),
    [allItems, item]
  );

  const introStart = 85;
  const introEnd = 175;
  const inIntro = player.currentTime >= introStart && player.currentTime <= introEnd;

  const selectEpisode = (nextEp: number, nextSeason = playingSeason) => {
    setPlayingSeason(nextSeason);
    setBrowsingSeason(nextSeason);
    setEpNum(nextEp);
    player.setCurrentTime(0);
    player.setIsPlaying(true);
    if (sync.connected) {
      sync.pushSystem(`Switched to ${formatEpisodeCode(nextEp, nextSeason, isMultiSeason)}`);
    }
  };

  const handleTogglePlay = () => {
    const next = !player.isPlaying;
    player.setIsPlaying(next);
    if (sync.connected) {
      sync.pushSystem(
        `${currentUser.displayName} ${next ? 'unpaused' : 'paused'} at ${formatTime(player.currentTime)}`
      );
    }
  };

  const handleSeek = (sec: number) => {
    player.setCurrentTime(sec);
    if (sync.connected) {
      sync.pushSystem(`${currentUser.displayName} seeked to ${formatTime(sec)}`);
    }
  };

  return (
    <div className="relative flex flex-col gap-5 pb-16">
      {player.lightsOff && (
        <div
          onClick={() => player.setLightsOff(false)}
          className="fixed inset-0 z-20 bg-black/85 transition-opacity"
        />
      )}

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

        <div ref={externalMenuRef} className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'external' ? null : 'external')}
            aria-label="External players and tools"
            className="glass-pill inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-300 hover:text-white"
          >
            <MoreHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">External</span>
          </button>

          {openMenu === 'external' && (
            <div className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl">
              <button
                onClick={() => {
                  onLaunchExternalMpv(item, currentEpisode?.number, playingSeason);
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                Open in External MPV
              </button>
              <button
                onClick={() => {
                  onLaunchExternalSyncplay(item, currentEpisode?.number, playingSeason);
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
              >
                <Users className="h-3.5 w-3.5 text-zinc-400" />
                Open in Syncplay.exe
              </button>
              {isAdmin && (
                <button
                  onClick={() => {
                    onFetchSubtitles(item);
                    setOpenMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                >
                  <Subtitles className="h-3.5 w-3.5 text-zinc-400" />
                  Fetch EN Subs (Bazarr)
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Cinema Grid */}
      <div
        className={`relative z-[25] grid grid-cols-1 gap-5 ${
          player.theaterMode ? '' : 'xl:grid-cols-[1fr_340px]'
        }`}
      >
        <div className="flex flex-col gap-3.5">
          {/* Viewport */}
          <div
            ref={playerRef}
            onClick={() => setOpenMenu(null)}
            className={`group relative w-full overflow-hidden rounded-2xl border border-white/[0.12] bg-black shadow-[0_24px_70px_-20px_rgba(0,0,0,0.95)] select-none ${
              player.isFullscreen
                ? 'h-screen rounded-none border-0'
                : player.theaterMode
                ? 'h-[calc(100vh-164px)] min-h-[380px]'
                : 'aspect-video max-h-[calc(100vh-180px)]'
            }`}
          >
            <img
              src={currentEpisode?.still || item.backdrop}
              alt={item.title}
              className={`h-full w-full transition-all duration-500 ${
                player.theaterMode || player.isFullscreen ? 'object-contain' : 'object-cover'
              } ${player.isPlaying ? 'brightness-[0.84]' : 'brightness-[0.65]'}`}
            />

            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/30 to-transparent px-5 pb-8 pt-4 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <div className="flex items-center gap-2 text-xs text-zinc-200">
                <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-md">
                  DIRECT PLAY · 1080p
                </span>
                <span className="text-zinc-300">
                  {currentEpisode ? `${formatEpisodeCode(currentEpisode.number, playingSeason, isMultiSeason)} · ${currentEpisode.title}` : item.title}
                </span>
              </div>
              {sync.connected && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-black/70 px-2.5 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur-md">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Synced · 2 in room
                </span>
              )}
            </div>

            <button
              onClick={handleTogglePlay}
              aria-label={player.isPlaying ? 'Pause' : 'Play'}
              className="absolute inset-0 flex items-center justify-center"
            >
              {!player.isPlaying && (
                <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
                  <Play className="ml-1 h-7 w-7 fill-current" />
                </div>
              )}
            </button>

            {player.subTrack !== 'Off' && (
              <div className="pointer-events-none absolute inset-x-6 bottom-24 flex justify-center">
                <span
                  className="rounded-md bg-black/55 px-3.5 py-1 text-center text-sm font-medium tracking-wide text-white shadow-lg sm:text-base"
                  style={{ textShadow: '0 2px 6px rgba(0,0,0,0.95)' }}
                >
                  {currentEpisode
                    ? `“${currentEpisode.title}” — ${player.subTrack.includes('ASS') ? 'Styled ASS Subtitles Active' : 'English SRT Subtitles Active'}`
                    : '“Direct local playback with crisp subtitles enabled.”'}
                </span>
              </div>
            )}

            {inIntro && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleSeek(introEnd + 2);
                  onNotify('Skipped Intro', `Jumped to ${formatTime(introEnd + 2)}`);
                }}
                className="absolute bottom-24 right-5 z-20 inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/80 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-md transition-all hover:bg-white hover:text-black"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Skip Intro
              </button>
            )}

            <PlayerControls
              menusRef={playerMenusRef}
              isPlaying={player.isPlaying}
              currentTime={player.currentTime}
              durationSec={durationSec}
              introStart={introStart}
              introEnd={introEnd}
              volume={player.volume}
              muted={player.muted}
              subTrack={player.subTrack}
              audioTrack={player.audioTrack}
              speedIdx={player.speedIdx}
              autoPlay={player.autoPlay}
              autoSkipIntro={player.autoSkipIntro}
              autoNext={player.autoNext}
              theaterMode={player.theaterMode}
              isFullscreen={player.isFullscreen}
              openMenu={openMenu}
              onToggleMenu={setOpenMenu}
              onTogglePlay={handleTogglePlay}
              onSeekSec={handleSeek}
              onSkipDelta={(d) => handleSeek(Math.max(0, Math.min(durationSec, player.currentTime + d)))}
              onToggleMute={() => player.setMuted((m) => !m)}
              onChangeVolume={player.setVolumeSafe}
              onSelectSub={player.setSubTrack}
              onSelectAudio={player.setAudioTrack}
              onSelectSpeedIdx={player.setSpeedIdx}
              onToggleAutoPlay={() => player.setAutoPlay((v) => !v)}
              onToggleAutoSkipIntro={() => player.setAutoSkipIntro((v) => !v)}
              onToggleAutoNext={() => player.setAutoNext((v) => !v)}
              onToggleTheater={() => player.setTheaterMode((v) => !v)}
              onToggleFullscreen={player.toggleFullscreen}
            />
          </div>

          {/* Single Compact Info + Lights Off / Prev-Next Bar */}
          <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-4 py-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <img
                src={item.poster}
                alt={item.title}
                onClick={onBackToDetail}
                className="h-12 w-8 shrink-0 cursor-pointer rounded-md border border-white/10 object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <button
                    onClick={onBackToDetail}
                    className="truncate font-display text-sm font-bold text-white hover:underline"
                  >
                    {item.title}
                  </button>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-zinc-300">
                    <Star className="h-3 w-3 fill-zinc-300" />
                    {item.rating.toFixed(1)}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-1 text-xs text-zinc-400">
                  {currentEpisode ? currentEpisode.overview : item.overview}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 text-xs">
              <button
                onClick={() => player.setLightsOff((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-medium transition-colors ${
                  player.lightsOff
                    ? 'bg-accent text-accent-fg'
                    : 'border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                Lights Off
              </button>

              {hasEpisodes && (
                <>
                  <button
                    disabled={!prevEpObj}
                    onClick={() => prevEpObj && selectEpisode(prevEpObj.number, prevEpObj.season || 1)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-zinc-200 disabled:opacity-35 hover:bg-white/10"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    disabled={!nextEpObj}
                    onClick={() => nextEpObj && selectEpisode(nextEpObj.number, nextEpObj.season || 1)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-zinc-200 disabled:opacity-35 hover:bg-white/10"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Sidebar */}
        {!player.theaterMode && (
          <aside className="glass-panel flex h-[540px] xl:h-[620px] flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center gap-1 border-b border-white/[0.08] p-2">
              {hasEpisodes && (
                <button
                  onClick={() => setRailTab('episodes')}
                  className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-all ${
                    railTab === 'episodes'
                      ? 'bg-accent text-accent-fg'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                  }`}
                >
                  Episodes ({item.episodes?.length})
                </button>
              )}
              <button
                onClick={() => setRailTab('syncplay')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all ${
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

            {railTab === 'episodes' && hasEpisodes ? (
              <WatchEpisodeSidebar
                item={item}
                seasonGroups={seasonGroups}
                browsingSeason={browsingSeason}
                playingSeason={playingSeason}
                playingEpisode={epNum}
                canDirectDownload={canDirectDownload}
                onSelectBrowsingSeason={setBrowsingSeason}
                onSelectEpisode={selectEpisode}
                onDownloadSeason={onDownloadSeason}
              />
            ) : (
              <SyncplayPanel
                currentUser={currentUser}
                connected={sync.connected}
                isReady={sync.isReady}
                messages={sync.messages}
                upNextItems={upNextItems}
                showUpNext={!hasEpisodes}
                onToggleConnect={sync.toggleConnect}
                onToggleReady={() => sync.setIsReady((r) => !r)}
                onSendMessage={sync.sendMessage}
                onOpenItem={onOpenItem}
                onWatchItem={onWatchItem}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
