import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, FastForward, X } from 'lucide-react';
import {
  pickPreferredAudioIndex,
  pickPreferredSubtitleIndex,
  playbackApi,
  PlaybackAudioTrack,
  PlaybackInfo,
  PlaybackSubtitleTrack,
  ProgressReport,
  resolvePlayableJellyfinId,
} from '../../api/playbackApi';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { useReleaseOrder } from '../../hooks/useReleaseOrder';
import { useFeatures } from '../../hooks/useFeatures';
import { useChatPopups } from '../../hooks/useChatPopups';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useOneColumn, useTouchDevice } from '../../hooks/useMediaQuery';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useAniListSync } from '../../hooks/useAniListSync';
import { usePlayer } from '../../hooks/usePlayer';
import { useScreenshot } from '../../hooks/useScreenshot';
import type { RoomPick, SyncplayController } from '../../hooks/useSyncplay';
import type { NotifyFn } from '../../hooks/useToasts';
import {
  DEFAULT_WATCH_THRESHOLDS,
  EpisodeItem,
  MediaItem,
  SavedRoom,
  UserAccount,
  WatchThresholds,
} from '../../types';
import { buildAniListQuery } from '../../utils/anilist';
import { normalizeChatPopupModes, shouldShowChatPopups } from '../../utils/chatPopupSetting';
import {
  episodeTitle,
  formatEpisodeLabel,
  formatEpisodeName,
  formatSeason,
  hasSeveralSeasons,
  isMovieFormat,
  shownNumber,
  shownSeason,
} from '../../utils/format';
import { reactToPick } from '../../utils/watchPartyPick';
import { MEDIA_FROST_PILL_CLASS, Z_CLASS } from '../../components/ui/overlayClasses';
import {
  getAdjacentEpisodes,
  groupEpisodesBySeason,
  groupForDisplay,
  SeasonGroup,
  pickDefaultSeason,
} from '../../utils/seasons';
import { getFirstUnreadIncomingMessageId } from '../../utils/syncplayUnread';
import { screenshotFileName } from '../../utils/screenshot';
import { isTauriRuntime } from '../../utils/tauriDesktop';
import {
  createSkipEpisodeState,
  evaluateAutoSkip,
  markManualSeek,
  markUnskipped,
  MIN_RESUME_SEC,
  segmentAt,
  SkipEpisodeState,
  SkipKind,
  SkipRanges,
  skipTargetSec,
} from '../../utils/skipSegments';
import type { WatchProgressUpdate } from '../../utils/watchProgress';
import { ApiError } from '../../api/client';
import { AniListPanel } from './AniListPanel';
import { ChatPopups } from './ChatPopups';
import { ScreenshotNotePill } from './ScreenshotNotePill';
import { PlayerControls } from './PlayerControls';
import type { PlayerSkipAction } from './SkipButton';
import type { PlayerPopoverId, TrackOption } from './PlayerMenus';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayRoomHeader } from './SyncplayRoomHeader';
import { describeFailure, VideoViewport } from './VideoViewport';
import { supportsPipToggle } from '../../hooks/useFullscreenContainer';
import { loadVideoQuality, resolveVideoQuality, saveVideoQuality } from '../../utils/videoQuality';
import { EpisodePager } from './EpisodePager';
import { MpvScreen } from './MpvScreen';
import { TouchWatchInfo } from './TouchWatchInfo';
import { WatchRailTab, WatchSideRail } from './WatchSideRail';
import { WatchShowInfo } from './WatchShowInfo';
import { isLegacyMpvError, mpvTracks, resolveMpvStartSec } from '../../utils/mpvSync';
import { playLockReason } from '../../utils/syncplayReady';
import { findSameTrack } from '../../utils/trackChoice';

interface WatchViewProps {
  item: MediaItem;
  currentUser: UserAccount;
  watchThresholds?: WatchThresholds;
  initialSeason?: number;
  initialEpisode?: number;
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onBackToDetail: () => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  /** Saves the position in Jellyfin and shows what it saved. */
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onOpenReleases: (item: MediaItem, seasonNum?: number, epNumber?: number) => void;
  hasExternalPlayers: boolean;
  startInMpv: boolean;
  onRequireMpv: () => boolean;
  onLaunchExternalMpv: (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSec?: number
  ) => void;
  onManageSubtitles?: (item: MediaItem, episode?: { season: number; episode: number }) => void;
  subtitlesVersion?: number;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onNotify: NotifyFn;
  sync: SyncplayController;
}

// eslint-disable-next-line react-refresh/only-export-components
export function shouldAcceptMediaEvent(
  playableJellyfinId: string | null | undefined,
  loadedId: string | null | undefined,
  eventItemId?: string
): boolean {
  if (!playableJellyfinId || !loadedId || loadedId !== playableJellyfinId) return false;
  if (eventItemId !== undefined && eventItemId !== playableJellyfinId) return false;
  return true;
}

// eslint-disable-next-line react-refresh/only-export-components
export function resolveRefreshedSubtitleIndex(
  prevSubIdx: number | null,
  subtitleTracks: PlaybackSubtitleTrack[],
  /** What is chosen by itself, or null for none. */
  usual: number | null,
  prevTrackKey?: string,
  prevHadVisibleTracks?: boolean
): number | null {
  if (prevSubIdx === null) {
    return prevHadVisibleTracks === false ? usual : null;
  }
  if (prevTrackKey) {
    const byKey = subtitleTracks.find((t) => t.trackKey === prevTrackKey && !t.hidden);
    return byKey ? byKey.index : usual;
  }
  const stillVisible = subtitleTracks.some((t) => t.index === prevSubIdx && !t.hidden);
  return stillVisible ? prevSubIdx : usual;
}

// eslint-disable-next-line react-refresh/only-export-components
export function versionedSubtitleTrack(
  track: PlaybackSubtitleTrack,
  subtitlesVersion: number
): PlaybackSubtitleTrack {
  if (subtitlesVersion <= 0) return track;
  if (!track.vttUrl) return track;
  const sep = track.vttUrl.includes('?') ? '&' : '?';
  return { ...track, vttUrl: `${track.vttUrl}${sep}v=${subtitlesVersion}` };
}

// eslint-disable-next-line react-refresh/only-export-components
export function computeWatchedPct(opts: {
  hasChosenInfo: boolean;
  progressDirty: boolean;
  currentTime: number;
  durationSec: number;
}): number {
  if (!opts.hasChosenInfo || !opts.progressDirty || opts.durationSec <= 60) return 0;
  return (opts.currentTime / opts.durationSec) * 100;
}

// eslint-disable-next-line react-refresh/only-export-components
export function resolveInitialSeason(opts: {
  initialSeason?: number;
  resumeSeason?: number;
  firstDownloadedSeason?: number;
}): number {
  return opts.initialSeason ?? opts.resumeSeason ?? opts.firstDownloadedSeason ?? 1;
}

// eslint-disable-next-line react-refresh/only-export-components
export function resolveInitialEpisode(
  seasonGroups: SeasonGroup[],
  season: number,
  opts: { initialEpisode?: number; resumeEpisode?: number }
): number {
  if (opts.initialEpisode !== undefined) return opts.initialEpisode;
  if (opts.resumeEpisode !== undefined) return opts.resumeEpisode;
  const group = seasonGroups.find((g) => g.seasonNum === season);
  const picked =
    group?.episodes.find((e) => e.downloaded && !e.watched)?.number ??
    group?.episodes.find((e) => e.downloaded)?.number ??
    group?.episodes[0]?.number;
  if (picked !== undefined) return picked;
  return seasonGroups.length > 0 ? 1 : 0;
}

/** How long after a skip it can still be taken back. */
const UNSKIP_SEC = 30;

