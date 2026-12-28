import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackInfo, ProgressReport } from '../api/playbackApi';
import type { EpisodeItem, MediaItem, WatchThresholds } from '../types';
import { formatSeason, shownNumber, shownSeason } from '../utils/format';
import type { SkipEpisodeState, SkipKind, SkipRanges } from '../utils/skipSegments';
import {
  createSkipEpisodeState,
  evaluateAutoSkip,
  markManualSeek,
  markUnskipped,
  MIN_RESUME_SEC,
  segmentAt,
  skipTargetSec,
} from '../utils/skipSegments';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import type { NotifyFn } from './useToasts';
import { useWatchProgressSync } from './useWatchProgressSync';
import { useResolvedSkipAction } from './useWatchSkipAction';

/** How long after a skip it can still be taken back. */
const UNSKIP_SEC = 30;

export interface UseWatchSkipAndProgressOptions {
  item: MediaItem;
  currentEpisode: EpisodeItem | undefined;
  playingSeason: number;
  currentEffectiveSeason: number;
  playableJellyfinId: string | null;
  chosenInfo: PlaybackInfo | null;
  loadingStream: boolean;
  durationSec: number;
  watchThresholds: WatchThresholds;
  inWatchParty: boolean;
  touch: boolean;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  autoSkipSegments: boolean;
  skipRecaps: boolean;
  autoNext: boolean;
  nextEpObj: EpisodeItem | null;
  missingEp: EpisodeItem | null;
  continueEp: EpisodeItem | null;
  endsRewatch: boolean;
  setCurrentTime: (sec: number) => void;
  setIsPlaying: (playing: boolean) => void;
  scrubbingRef: MutableRefObject<boolean>;
  currentPositionRef: MutableRefObject<() => number>;
  sendSyncAction: (pos: number, paused: boolean, force: boolean) => void;
  onSelectEpisode: (ep: number, season: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onNotify: NotifyFn;
}

function useSeekHandlers(
  o: UseWatchSkipAndProgressOptions,
  progressDirtyRef: MutableRefObject<boolean>,
  skipStateRef: MutableRefObject<SkipEpisodeState>,
  resumeClearedRef: MutableRefObject<boolean>,
  skipRangesRef: MutableRefObject<SkipRanges>,
  triggerSeek: (sec: number, save?: boolean) => void
) {
  const [isScrubbing, setIsScrubbing] = useState(false);
  const { scrubbingRef, setCurrentTime, touch, sendSyncAction, isPlaying } = o;

  const handleScrub = useCallback(
    (sec: number) => {
      if (!scrubbingRef.current) {
        scrubbingRef.current = true;
        setIsScrubbing(true);
      }
      resumeClearedRef.current = true;
      markManualSeek(skipStateRef.current, skipRangesRef.current, sec);
      progressDirtyRef.current = true;
      setCurrentTime(sec);
      // Fingers aim by the preview picture. Seeking on every move would restart a conversion each time.
      if (!touch) triggerSeek(sec, false);
    },
    [scrubbingRef, resumeClearedRef, skipStateRef, skipRangesRef, progressDirtyRef, setCurrentTime, triggerSeek, touch]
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
      setCurrentTime(sec);
      triggerSeek(sec, true);
      sendSyncAction(sec, !isPlaying, true);
    },
    [scrubbingRef, resumeClearedRef, skipStateRef, skipRangesRef, progressDirtyRef, setCurrentTime, triggerSeek, sendSyncAction, isPlaying]
  );

  return { isScrubbing, handleScrub, handleSeek };
}

function useAutoSkipLogic(
  o: UseWatchSkipAndProgressOptions,
  sync: ReturnType<typeof useWatchProgressSync>,
  skipRefs: {
    skipStateRef: MutableRefObject<SkipEpisodeState>;
    resumeClearedRef: MutableRefObject<boolean>;
    skipRanges: SkipRanges;
  },
  handleSeek: (sec: number, isAutoSkip?: boolean) => void
) {
  const [advanceTo, setAdvanceTo] = useState<EpisodeItem | null>(null);
  const [lastSkip, setLastSkip] = useState<{ kind: SkipKind; fromSec: number; toSec: number } | null>(null);
  const autoNextEp = o.autoNext && !o.endsRewatch ? o.nextEpObj : null;
  const outroEndsVideo =
    o.durationSec > 0 && o.chosenInfo?.outro?.endSec !== undefined && o.chosenInfo.outro.endSec >= o.durationSec - 6;

  const { skipStateRef, resumeClearedRef, skipRanges } = skipRefs;
  const { playableJellyfinId, durationSec, nextEpObj, setCurrentTime, currentPositionRef, onSelectEpisode } = o;

  const skipSegment = useCallback(
    (kind: SkipKind, automatic = false) => {
      const range = skipRanges[kind];
      if (!range) return;
      const from = currentPositionRef.current();
      skipStateRef.current.suppressed.add(kind);
      const next = automatic ? autoNextEp : nextEpObj;
      if (kind === 'outro' && outroEndsVideo && next) {
        if (playableJellyfinId) sync.saveFinished(playableJellyfinId);
        sync.progressDirtyRef.current = true;
        setCurrentTime(durationSec);
        setAdvanceTo(next);
      } else {
        handleSeek(skipTargetSec(range, durationSec), automatic);
        setLastSkip({ kind, fromSec: automatic ? range.startSec : from, toSec: range.endSec });
      }
    },
    [skipRanges, currentPositionRef, skipStateRef, autoNextEp, nextEpObj, outroEndsVideo, playableJellyfinId, sync.saveFinished, sync.progressDirtyRef, setCurrentTime, handleSeek, durationSec]
  );

  useEffect(() => {
    if (!advanceTo) return;
    setAdvanceTo(null);
    onSelectEpisode(advanceTo.number, advanceTo.season ?? 1);
  }, [advanceTo, onSelectEpisode]);

  useEffect(() => {
    if (o.chosenInfo && o.currentTime >= 1) resumeClearedRef.current = true;
    const waitingForResume =
      !resumeClearedRef.current && (o.chosenInfo?.resumeSec ?? 0) > MIN_RESUME_SEC && o.currentTime < 1;
    const kind = evaluateAutoSkip(skipStateRef.current, {
      enabled: o.autoSkipSegments, skipRecaps: o.skipRecaps, isPlaying: o.isPlaying,
      inWatchParty: o.inWatchParty, loading: o.loadingStream || !o.chosenInfo, waitingForResume,
      ranges: skipRanges, currentTime: o.currentTime, durationSec: o.durationSec,
      playbackRate: o.playbackRate, nowMs: Date.now(),
    });
    if (kind) skipSegment(kind, true);
  }, [o.autoSkipSegments, o.skipRecaps, o.isPlaying, o.playbackRate, o.inWatchParty, o.loadingStream, o.chosenInfo, skipRanges, o.currentTime, o.durationSec, skipSegment, resumeClearedRef, skipStateRef]);

  const unskip = useCallback(() => {
    if (!lastSkip) return;
    markUnskipped(skipStateRef.current, lastSkip.kind, lastSkip.fromSec, Date.now());
    setLastSkip(null);
    handleSeek(lastSkip.fromSec);
  }, [lastSkip, skipStateRef, handleSeek]);

  return { autoNextEp, outroEndsVideo, lastSkip, setLastSkip, skipSegment, unskip };
}