export function WatchView({
  item,
  currentUser,
  watchThresholds = DEFAULT_WATCH_THRESHOLDS,
  initialSeason,
  initialEpisode,
  onEpisodeChange,
  onBackToDetail,
  onWatchProgress,
  onSaveProgress,
  onOpenReleases,
  hasExternalPlayers,
  startInMpv,
  onRequireMpv,
  onLaunchExternalMpv,
  onManageSubtitles,
  subtitlesVersion = 0,
  onUpdateProfile,
  onSaveRooms,
  onNotify,
  sync,
}: WatchViewProps) {
  const { subtitleLanguage, canDownload } = useFeatures();
  const isAdmin = currentUser.role === 'admin';
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const shownGroups = useMemo(() => groupForDisplay(item), [item]);
  const hasEpisodes = seasonGroups.length > 0;
  // A series knows its episodes only after the media server answered
  const waitingForEpisodes =
    !item.episodes &&
    !item.isDetailLoaded && Boolean(item.jellyfinId) && !isMovieFormat(item.format);
  const hasSyncplayRail = currentUser.syncplayEnabled && (sync.connected || sync.connecting);
  const hasRightRail = hasEpisodes || waitingForEpisodes || hasSyncplayRail;

  const firstDownloadedSeason = pickDefaultSeason(seasonGroups);

  const [playingSeason, setPlayingSeason] = useState(() =>
    resolveInitialSeason({
      initialSeason,
      resumeSeason: item.resumeSeason,
      firstDownloadedSeason,
    })
  );
  const [epNum, setEpNum] = useState(() =>
    resolveInitialEpisode(seasonGroups, playingSeason, {
      initialEpisode,
      resumeEpisode: item.resumeEpisode,
    })
  );
  const [browsingSeason, setBrowsingSeason] = useState(() => {
    const ep = item.episodes?.find((e) => (e.season ?? 1) === playingSeason && e.number === epNum);
    return ep?.displaySeason ?? playingSeason;
  });
  const [keepsReleaseOrder, setInReleaseOrder] = useReleaseOrder(item);
  const showsAll = keepsReleaseOrder && shownGroups.length > 1;
  const [railTab, setRailTab] = useState<WatchRailTab>(
    hasSyncplayRail ? 'syncplay' : hasEpisodes ? 'episodes' : 'syncplay'
  );
  const oneColumn = useOneColumn();
  const roomRef = useRef<HTMLElement>(null);
  const [roomCollapsed, setRoomCollapsed] = useState(false);
  const [openMenu, setOpenMenu] = useState<PlayerPopoverId>(null);
  const [endedId, setEndedId] = useState<string | null>(null);

  // The last loaded video keeps playing while the next episode loads, so it remembers its episode
  const [loaded, setLoaded] = useState<{
    id: string;
    info: PlaybackInfo;
  } | null>(null);
  const playbackInfo = loaded?.info ?? null;
  const [loadingStream, setLoadingStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamRetryNonce, setStreamRetryNonce] = useState(0);
  const [liveDurationSec, setLiveDurationSec] = useState<number | null>(null);
  const [bufferedPct, setBufferedPct] = useState<number>(0);
  const [selectedAudioIdx, setSelectedAudioIdx] = useState<number | undefined>(undefined);
  const [chosenQuality, setChosenQuality] = useState(loadVideoQuality);
  const [selectedSubIdx, setSelectedSubIdx] = useState<number | null>(null);
  const [seekRequest, setSeekRequest] = useState<{
    sec: number;
    nonce: number;
    save?: boolean;
  } | null>(null);
  const [mouseActive, setMouseActive] = useState(true);
  const touch = useTouchDevice();
  const [spinnerShown, setSpinnerShown] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [controlsHovered, setControlsHovered] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const scrubbingRef = useRef(false);
  const [fsChatOpen, setFsChatOpen] = useState(false);
  /** The episode is playing in MPV instead of here. */
  const [inMpv, setInMpv] = useState(startInMpv);
  const userChoseWebRef = useRef(false);
  const prevStartInMpvRef = useRef(startInMpv);
  /** What was picked in the menus for this title, which the next episode keeps. */
  const pickedTracksRef = useRef<{
    subtitle?: PlaybackSubtitleTrack | 'off';
    audio?: PlaybackAudioTrack;
  }>({});
  /** The next episode, once the skipped ending has counted as seen. */
  const [advanceTo, setAdvanceTo] = useState<EpisodeItem | null>(null);
  const finishedRef = useRef<{ id: string; durationSec: number } | null>(null);
  const [inPip, setInPip] = useState(false);
  const pipToggleRef = useRef<(() => void) | null>(null);
  const mpvPositionRef = useRef<(() => number) | null>(null);
  const seekNonceRef = useRef(0);
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const wasChatVisibleRef = useRef(false);

  const playerRef = useRef<HTMLDivElement>(null);
  const playerMenusRef = useRef<HTMLDivElement>(null);
  const screenshot = useScreenshot(playerRef, touch);
  const { show: showNote } = screenshot;
  const hideControlsTimerRef = useRef<number | null>(null);
  const skipStateRef = useRef<SkipEpisodeState>(createSkipEpisodeState(null));
  const resumeClearedRef = useRef(false);
  const skipRangesRef = useRef<SkipRanges>({});
  const [lastSkip, setLastSkip] = useState<{
    kind: SkipKind;
    fromSec: number;
    toSec: number;
  } | null>(null);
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

  useClickOutside([playerMenusRef], Boolean(openMenu) && !touch, () => setOpenMenu(null));

  /** In a watch party the room's chat stays open when the episode changes. */
  const inPartyRef = useRef(false);
  const resumeDefaultsRef = useRef({
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    firstDownloadedSeason,
    hasEpisodes,
    seasonGroups,
  });
  resumeDefaultsRef.current = {
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    firstDownloadedSeason,
    hasEpisodes,
    seasonGroups,
  };
  const lastNavKeyRef = useRef(`${item.id}:${initialSeason ?? ''}:${initialEpisode ?? ''}`);
  const lastItemIdRef = useRef(item.id);

  const startInMpvRef = useRef(startInMpv);
  startInMpvRef.current = startInMpv;

  useEffect(() => {
    const navKey = `${item.id}:${initialSeason ?? ''}:${initialEpisode ?? ''}`;
    if (navKey === lastNavKeyRef.current) return;
    lastNavKeyRef.current = navKey;
    const itemChanged = lastItemIdRef.current !== item.id;
    lastItemIdRef.current = item.id;
    if (itemChanged) {
      userChoseWebRef.current = false;
      pickedTracksRef.current = {};
      setInMpv(startInMpvRef.current);
    }
    const defaults = resumeDefaultsRef.current;
    const nextSeason = resolveInitialSeason({
      initialSeason,
      resumeSeason: defaults.resumeSeason,
      firstDownloadedSeason: defaults.firstDownloadedSeason,
    });
    const nextEp = resolveInitialEpisode(defaults.seasonGroups, nextSeason, {
      initialEpisode,
      resumeEpisode: defaults.resumeEpisode,
    });
    const nextEpObj = defaults.seasonGroups
      .flatMap((g) => g.episodes)
      .find((e) => (e.season ?? 1) === nextSeason && e.number === nextEp);
    setPlayingSeason(nextSeason);
    setBrowsingSeason(nextEpObj?.displaySeason ?? nextSeason);
    setEpNum(nextEp);
    if (itemChanged && !inPartyRef.current) {
      setRailTab(defaults.hasEpisodes ? 'episodes' : 'syncplay');
    }
  }, [item.id, initialSeason, initialEpisode]);

  // Cold-playing an unwatched series mounts with epNum=0 before loadItemDetail hydrates episodes
  useEffect(() => {
    if (!hasEpisodes || epNum > 0 || initialEpisode !== undefined) return;
    // Some seasons really have an episode 0
    if (item.episodes?.some((e) => e.number === epNum && (e.season ?? 1) === playingSeason)) return;
    const nextSeason = resolveInitialSeason({
      initialSeason,
      resumeSeason: item.resumeSeason,
      firstDownloadedSeason,
    });
    const nextEp = resolveInitialEpisode(seasonGroups, nextSeason, {
      resumeEpisode: item.resumeEpisode,
    });
    if (nextEp > 0) {
      const nextEpObj = item.episodes?.find(
        (e) => (e.season ?? 1) === nextSeason && e.number === nextEp
      );
      setPlayingSeason(nextSeason);
      setBrowsingSeason(nextEpObj?.displaySeason ?? nextSeason);
      setEpNum(nextEp);
    }
  }, [
    hasEpisodes,
    epNum,
    initialEpisode,
    initialSeason,
    item.resumeSeason,
    item.resumeEpisode,
    firstDownloadedSeason,
    seasonGroups,
    item.episodes,
    playingSeason,
  ]);

  useEffect(() => {
    const wasStartInMpv = prevStartInMpvRef.current;
    prevStartInMpvRef.current = startInMpv;
    if (!wasStartInMpv && startInMpv && !userChoseWebRef.current) {
      setInMpv(true);
    }
  }, [startInMpv]);

  const currentEpisode = useMemo(
    () =>
      hasEpisodes
        ? item.episodes?.find((e) => (e.season ?? 1) === playingSeason && e.number === epNum)
        : undefined,
    [hasEpisodes, item.episodes, playingSeason, epNum]
  );

  const playableJellyfinId = useMemo(
    () =>
      waitingForEpisodes
        ? null
        : resolvePlayableJellyfinId(item, hasEpisodes ? epNum : undefined, playingSeason),
    [item, waitingForEpisodes, hasEpisodes, epNum, playingSeason]
  );

  const notInstalledTitle = isMovieFormat(item.format)
    ? 'Movie Not Installed'
    : 'Episode Not Installed';

  const playableJellyfinIdRef = useRef<string | null>(playableJellyfinId);
  playableJellyfinIdRef.current = playableJellyfinId;
  const loadedRef = useRef<{ id: string; info: PlaybackInfo } | null>(null);
  loadedRef.current = loaded;
  const loadedIdRef = useRef<string | null>(loaded?.id ?? null);
  loadedIdRef.current = loaded?.id ?? null;
  const subtitleCodesRef = useRef(subtitleLanguage.codes);
  subtitleCodesRef.current = subtitleLanguage.codes;
  const originalLanguageRef = useRef<string | undefined>(undefined);
  originalLanguageRef.current = item.language || (item.category === 'anime' ? 'ja' : undefined);
  const prevStreamLoadRef = useRef<{
    itemId: string | null;
    subtitlesVersion: number;
    retryNonce: number;
  }>({ itemId: null, subtitlesVersion, retryNonce: streamRetryNonce });

  // Load real Jellyfin stream metadata + audio/subtitle tracks
  useEffect(() => {
    const prev = prevStreamLoadRef.current;
    const isSubtitleRefresh =
      Boolean(playableJellyfinId) &&
      prev.itemId === playableJellyfinId &&
      prev.retryNonce === streamRetryNonce &&
      prev.subtitlesVersion !== subtitlesVersion &&
      loadedIdRef.current === playableJellyfinId;
    const itemChanged = prev.itemId !== playableJellyfinId;
    prevStreamLoadRef.current = {
      itemId: playableJellyfinId,
      subtitlesVersion,
      retryNonce: streamRetryNonce,
    };

    if (!isSubtitleRefresh) {
      if (itemChanged) {
        progressDirtyRef.current = false;
      }
      skipStateRef.current = createSkipEpisodeState(playableJellyfinId ?? null);
      resumeClearedRef.current = false;
      setLastSkip(null);
      // A seek in the last episode must not be replayed onto this one, and saved there
      setSeekRequest(null);
      setLiveDurationSec(null);
      setBufferedPct(0);
      setStreamError(null);
    }

    if (!playableJellyfinId) {
      setLoaded(null);
      if (waitingForEpisodes) {
        setLoadingStream(true);
        return;
      }
      setLoadingStream(false);
      setStreamError(notInstalledTitle);
      return;
    }

    let cancelled = false;
    if (!isSubtitleRefresh) setLoadingStream(true);
    playbackApi
      .getInfo(playableJellyfinId)
      .then((info) => {
        if (cancelled) return;
        setLoaded({ id: playableJellyfinId, info });
        setStreamError(null);
        const usualSubtitle = pickPreferredSubtitleIndex(
          info.subtitleTracks,
          currentUser.preferredSubs,
          subtitleCodesRef.current
        );
        if (isSubtitleRefresh) {
          const prevInfo =
            loadedRef.current?.id === playableJellyfinId ? loadedRef.current.info : null;
          const prevTracks = prevInfo?.subtitleTracks ?? [];
          const prevHadVisibleTracks = prevTracks.some((t) => !t.hidden);
          setLiveDurationSec((prevDur) =>
            prevDur === null && info.durationSec > 0 ? info.durationSec : prevDur
          );
          setSelectedSubIdx((prevSub) => {
            const prevTrackKey =
              prevSub !== null ? prevTracks.find((t) => t.index === prevSub)?.trackKey : undefined;
            return resolveRefreshedSubtitleIndex(
              prevSub,
              info.subtitleTracks,
              usualSubtitle,
              prevTrackKey,
              prevHadVisibleTracks
            );
          });
          return;
        }
        if (info.durationSec > 0) setLiveDurationSec(info.durationSec);
        const picked = pickedTracksRef.current;
        const sameAudio = picked.audio && findSameTrack(info.audioTracks, picked.audio);
        setSelectedAudioIdx(
          sameAudio?.index ??
            pickPreferredAudioIndex(info.audioTracks, originalLanguageRef.current)
        );
        const sameSubtitle =
          picked.subtitle &&
          picked.subtitle !== 'off' &&
          findSameTrack(info.subtitleTracks, picked.subtitle);
        setSelectedSubIdx(
          picked.subtitle === 'off'
            ? null
            : sameSubtitle
              ? sameSubtitle.index
              : usualSubtitle
        );
      })
      .catch((err: unknown) => {
        if (!cancelled && !isSubtitleRefresh) {
          setLoaded(null);
          setStreamError(describeFailure(err instanceof ApiError ? err.status : undefined));
        }
      })
      .finally(() => {
        if (!cancelled && !isSubtitleRefresh) setLoadingStream(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    playableJellyfinId,
    waitingForEpisodes,
    notInstalledTitle,
    currentUser.preferredSubs,
    subtitlesVersion,
    streamRetryNonce,
  ]);

  const chosenInfo = loaded?.id === playableJellyfinId ? loaded.info : null;
  const durationSec = liveDurationSec ?? (currentEpisode?.durationMin || item.runtimeMin || 0) * 60;
  const startSec = chosenInfo
    ? chosenInfo.resumeSec
    : item.resumeMinutes &&
        (!hasEpisodes ||
          (epNum === item.resumeEpisode && (item.resumeSeason ?? 1) === playingSeason))
      ? Math.max(
          0,
          durationSec > 0
            ? Math.min(durationSec - 30, item.resumeMinutes * 60)
            : item.resumeMinutes * 60
        )
      : 0;

  const triggerSeek = useCallback((sec: number, save = true) => {
    progressDirtyRef.current = true;
    seekNonceRef.current += 1;
    setSeekRequest({ sec, nonce: seekNonceRef.current, save });
  }, []);

  const inWatchParty = currentUser.syncplayEnabled && sync.connected;
  const effectiveUsername = sync.assignedUsername || currentUser.displayName;
  /** The watch party slows us down when we are ahead of the room. */
  const [syncRate, setSyncRate] = useState(1);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const togglePlayRef = useRef<() => void>(() => {});
  const seekRef = useRef<(sec: number) => void>(() => {});
  const followPickRef = useRef<(pick: RoomPick) => void>(() => {});

  const player = usePlayer({
    item,
    currentUser,
    durationSec,
    initialTimeSec: startSec,
    episodeKey: hasEpisodes ? `${item.id}:${playingSeason}:${epNum}` : item.id,
    syncRate: inWatchParty ? syncRate : null,
    playerRef,
    // Arrow keys seek like the 10 second buttons, so a watch party follows them
    onKeyboardSeek: (sec) => seekRef.current(sec),
    onKeyboardTogglePlay: () => togglePlayRef.current(),
    onUpdateProfile,
  });

  useEscapeKey(fsChatOpen, () => setFsChatOpen(false));
  useEscapeKey(Boolean(openMenu), () => setOpenMenu(null));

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
    ? `${item.title} ${formatEpisodeLabel(item, currentEpisode)}`
    : item.title;

  /** The exact time of the video once it has loaded, else the page's own copy. */
  const playerTime = player.currentTime;
  const currentPosition = useCallback(() => {
    if (mpvPositionRef.current) return mpvPositionRef.current();
    const video = videoElementRef.current;
    return video && video.readyState >= 1 ? video.currentTime : playerTime;
  }, [playerTime]);

  const { bindPlayer } = sync;
  const currentPositionRef = useRef(currentPosition);
  currentPositionRef.current = currentPosition;
  const isPlayingRef = useRef(player.isPlaying);
  isPlayingRef.current = player.isPlaying;
  const setCurrentTimeRef = useRef(player.setCurrentTime);
  setCurrentTimeRef.current = player.setCurrentTime;
  const setIsPlayingRef = useRef(player.setIsPlaying);
  setIsPlayingRef.current = player.setIsPlaying;
  const triggerSeekRef = useRef(triggerSeek);
  triggerSeekRef.current = triggerSeek;

  useEffect(() => {
    bindPlayer({
      fileName: syncFileName,
      durationSec,
      getPlayer: () => ({
        position: currentPositionRef.current(),
        paused: !isPlayingRef.current,
      }),
      isScrubbing: () => scrubbingRef.current,
      onCommand: (command) => {
        if (command.seek !== undefined && !scrubbingRef.current) {
          resumeClearedRef.current = true;
          markManualSeek(skipStateRef.current, skipRangesRef.current, command.seek);
          setCurrentTimeRef.current(command.seek);
          triggerSeekRef.current(command.seek);
        }
        if (command.paused !== undefined) setIsPlayingRef.current(!command.paused);
        if (command.rate !== undefined) setSyncRate(command.rate);
      },
      watching: {
        itemId: item.id,
        season: currentEpisode ? playingSeason : undefined,
        episode: currentEpisode?.number,
        label: syncFileName,
      },
      onPicked: (pick) => followPickRef.current(pick),
    });
  }, [bindPlayer, syncFileName, durationSec, item.id, currentEpisode, playingSeason]);

  useEffect(() => {
    return () => bindPlayer(null);
  }, [bindPlayer]);

  inPartyRef.current = sync.connected || sync.connecting;

  useEffect(() => {
    if (sync.connected || sync.connecting) {
      setRailTab('syncplay');
    } else {
      setRoomCollapsed(false);
      if (hasEpisodes) setRailTab('episodes');
    }
  }, [sync.connected, sync.connecting, hasEpisodes]);

  useEffect(() => {
    if (!sync.connected) {
      setFsChatOpen(false);
      setSyncRate(1);
    }
  }, [sync.connected]);

  useEffect(() => {
    if (!player.isFullscreen) setFsChatOpen(false);
  }, [player.isFullscreen]);

  // The room is fixed right under the player on phones
  const [playerHeight, setPlayerHeight] = useState(0);
  useEffect(() => {
    const frame = playerRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => setPlayerHeight(frame.offsetHeight));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const effectiveTheaterMode = !hasRightRail || player.theaterMode;
  // Phones and small tablets: edge to edge, and on top while the episodes scroll in portrait
  const touchFrame =
    'relative pointer-coarse:max-lg:-mx-3.5 pointer-coarse:max-lg:-mt-4 pointer-coarse:max-lg:w-auto pointer-coarse:max-lg:max-h-[calc(100dvh-4rem)] pointer-coarse:landscape:max-lg:aspect-auto pointer-coarse:landscape:max-lg:h-[calc(100dvh-4rem)] pointer-coarse:max-lg:rounded-none pointer-coarse:max-lg:border-0 pointer-coarse:sm:max-lg:-mx-7 pointer-coarse:sm:max-lg:-mt-6 pointer-coarse:portrait:max-lg:sticky pointer-coarse:portrait:max-lg:top-14 pointer-coarse:portrait:sm:max-lg:top-16 pointer-coarse:portrait:max-lg:z-30';
  const isChatVisible =
    currentUser.syncplayEnabled &&
    sync.connected &&
    (player.isFullscreen
      ? fsChatOpen
      : oneColumn
        ? !roomCollapsed
        : !hasEpisodes || railTab === 'syncplay');

  const popupModes = useMemo(
    () => normalizeChatPopupModes(currentUser.chatPopupModes),
    [currentUser.chatPopupModes]
  );
  const chatPopups = useChatPopups(
    sync.messages,
    currentUser.syncplayEnabled &&
      sync.connected &&
      shouldShowChatPopups(popupModes, {
        isFullscreen: player.isFullscreen,
        isCinema: effectiveTheaterMode,
      }),
    popupModes.maxMessages
  );

  const mpvPopups = useChatPopups(
    sync.messages,
    inMpv && currentUser.syncplayEnabled && sync.connected && popupModes.fullscreen,
    popupModes.maxMessages
  );

  const {
    messages: syncMessages,
    lastSeenMessageId: syncLastSeenMessageId,
    markMessagesSeen,
  } = sync;

  useEffect(() => {
    if (!isChatVisible) {
      wasChatVisibleRef.current = false;
      setUnreadDividerId(null);
      return;
    }
    if (!wasChatVisibleRef.current) {
      wasChatVisibleRef.current = true;
      setUnreadDividerId(
        getFirstUnreadIncomingMessageId(syncMessages, effectiveUsername, syncLastSeenMessageId)
      );
    }
    markMessagesSeen();
  }, [isChatVisible, syncMessages, syncLastSeenMessageId, markMessagesSeen, effectiveUsername]);

  const hasUnreadChat =
    currentUser.syncplayEnabled && sync.connected && !isChatVisible && sync.hasUnreadMessages;

  const watchedPct = computeWatchedPct({
    hasChosenInfo: chosenInfo !== null,
    progressDirty: progressDirtyRef.current,
    currentTime: player.currentTime,
    durationSec,
  });
  // The watched mark appears the moment the episode counts as finished
  const countsAsFinished = watchedPct >= watchThresholds.maxResumePct;
  useEffect(() => {
    if (!countsAsFinished) return;
    const { item: finishedItem, ...progress } = latestProgressRef.current;
    onWatchProgressRef.current(finishedItem, progress);
  }, [countsAsFinished]);
  const anilistThresholdPct = watchThresholds.maxResumePct;
  const isAnimeMovie = item.format === 'anime-movie';
  const anilist = useAniListSync({
    // An episode without a number could be any of them
    enabled:
      item.category === 'anime' &&
      currentUser.anilistConnected &&
      (isAnimeMovie || Boolean(currentEpisode && !currentEpisode.unnumbered)),
    query: buildAniListQuery(item, seasonGroups, playingSeason, currentEpisode?.number ?? 1),
    autoSync: currentUser.anilistAutoSync,
    thresholdPct: anilistThresholdPct,
    watchedPct,
    onNotify,
    onDisconnected: () => {
      onUpdateProfile({ anilistConnected: false, anilistUsername: undefined });
      onNotify(
        'AniList Disconnected',
        'Connect it again in Settings',
        'warning'
      );
    },
  });

  const {
    prev: prevEpObj,
    next: nextEpObj,
    missing: missingEp,
    afterMissing: continueEp,
  } = useMemo(
    () =>
      getAdjacentEpisodes(
        item.episodes,
        playingSeason,
        epNum,
        undefined,
        // A rewatch goes through its seasons
        showsAll && !item.rewatch,
        player.skipRecaps
      ),
    [item.episodes, item.rewatch, playingSeason, epNum, showsAll, player.skipRecaps]
  );

  // A rewatch of one season ends with it, and does not run on into the next one
  const rewatched = item.rewatch?.seasons;
  const currentEffectiveSeason = currentEpisode?.displaySeason ?? playingSeason;
  const endsRewatch = Boolean(
    rewatched?.includes(currentEffectiveSeason) &&
      nextEpObj &&
      !rewatched.includes(nextEpObj.displaySeason ?? nextEpObj.season ?? 1)
  );
  const autoNextEp = player.autoNext && !endsRewatch ? nextEpObj : null;

  // Recaps, openings and endings only count for the episode that is chosen, not the one still playing before it
  const recapStart = chosenInfo?.recap?.startSec;
  const recapEnd = chosenInfo?.recap?.endSec;
  const introStart = chosenInfo?.intro?.startSec;
  const introEnd = chosenInfo?.intro?.endSec;
  const outroStart = chosenInfo?.outro?.startSec;
  const outroEnd = chosenInfo?.outro?.endSec;
  const outroEndsVideo = durationSec > 0 && outroEnd !== undefined && outroEnd >= durationSec - 6;

  const skipRanges = useMemo(
    () => ({ recap: chosenInfo?.recap, intro: chosenInfo?.intro, outro: chosenInfo?.outro }),
    [chosenInfo]
  );
  skipRangesRef.current = skipRanges;

  const activeSegment = chosenInfo ? segmentAt(skipRanges, player.currentTime) : null;
  // Stays true until something else is played or the viewer goes back
  const hasEnded =
    endedId !== null &&
    endedId === playableJellyfinId &&
    !player.isPlaying &&
    player.currentTime >= durationSec - 5;
  const inRecap = activeSegment === 'recap';
  const inIntro = activeSegment === 'intro';
  const inOutro = activeSegment === 'outro';

  const bumpControlsVisibility = useCallback(() => {
    setMouseActive(true);
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      // A paused video keeps its Play button on screen
      if (isPlayingRef.current) setMouseActive(false);
    }, 2500);
  }, []);

  const handleScrub = useCallback(
    (sec: number) => {
      if (!scrubbingRef.current) {
        scrubbingRef.current = true;
        setIsScrubbing(true);
      }
      resumeClearedRef.current = true;
      markManualSeek(skipStateRef.current, skipRangesRef.current, sec);
      progressDirtyRef.current = true;
      player.setCurrentTime(sec);
      // Fingers aim by the preview picture. Seeking on every move would restart a conversion each time.
      if (!touch) triggerSeek(sec, false);
    },
    [player, triggerSeek, touch]
  );

  const handleSeek = useCallback(
    (sec: number, isAutoSkip = false) => {
      if (scrubbingRef.current) {
        scrubbingRef.current = false;
        setIsScrubbing(false);
      }
      if (!isAutoSkip) {
        resumeClearedRef.current = true;
        markManualSeek(skipStateRef.current, skipRangesRef.current, sec);
      }
      progressDirtyRef.current = true;
      player.setCurrentTime(sec);
      triggerSeek(sec, true);
      sync.sendAction(sec, !player.isPlaying, true);
    },
    [player, triggerSeek, sync]
  );

  const switchEpisode = useCallback(
    (nextEp: number, nextSeason: number) => {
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
      const target = item.episodes?.find(
        (e) => (e.season ?? 1) === nextSeason && e.number === nextEp
      );
      setPlayingSeason(nextSeason);
      setBrowsingSeason(target?.displaySeason ?? nextSeason);
      setEpNum(nextEp);
      onEpisodeChange?.(nextSeason, nextEp);
      player.setCurrentTime(0);
      if (!sync.connected) {
        player.setIsPlaying(true);
      }
    },
    [item.episodes, onEpisodeChange, player, sync.connected]
  );

  const selectEpisode = useCallback(
    (nextEp: number, nextSeason = playingSeason) => {
      switchEpisode(nextEp, nextSeason);
      if (!sync.connected) return;
      // A paused room would otherwise keep the last episode's position
      sync.sendAction(0, !player.isPlaying, true);
      const target = item.episodes?.find(
        (e) => (e.season ?? 1) === nextSeason && e.number === nextEp
      );
      const code = target ? formatEpisodeLabel(item, target) : formatEpisodeName(item, nextEp, nextSeason);
      sync.pushSystem(`Switched to ${code}`);
      sync.pick({
        itemId: item.id,
        season: nextSeason,
        episode: nextEp,
        label: `${item.title} ${code}`,
      });
    },
    [playingSeason, switchEpisode, sync, player.isPlaying, item]
  );

  // Someone else in the room picked something: follow them within this show
  followPickRef.current = (pick: RoomPick) => {
    const reaction = reactToPick(pick, {
      itemId: item.id,
      season: currentEpisode ? playingSeason : undefined,
      episode: currentEpisode?.number,
    });
    if (reaction.kind === 'follow') {
      switchEpisode(reaction.episode, reaction.season);
      const target = item.episodes?.find(
        (e) => (e.season ?? 1) === reaction.season && e.number === reaction.episode
      );
      const code = target
        ? formatEpisodeLabel(item, target)
        : formatEpisodeName(item, reaction.episode, reaction.season);
      sync.pushSystem(`${pick.username} switched to ${code}`);
    } else if (reaction.kind === 'tell') {
      sync.pushSystem(
        pick.syncToRoom
          ? `The room is watching ${pick.label}`
          : `${pick.username} opened ${pick.label}`
      );
    }
  };

  const skipSegment = useCallback(
    (kind: SkipKind, automatic = false) => {
      const range = skipRanges[kind];
      if (!range) return;
      const from = currentPositionRef.current();
      skipStateRef.current.suppressed.add(kind);
      const next = automatic ? autoNextEp : nextEpObj;
      if (kind === 'outro' && outroEndsVideo && next) {
        // Only the ending was left, so the episode was seen to its end
        if (playableJellyfinId) finishedRef.current = { id: playableJellyfinId, durationSec };
        progressDirtyRef.current = true;
        player.setCurrentTime(durationSec);
        setAdvanceTo(next);
      } else {
        handleSeek(skipTargetSec(range, durationSec), automatic);
        setLastSkip({ kind, fromSec: automatic ? range.startSec : from, toSec: range.endSec });
      }
    },
    [skipRanges, outroEndsVideo, nextEpObj, autoNextEp, playableJellyfinId, player, handleSeek, durationSec]
  );

  useEffect(() => {
    if (!advanceTo) return;
    setAdvanceTo(null);
    selectEpisode(advanceTo.number, advanceTo.season ?? 1);
  }, [advanceTo, selectEpisode]);

  const saveProgress = (report: ProgressReport) => {
    const finished = finishedRef.current;
    if (!report.stopped || report.itemId !== finished?.id) return onSaveProgress(item, report);
    finishedRef.current = null;
    return onSaveProgress(item, { ...report, positionSec: finished.durationSec });
  };

  // Auto-skip recaps, openings and endings only on natural forward playback entry (solo playback)
  useEffect(() => {
    if (chosenInfo && player.currentTime >= 1) {
      resumeClearedRef.current = true;
    }
    const waitingForResume =
      !resumeClearedRef.current &&
      (chosenInfo?.resumeSec ?? 0) > MIN_RESUME_SEC &&
      player.currentTime < 1;
    const kind = evaluateAutoSkip(skipStateRef.current, {
      enabled: player.autoSkipSegments,
      skipRecaps: player.skipRecaps,
      isPlaying: player.isPlaying,
      inWatchParty,
      loading: loadingStream || !chosenInfo,
      waitingForResume,
      ranges: skipRanges,
      currentTime: player.currentTime,
      durationSec,
      playbackRate: player.playbackRate,
      nowMs: Date.now(),
    });
    if (kind) skipSegment(kind, true);
  }, [
    player.autoSkipSegments,
    player.skipRecaps,
    player.isPlaying,
    player.playbackRate,
    inWatchParty,
    loadingStream,
    chosenInfo,
    skipRanges,
    player.currentTime,
    durationSec,
    skipSegment,
  ]);

  const unskip = useCallback(() => {
    if (!lastSkip) return;
    markUnskipped(skipStateRef.current, lastSkip.kind, lastSkip.fromSec, Date.now());
    setLastSkip(null);
    handleSeek(lastSkip.fromSec);
  }, [lastSkip, handleSeek]);

  const playLock = playLockReason(sync.connected, effectiveUsername, sync.isReady, sync.peers);

  const handleTogglePlay = useCallback(() => {
    const next = !player.isPlaying;
    // In a watch party, Play waits until everyone is ready. Pausing always works.
    if (next && playLock) {
      showNote(playLock, true);
      return;
    }
    player.setIsPlaying(next);
    sync.sendAction(currentPosition(), !next, false);
  }, [player, sync, playLock, showNote, currentPosition]);
  togglePlayRef.current = handleTogglePlay;
  seekRef.current = handleSeek;

  // Auto-hide bottom player bar + cursor after 2.5s of mouse stillness while playing
  const controlsVisible =
    inMpv ||
    Boolean(openMenu) ||
    mouseActive ||
    isScrubbing ||
    (!touch && (!player.isPlaying || controlsHovered));

  const canUnskip =
    lastSkip !== null &&
    !activeSegment &&
    player.currentTime >= lastSkip.toSec - 2 &&
    player.currentTime < lastSkip.toSec + UNSKIP_SEC;

  const skipAction: PlayerSkipAction | null = useMemo(() => {
    const goOn = nextEpObj ?? continueEp;
    if (goOn && hasEnded) {
      const season = goOn.season ?? 1;
      return {
        kind: 'continue',
        label:
          goOn === nextEpObj && !endsRewatch
            ? 'Next Episode'
            : `Watch ${formatEpisodeLabel(item, goOn)}`,
        onClick: () => selectEpisode(goOn.number, season),
      };
    }
    if (inRecap && recapEnd !== undefined) {
      return {
        kind: 'recap',
        label: 'Skip Recap',
        onClick: () => skipSegment('recap'),
      };
    }
    if (!inRecap && inIntro && introEnd !== undefined) {
      return {
        kind: 'intro',
        label: 'Skip Opening',
        onClick: () => skipSegment('intro'),
      };
    }
    if (!inRecap && !inIntro && inOutro && outroEnd !== undefined) {
      return {
        kind: 'outro',
        label: outroEndsVideo && nextEpObj ? 'Next Episode' : 'Skip Ending',
        onClick: () => skipSegment('outro'),
      };
    }
    if (canUnskip) {
      return {
        kind: 'unskip',
        label:
          lastSkip.kind === 'recap'
            ? 'Watch Recap'
            : lastSkip.kind === 'intro'
              ? 'Watch Opening'
              : 'Watch Ending',
        onClick: unskip,
      };
    }
    return null;
  }, [
    inRecap,
    recapEnd,
    inIntro,
    introEnd,
    inOutro,
    outroEnd,
    outroEndsVideo,
    nextEpObj,
    continueEp,
    endsRewatch,
    hasEnded,
    item,
    selectEpisode,
    canUnskip,
    lastSkip,
    skipSegment,
    unskip,
  ]);

  const leaveMpv = () => {
    userChoseWebRef.current = true;
    const pos = currentPosition();
    if (progressDirtyRef.current) {
      onWatchProgressRef.current(item, {
        positionSec: pos,
        durationSec,
        seasonNumber: currentEpisode ? playingSeason : undefined,
        episodeNumber: currentEpisode?.number,
      });
    }
    // The video here takes over where MPV was
    triggerSeek(pos);
    if (!sync.connected) player.setIsPlaying(false);
    setInMpv(false);
  };

  const handleEnded = () => {
    progressDirtyRef.current = false;
    onWatchProgressRef.current(item, {
      positionSec: durationSec,
      durationSec,
      seasonNumber: currentEpisode ? playingSeason : undefined,
      episodeNumber: currentEpisode?.number,
    });
    if (autoNextEp) {
      selectEpisode(autoNextEp.number, autoNextEp.season ?? 1);
      return;
    }
    player.setIsPlaying(false);
    setEndedId(playableJellyfinId ?? null);
    if (player.autoNext && missingEp) {
      const season = missingEp.displaySeason ?? missingEp.season ?? 1;
      const isSameSeason = shownSeason(item, season) === shownSeason(item, currentEffectiveSeason);
      const what = isSameSeason
        ? `Episode ${shownNumber(item, missingEp.number, season)}`
        : formatSeason(season);
      onNotify(`${what} Is Not Installed`, item.title, 'neutral');
    }
  };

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

  // Build real track options for PlayerMenus when playbackInfo is loaded (excluding admin-hidden tracks)
  const subOptions: TrackOption[] = useMemo(() => {
    if (!playbackInfo) return [];
    const visible = playbackInfo.subtitleTracks.filter((t) => !t.hidden);
    if (visible.length === 0) return [];
    return [
      { id: 'off', label: 'Off' },
      ...visible.map((t) => ({
        id: String(t.index),
        label: t.label,
      })),
    ];
  }, [playbackInfo]);

  const audioOptions: TrackOption[] = useMemo(() => {
    if (!playbackInfo || playbackInfo.audioTracks.length === 0) return [];
    return playbackInfo.audioTracks.map((t) => ({
      id: String(t.index),
      label: t.label,
    }));
  }, [playbackInfo]);

  const selectedSubtitleObj = useMemo(() => {
    if (!playbackInfo || selectedSubIdx === null) return null;
    const track = playbackInfo.subtitleTracks.find((t) => t.index === selectedSubIdx);
    return track ? versionedSubtitleTrack(track, subtitlesVersion) : null;
  }, [playbackInfo, selectedSubIdx, subtitlesVersion]);

  const quality = resolveVideoQuality(chosenQuality, playbackInfo?.qualities ?? []);

  const activeSubId = selectedSubIdx === null ? 'off' : String(selectedSubIdx);

  const activeAudioId =
    selectedAudioIdx !== undefined
      ? String(selectedAudioIdx)
      : String(playbackInfo?.audioTracks[0]?.index ?? '');

  const anilistPanel = item.category === 'anime' && currentUser.anilistConnected && (
    <AniListPanel
      sync={anilist}
      title={item.title}
      isMovie={isAnimeMovie}
      autoSync={currentUser.anilistAutoSync}
      thresholdPct={anilistThresholdPct}
      open={openMenu === 'anilist'}
      onToggle={(open) => setOpenMenu(open ? 'anilist' : null)}
    />
  );

  const moreMenu = hasExternalPlayers && !inMpv && (
    <ActionMenu
      ariaLabel="More actions"
      actions={[
        {
          label: 'Open in MPV',
          icon: ExternalLink,
          onSelect: () => {
            if (!onRequireMpv()) return;
            userChoseWebRef.current = false;
            setInMpv(true);
          },
        },
      ]}
    />
  );

  // playerHeader floats above playerGrid
  const titleStrip = (
    <div className={`app-chrome relative ${Z_CLASS.playerHeader} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          onClick={onBackToDetail}
          className="glass-pill inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Details
        </button>
        {(currentEpisode || isMovieFormat(item.format)) && (
          <h1 className="min-w-0 truncate font-display text-sm font-bold text-white sm:text-base">
            {currentEpisode ? episodeTitle(item, currentEpisode) : item.title}
          </h1>
        )}
      </div>

      <div className="flex items-center gap-2">
        {hasEpisodes && currentEpisode && (
          <EpisodePager
            episodeCode={formatEpisodeLabel(item, currentEpisode)}
            onPrevious={
              prevEpObj ? () => selectEpisode(prevEpObj.number, prevEpObj.season ?? 1) : undefined
            }
            onNext={
              nextEpObj ? () => selectEpisode(nextEpObj.number, nextEpObj.season ?? 1) : undefined
            }
          />
        )}

        {moreMenu}
      </div>
    </div>
  );

  return (
    <div className="relative flex flex-col gap-5">
      {!touch && titleStrip}

      {/* The player keeps its place in the page in both modes, so switching never restarts it.
          In theater mode the column dissolves: the player spans the full width and the show info
          sits next to the side pane under it. */}
      <div
        style={{ '--player-height': `${playerHeight}px` } as CSSProperties}
        className={`relative ${Z_CLASS.playerGrid} grid grid-cols-1 gap-5 [overflow-anchor:none] ${
          hasRightRail
            ? 'lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_340px]'
            : ''
        }`}
      >
        <div
          className={effectiveTheaterMode ? 'contents' : 'flex flex-col gap-3.5 max-lg:contents'}
        >
          {/* Viewport (+ optional side-by-side fullscreen Syncplay chat) */}
          <div
            ref={playerRef}
            className={`group flex w-full overflow-hidden border border-white/[0.12] bg-black shadow-[0_24px_70px_-20px_rgba(0,0,0,0.95)] select-none ${
              player.isFullscreen
                ? isTauriRuntime()
                  ? 'window-fullscreen fixed inset-0 z-50 h-screen w-screen flex-col rounded-none border-0 landscape:flex-row'
                  : 'relative h-dvh flex-col rounded-none border-0 landscape:flex-row'
                : effectiveTheaterMode
                  ? `${touchFrame} aspect-video rounded-2xl lg:col-span-2 lg:aspect-auto lg:h-[calc(100dvh-164px)] lg:min-h-[380px]`
                  : `${touchFrame} aspect-video max-h-[calc(100dvh-180px)] rounded-2xl`
            }`}
          >
            <div
              onMouseMove={touch ? undefined : bumpControlsVisibility}
              onMouseLeave={() => {
                if (touch) return;
                setControlsHovered(false);
                if (player.isPlaying && !openMenu) setMouseActive(false);
              }}
              onClick={() => setOpenMenu(null)}
              className={`relative h-full min-w-0 flex-1 ${!controlsVisible ? 'cursor-none' : ''}`}
            >
              {/* Why an episode does not load is shown in the place of the video */}
              {inMpv && !(streamError && !loadingStream) ? (
                <MpvScreen
                  image={currentEpisode?.still || item.backdrop}
                  itemId={chosenInfo && playableJellyfinId ? playableJellyfinId : null}
                  mediaSourceId={chosenInfo?.mediaSourceId}
                  title={syncFileName}
                  startSec={resolveMpvStartSec(
                    progressDirtyRef.current,
                    player.currentTime,
                    chosenInfo?.resumeSec ?? startSec
                  )}
                  durationSec={durationSec}
                  tracks={
                    chosenInfo && mpvTracks(chosenInfo, selectedAudioIdx, selectedSubIdx)
                  }
                  inRoom={sync.connected}
                  isAnime={item.category === 'anime'}
                  subtitlesOff={
                    pickedTracksRef.current.subtitle === undefined
                      ? currentUser.preferredSubs === 'off'
                      : pickedTracksRef.current.subtitle === 'off'
                  }
                  subtitleLanguages={subtitleLanguage.codes.join(',')}
                  isPlaying={player.isPlaying}
                  playbackRate={player.playbackRate}
                  roomSpeed={inWatchParty ? syncRate : null}
                  seekRequest={seekRequest}
                  messages={mpvPopups}
                  positionRef={mpvPositionRef}
                  saveProgress={saveProgress}
                  onTime={(sec) => {
                    if (
                      !shouldAcceptMediaEvent(playableJellyfinIdRef.current, loadedIdRef.current)
                    ) {
                      return;
                    }
                    progressDirtyRef.current = true;
                    player.setCurrentTime(sec);
                  }}
                  onViewerPause={(paused, position) => {
                    if (!paused && playLock) return playLock;
                    player.setIsPlaying(!paused);
                    sync.sendAction(position, paused, false);
                    return null;
                  }}
                  onViewerSeek={(position) => {
                    player.setCurrentTime(position);
                    sync.sendAction(position, !player.isPlaying, true);
                  }}
                  onLoading={sync.reportLoading}
                  onEnded={() => {
                    if (
                      !shouldAcceptMediaEvent(playableJellyfinIdRef.current, loadedIdRef.current)
                    ) {
                      return;
                    }
                    handleEnded();
                  }}
                  onClosed={leaveMpv}
                  onWatchHere={leaveMpv}
                  onLost={(message) => {
                    leaveMpv();
                    player.setIsPlaying(false);
                    onNotify('MPV Stopped', message, 'warning');
                  }}
                  onFailed={(message) => {
                    leaveMpv();
                    player.setIsPlaying(false);
                    if (isLegacyMpvError(message)) {
                      // Older desktop app (<= v0.4.0) without mpv_open: fall back to plain launch
                      onLaunchExternalMpv(
                        item,
                        currentEpisode?.number,
                        playingSeason,
                        currentPosition()
                      );
                      return;
                    }
                    onNotify('Could Not Open MPV', message, 'warning');
                  }}
                />
              ) : (
                <VideoViewport
                  playbackInfo={playbackInfo}
                  saveProgress={saveProgress}
                  loadingStream={loadingStream}
                  streamError={streamError}
                  onRetryStream={() => setStreamRetryNonce((n) => n + 1)}
                  notInstalled={
                    playableJellyfinId || waitingForEpisodes
                      ? null
                      : {
                          title: notInstalledTitle,
                          onPickRelease:
                            isAdmin && canDownload(item.format)
                              ? () =>
                                  hasEpisodes
                                    ? onOpenReleases(item, playingSeason, epNum)
                                    : onOpenReleases(item)
                              : undefined,
                        }
                  }
                  fallbackImage={currentEpisode?.still || item.backdrop}
                  isPlaying={player.isPlaying}
                  controlsVisible={controlsVisible}
                  volume={touch ? 100 : player.volume}
                  muted={player.muted}
                  playbackRate={player.playbackRate}
                  theaterMode={effectiveTheaterMode}
                  isFullscreen={player.isFullscreen}
                  selectedAudioIndex={selectedAudioIdx}
                  touch={touch}
                  quality={quality}
                  selectedSubtitle={selectedSubtitleObj}
                  subtitleSize={currentUser.subtitleSize}
                  keepHonorifics={currentUser.subtitleHonorifics}
                  keepSoundDescriptions={currentUser.subtitleSoundDescriptions}
                  // Not for the last episode, which is shown until the chosen one has loaded
                  seekRequest={chosenInfo ? seekRequest : null}
                  videoElementRef={videoElementRef}
                  pipToggleRef={pipToggleRef}
                  onPipChange={setInPip}
                  onTogglePlay={handleTogglePlay}
                  playLock={playLock}
                  onToggleFullscreen={player.toggleFullscreen}
                  onTimeUpdate={(sec, eventItemId) => {
                    if (
                      !shouldAcceptMediaEvent(
                        playableJellyfinIdRef.current,
                        loadedIdRef.current,
                        eventItemId
                      )
                    ) {
                      return;
                    }
                    if (touch && scrubbingRef.current) return;
                    progressDirtyRef.current = true;
                    player.setCurrentTime(sec);
                  }}
                  onDurationChange={(sec, eventItemId) => {
                    if (
                      !shouldAcceptMediaEvent(
                        playableJellyfinIdRef.current,
                        loadedIdRef.current,
                        eventItemId
                      )
                    ) {
                      return;
                    }
                    setLiveDurationSec(sec);
                  }}
                  onBufferedChange={(pct, eventItemId) => {
                    if (
                      !shouldAcceptMediaEvent(
                        playableJellyfinIdRef.current,
                        loadedIdRef.current,
                        eventItemId
                      )
                    ) {
                      return;
                    }
                    setBufferedPct(pct);
                  }}
                  onPlayingStateChange={player.setIsPlaying}
                  onLoadingChange={sync.reportLoading}
                  onSpinnerChange={setSpinnerShown}
                  onFailedChange={setVideoFailed}
                  onSubtitlesFailed={() => showNote('Could Not Load the Subtitles', true)}
                  onEnded={(eventItemId) => {
                    if (
                      !shouldAcceptMediaEvent(
                        playableJellyfinIdRef.current,
                        loadedIdRef.current,
                        eventItemId
                      )
                    ) {
                      return;
                    }
                    handleEnded();
                  }}
                />
              )}

              {player.isBoosted && (
                <div className="pointer-events-none absolute left-1/2 top-10 z-20 -translate-x-1/2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border border-white/15 ${MEDIA_FROST_PILL_CLASS} px-3 py-1 font-mono text-xs font-semibold text-white shadow-lg`}>
                    <FastForward className="h-3.5 w-3.5 text-accent" />
                    2x
                  </span>
                </div>
              )}

              <ScreenshotNotePill note={screenshot.note} />

              <PlayerControls
                menusRef={playerMenusRef}
                visible={controlsVisible}
                inMpv={inMpv}
                touch={
                  touch && !inMpv
                    ? {
                        title: item.title,
                        subtitle: currentEpisode && episodeTitle(item, currentEpisode),
                        loading: spinnerShown,
                        onBack: onBackToDetail,
                        failed: (Boolean(streamError) || videoFailed) && !loadingStream,
                        scrubbing: isScrubbing,
                        onPreviousEpisode: prevEpObj
                          ? () => selectEpisode(prevEpObj.number, prevEpObj.season ?? 1)
                          : undefined,
                        onNextEpisode: nextEpObj
                          ? () => selectEpisode(nextEpObj.number, nextEpObj.season ?? 1)
                          : undefined,
                        onToggleControls: () =>
                          controlsVisible ? setMouseActive(false) : bumpControlsVisibility(),
                        onActivity: bumpControlsVisibility,
                        onHold: player.setBoosted,
                      }
                    : null
                }
                aniList={anilistPanel}
                nowPlaying={{
                  title: item.title,
                  details: currentEpisode && [
                    formatEpisodeLabel(item, currentEpisode),
                    episodeTitle(item, currentEpisode),
                  ],
                }}
                skipAction={skipAction}
                pager={
                  player.isFullscreen && (prevEpObj || nextEpObj)
                    ? {
                        onPrevious: prevEpObj
                          ? () => selectEpisode(prevEpObj.number, prevEpObj.season ?? 1)
                          : undefined,
                        onNext: nextEpObj
                          ? () => selectEpisode(nextEpObj.number, nextEpObj.season ?? 1)
                          : undefined,
                      }
                    : null
                }
                onControlsHoverChange={setControlsHovered}
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                durationSec={durationSec}
                bufferedPct={bufferedPct}
                recapStart={recapStart}
                recapEnd={recapEnd}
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
                areTracksLoading={loadingStream && !playbackInfo}
                subTrack={activeSubId}
                audioTrack={activeAudioId}
                speedIdx={player.speedIdx}
                speedLocked={inWatchParty}
                autoSkipSegments={player.autoSkipSegments}
                skipRecaps={player.skipRecaps}
                autoNext={player.autoNext}
                theaterMode={effectiveTheaterMode}
                canToggleTheater={hasRightRail && !player.isFullscreen}
                canPip={!touch && !inMpv && Boolean(playbackInfo) && supportsPipToggle()}
                inPip={inPip}
                onTogglePip={() => pipToggleRef.current?.()}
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
                playLock={playLock}
                onSeekSec={handleSeek}
                onScrubSec={handleScrub}
                onSkipDelta={(d) =>
                  handleSeek(
                    Math.max(
                      0,
                      durationSec > 0
                        ? Math.min(durationSec, player.currentTime + d)
                        : player.currentTime + d
                    )
                  )
                }
                onToggleMute={() => player.setMuted((m) => !m)}
                onChangeVolume={player.setVolumeSafe}
                onSelectSub={(id) => {
                  const index = id === 'off' ? null : Number(id);
                  setSelectedSubIdx(index);
                  pickedTracksRef.current.subtitle =
                    index === null
                      ? 'off'
                      : playbackInfo?.subtitleTracks.find((t) => t.index === index);
                }}
                subtitleSize={currentUser.subtitleSize}
                onSelectSubtitleSize={(subtitleSize) => onUpdateProfile({ subtitleSize })}
                keepHonorifics={currentUser.subtitleHonorifics}
                keepSoundDescriptions={currentUser.subtitleSoundDescriptions}
                onToggleHonorifics={(subtitleHonorifics) => onUpdateProfile({ subtitleHonorifics })}
                onToggleSoundDescriptions={(subtitleSoundDescriptions) =>
                  onUpdateProfile({ subtitleSoundDescriptions })
                }
                onSelectAudio={(id) => {
                  setSelectedAudioIdx(Number(id));
                  pickedTracksRef.current.audio = playbackInfo?.audioTracks.find(
                    (t) => t.index === Number(id)
                  );
                }}
                qualities={playbackInfo?.qualities}
                quality={quality}
                onSelectQuality={(id) => {
                  setChosenQuality(id);
                  saveVideoQuality(id);
                }}
                onSelectSpeedIdx={player.setSpeedIdx}
                onToggleAutoSkipSegments={player.toggleAutoSkipSegments}
                onToggleSkipRecaps={player.toggleSkipRecaps}
                onToggleAutoNext={player.toggleAutoNext}
                onToggleTheater={() => player.setTheaterMode((v) => !v)}
                onToggleFullscreen={player.toggleFullscreen}
                onManageSubtitles={
                  isAdmin && onManageSubtitles
                    ? () =>
                        onManageSubtitles(
                          item,
                          isMovieFormat(item.format)
                            ? undefined
                            : { season: playingSeason, episode: epNum }
                        )
                    : undefined
                }
                onScreenshot={() =>
                  void screenshot.takeScreenshot(
                    screenshotFileName(
                      item.title,
                      player.currentTime,
                      currentEpisode
                        ? {
                            season: playingSeason,
                            number: shownNumber(item, currentEpisode.number, playingSeason),
                            multiSeason: hasSeveralSeasons(item, playingSeason),
                          }
                        : undefined
                    )
                  )
                }
              />
              <ChatPopups
                messages={chatPopups}
                currentUser={currentUser}
                assignedUsername={sync.assignedUsername}
              />
            </div>

            {player.isFullscreen && currentUser.syncplayEnabled && sync.connected && fsChatOpen && (
              <aside
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="flex h-72 w-full shrink-0 flex-col border-t border-white/10 bg-surface-dim select-text landscape:h-full landscape:w-72 landscape:border-l landscape:border-t-0 md:landscape:w-80 lg:landscape:w-[340px]"
              >
                <SyncplayRoomHeader
                  currentUser={currentUser}
                  myUsername={sync.assignedUsername}
                  roomName={sync.roomName}
                  serverAddress={sync.serverAddress}
                  needsPassword={sync.needsPassword}
                  isReady={sync.isReady}
                  peers={sync.peers}
                  currentFileName={syncFileName}
                  onToggleReady={sync.toggleReady}
                  onLeave={sync.leave}
                  onSaveRooms={onSaveRooms}
                  trailing={
                    <button
                      type="button"
                      onClick={() => setFsChatOpen(false)}
                      title="Hide Chat"
                      aria-label="Hide Chat"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white sm:h-7 sm:w-7"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  }
                />
                <SyncplayChat
                  messages={sync.messages}
                  currentUser={currentUser}
                  assignedUsername={sync.assignedUsername}
                  unreadDividerMessageId={unreadDividerId}
                  onSendMessage={(text) => {
                    setUnreadDividerId(null);
                    sync.sendMessage(text);
                  }}
                  onChangeChatColor={(chatColor) => onUpdateProfile({ chatColor })}
                  autoFocusInput
                />
              </aside>
            )}
          </div>

          {/* In one column: the room, the title, then the episodes */}
          <div className={`min-w-0 max-lg:order-2 ${effectiveTheaterMode ? 'md:self-start' : ''}`}>
            {touch ? (
              // The episode comes first here, so nothing is shown before it is known
              !waitingForEpisodes && (
              <TouchWatchInfo
                item={item}
                episode={currentEpisode}
                episodeCode={
                  currentEpisode &&
                  formatEpisodeLabel(item, currentEpisode)
                }
                menu={moreMenu}
                onOpenDetails={onBackToDetail}
              />
              )
            ) : (
              <WatchShowInfo item={item} onOpenDetails={onBackToDetail} />
            )}
          </div>
        </div>

        {hasRightRail && (
          <WatchSideRail
            item={item}
            currentUser={currentUser}
            isAdmin={isAdmin}
            hasEpisodes={hasEpisodes}
            isLoading={waitingForEpisodes}
            hasSyncplay={hasSyncplayRail}
            stacked={oneColumn}
            touch={touch}
            roomCollapsed={roomCollapsed}
            onCollapseRoom={setRoomCollapsed}
            roomRef={roomRef}
            tab={railTab}
            onSelectTab={setRailTab}
            seasonGroups={shownGroups}
            browsingSeason={showsAll ? 'all' : shownSeason(item, browsingSeason)}
            playingSeason={playingSeason}
            playingEpisode={epNum}
            playingPct={
              chosenInfo && player.currentTime > 0 && durationSec > 0
                ? Math.min(100, (player.currentTime / durationSec) * 100)
                : undefined
            }
            onSelectBrowsingSeason={(season) => {
              setInReleaseOrder(season === 'all');
              if (season !== 'all') setBrowsingSeason(season);
            }}
            onSelectEpisode={selectEpisode}
            onOpenReleases={onOpenReleases}
            sync={sync}
            syncFileName={syncFileName}
            unreadDividerMessageId={unreadDividerId}
            onClearUnreadDivider={() => setUnreadDividerId(null)}
            onChangeChatColor={(chatColor) => onUpdateProfile({ chatColor })}
            onSaveRooms={onSaveRooms}
          />
        )}
      </div>
    </div>
  );
}