export function useWatchSkipAndProgress(options: UseWatchSkipAndProgressOptions) {
  const [endedId, setEndedId] = useState<string | null>(null);
  const skipStateRef = useRef<SkipEpisodeState>(createSkipEpisodeState(null));
  const resumeClearedRef = useRef(false);
  const skipRangesRef = useRef<SkipRanges>({});
  const sync = useWatchProgressSync({
    item: options.item, currentEpisode: options.currentEpisode, playingSeason: options.playingSeason,
    chosenInfo: options.chosenInfo, durationSec: options.durationSec, currentTime: options.currentTime,
    watchThresholds: options.watchThresholds, onWatchProgress: options.onWatchProgress, onSaveProgress: options.onSaveProgress,
  });
  const skipRanges = useMemo(
    () => ({ recap: options.chosenInfo?.recap, intro: options.chosenInfo?.intro, outro: options.chosenInfo?.outro }),
    [options.chosenInfo]
  );
  skipRangesRef.current = skipRanges;
  const seek = useSeekHandlers(options, sync.progressDirtyRef, skipStateRef, resumeClearedRef, skipRangesRef, sync.triggerSeek);
  const auto = useAutoSkipLogic(options, sync, { skipStateRef, resumeClearedRef, skipRanges }, seek.handleSeek);
  const activeSegment = options.chosenInfo ? segmentAt(skipRanges, options.currentTime) : null;
  const hasEnded = endedId !== null && endedId === options.playableJellyfinId && !options.isPlaying && options.currentTime >= options.durationSec - 5;
  const canUnskip = auto.lastSkip !== null && !activeSegment && options.currentTime >= auto.lastSkip.toSec - 2 && options.currentTime < auto.lastSkip.toSec + UNSKIP_SEC;
  const skipAction = useResolvedSkipAction({
    item: options.item, hasEnded, nextEpObj: options.nextEpObj, continueEp: options.continueEp,
    endsRewatch: options.endsRewatch, activeSegment, skipRanges, outroEndsVideo: auto.outroEndsVideo,
    canUnskip, lastSkip: auto.lastSkip, onSelectEpisode: options.onSelectEpisode,
    onSkipSegment: auto.skipSegment, onUnskip: auto.unskip,
  });

  const { reportEndedProgress, triggerSeek, setSeekRequest, progressDirtyRef, reopen } = sync;
  const { setLastSkip, autoNextEp } = auto;
  const { item, autoNext, missingEp, currentEffectiveSeason, onSelectEpisode, setIsPlaying, playableJellyfinId, onNotify } = options;

  const resetForStream = useCallback((nextItemId: string | null, itemChanged: boolean) => {
    if (itemChanged) progressDirtyRef.current = false;
    reopen(nextItemId);
    skipStateRef.current = createSkipEpisodeState(nextItemId ?? null);
    resumeClearedRef.current = false;
    setLastSkip(null);
    setSeekRequest(null);
  }, [progressDirtyRef, reopen, setSeekRequest, setLastSkip]);

  const handleEnded = useCallback(() => {
    reportEndedProgress();
    if (autoNextEp) return onSelectEpisode(autoNextEp.number, autoNextEp.season ?? 1);
    setIsPlaying(false);
    setEndedId(playableJellyfinId ?? null);
    if (autoNext && missingEp) {
      const season = missingEp.displaySeason ?? missingEp.season ?? 1;
      const what = shownSeason(item, season) === shownSeason(item, currentEffectiveSeason)
        ? `Episode ${shownNumber(item, missingEp.number, season)}`
        : formatSeason(season);
      onNotify(`${what} Is Not Installed`, item.title, 'neutral');
    }
  }, [reportEndedProgress, autoNextEp, onSelectEpisode, setIsPlaying, playableJellyfinId, autoNext, missingEp, item, currentEffectiveSeason, onNotify]);

  const markSyncCommandSeek = useCallback((sec: number) => {
    resumeClearedRef.current = true;
    markManualSeek(skipStateRef.current, skipRangesRef.current, sec);
    triggerSeek(sec);
  }, [triggerSeek]);

  return {
    seekRequest: sync.seekRequest, isScrubbing: seek.isScrubbing, scrubbingRef: options.scrubbingRef,
    progressDirtyRef, watchedPct: sync.watchedPct, skipAction, triggerSeek, resetForStream,
    flushDirtyProgress: sync.flushDirtyProgress, handleScrub: seek.handleScrub,
    handleSeek: seek.handleSeek, handleEnded, saveProgress: sync.saveProgress, markSyncCommandSeek,
  };
}
