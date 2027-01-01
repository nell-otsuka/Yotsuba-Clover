import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProgressReport } from '../api/playbackApi';
import type { EpisodeItem, MediaItem, WatchThresholds } from '../types';
import { formatEpisodeLabel, formatSeason, shownSeason } from '../utils/format';
import type { SkipKind, SkipRanges } from '../utils/skipSegments';
import {
  evaluateAutoSkip,
  markUnskipped,
  MIN_RESUME_SEC,
  segmentAt,
  skipTargetSec,
} from '../utils/skipSegments';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import type { usePlayer } from './usePlayer';
import type { NotifyFn } from './useToasts';
import type { useWatchEpisodeState } from './useWatchEpisodeState';
import { useWatchProgressSync } from './useWatchProgressSync';
import type { WatchSession } from './useWatchSession';
import { useResolvedSkipAction } from './useWatchSkipAction';
import type { useWatchStream } from './useWatchStream';

/** How long after a skip it can still be taken back. */
const UNSKIP_SEC = 30;

export interface UseWatchSkipAndProgressOptions {
  item: MediaItem;
  session: WatchSession;
  epState: ReturnType<typeof useWatchEpisodeState>;
  stream: Pick<ReturnType<typeof useWatchStream>, 'chosenInfo' | 'loadingStream' | 'durationSec'>;
  player: Omit<ReturnType<typeof usePlayer>, 'currentTime'>;
  currentTime: number;
  watchThresholds: WatchThresholds;
  sequel?: { title: string; onOpen: () => void };
  inWatchParty: boolean;
  touch: boolean;
  currentPosition: () => number;
  sendSyncAction: (pos: number, paused: boolean, force: boolean) => void;
  onSelectEpisode: (ep: number, season: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onNotify: NotifyFn;
}

function useSeekHandlers(o: UseWatchSkipAndProgressOptions) {
  const [isScrubbing, setIsScrubbing] = useState(false);
  const { touch, sendSyncAction } = o;
  const { scrubbingRef, progressDirtyRef, triggerSeek, noteChosenPosition } = o.session;
  const { setCurrentTime, currentTimeRef, isPlaying } = o.player;
  const { durationSec } = o.stream;

  const handleScrub = useCallback(
    (sec: number) => {
      if (!scrubbingRef.current) {
        scrubbingRef.current = true;
        setIsScrubbing(true);
      }
      noteChosenPosition(sec);
      progressDirtyRef.current = true;
      setCurrentTime(sec);
      // Fingers aim by the preview picture. Seeking on every move would restart a conversion each time.
      if (!touch) triggerSeek(sec, false);
    },
    [scrubbingRef, noteChosenPosition, progressDirtyRef, setCurrentTime, triggerSeek, touch]
  );

  const handleSeek = useCallback(
    (sec: number, isAutoSkip = false) => {
      if (scrubbingRef.current) {
        scrubbingRef.current = false;
        setIsScrubbing(false);
      }
      if (!isAutoSkip) noteChosenPosition(sec);
      setCurrentTime(sec);
      triggerSeek(sec, true);
      sendSyncAction(sec, !isPlaying, true);
    },
    [scrubbingRef, noteChosenPosition, setCurrentTime, triggerSeek, sendSyncAction, isPlaying]
  );

  /** Jumps forward or back from where the video is. */
  const seekBy = useCallback(
    (deltaSec: number) => {
      const sec = Math.max(0, currentTimeRef.current + deltaSec);
      handleSeek(durationSec > 0 ? Math.min(durationSec, sec) : sec);
    },
    [currentTimeRef, handleSeek, durationSec]
  );

  return { isScrubbing, handleScrub, handleSeek, seekBy };
}

function useAutoSkipLogic(
  o: UseWatchSkipAndProgressOptions,
  skipRanges: SkipRanges,
  saveFinished: (itemId: string) => void,
  handleSeek: (sec: number, isAutoSkip?: boolean) => void
) {
  const [advanceTo, setAdvanceTo] = useState<EpisodeItem | null>(null);
  const { currentTime, inWatchParty, currentPosition, onSelectEpisode } = o;
  const { chosenInfo, loadingStream, durationSec } = o.stream;
  const { playableJellyfinId, nextEpObj, endsRewatch } = o.epState;
  const { autoSkipSegments, skipRecaps, autoNext, isPlaying, playbackRate, setCurrentTime } = o.player;
  const { lastSkip, setLastSkip, skipStateRef, resumeClearedRef, progressDirtyRef, roomStartRef } = o.session;
  const autoNextEp = autoNext && !endsRewatch ? nextEpObj : null;
  const outroEndsVideo =
    durationSec > 0 && chosenInfo?.outro?.endSec !== undefined && chosenInfo.outro.endSec >= durationSec - 6;

  const skipSegment = useCallback(
    (kind: SkipKind, automatic = false) => {
      const range = skipRanges[kind];
      if (!range) return;
      const from = currentPosition();
      skipStateRef.current.suppressed.add(kind);
      const next = automatic ? autoNextEp : nextEpObj;
      if (kind === 'outro' && outroEndsVideo && next) {
        if (playableJellyfinId) saveFinished(playableJellyfinId);
        progressDirtyRef.current = true;
        setCurrentTime(durationSec);
        setAdvanceTo(next);
      } else {
        handleSeek(skipTargetSec(range, durationSec), automatic);
        setLastSkip({ kind, fromSec: automatic ? range.startSec : from, toSec: range.endSec });
      }
    },
    [skipRanges, currentPosition, skipStateRef, autoNextEp, nextEpObj, outroEndsVideo, playableJellyfinId, saveFinished, progressDirtyRef, setCurrentTime, handleSeek, setLastSkip, durationSec]
  );

  useEffect(() => {
    if (!advanceTo) return;
    setAdvanceTo(null);
    onSelectEpisode(advanceTo.number, advanceTo.season ?? 1);
  }, [advanceTo, onSelectEpisode]);

  useEffect(() => {
    if (chosenInfo && currentTime >= 1) {
      resumeClearedRef.current = true;
      roomStartRef.current = null;
    }
    const waitingForResume =
      !resumeClearedRef.current && (chosenInfo?.resumeSec ?? 0) > MIN_RESUME_SEC && currentTime < 1;
    const kind = evaluateAutoSkip(skipStateRef.current, {
      enabled: autoSkipSegments, skipRecaps, isPlaying, inWatchParty,
      loading: loadingStream || !chosenInfo, waitingForResume,
      ranges: skipRanges, currentTime, durationSec, playbackRate, nowMs: Date.now(),
    });
    if (kind) skipSegment(kind, true);
  }, [autoSkipSegments, skipRecaps, isPlaying, playbackRate, inWatchParty, loadingStream, chosenInfo, skipRanges, currentTime, durationSec, skipSegment, resumeClearedRef, roomStartRef, skipStateRef]);

  const unskip = useCallback(() => {
    if (!lastSkip) return;
    markUnskipped(skipStateRef.current, lastSkip.kind, lastSkip.fromSec, Date.now());
    setLastSkip(null);
    handleSeek(lastSkip.fromSec);
  }, [lastSkip, setLastSkip, skipStateRef, handleSeek]);

  return { autoNextEp, outroEndsVideo, skipSegment, unskip };
}

/** What happens at the end of the video: the next episode starts, or the player says why not. */
function useEndedHandler(
  o: UseWatchSkipAndProgressOptions,
  autoNextEp: EpisodeItem | null,
  reportEndedProgress: () => void
) {
  const [endedId, setEndedId] = useState<string | null>(null);
  const { item, onSelectEpisode, onNotify, sendSyncAction } = o;
  const { durationSec } = o.stream;
  const { autoNext, setIsPlaying } = o.player;
  const { missingEp, currentEffectiveSeason, playableJellyfinId } = o.epState;

  const handleEnded = useCallback(() => {
    reportEndedProgress();
    if (autoNextEp) return onSelectEpisode(autoNextEp.number, autoNextEp.season ?? 1);
    setIsPlaying(false);
    // A room that is still playing would start the video again
    sendSyncAction(durationSec, true, false);
    setEndedId(playableJellyfinId);
    if (autoNext && missingEp) {
      const season = missingEp.displaySeason ?? missingEp.season ?? 1;
      const what =
        missingEp.place !== undefined ||
        shownSeason(item, season, missingEp.number) === shownSeason(item, currentEffectiveSeason)
          ? formatEpisodeLabel(item, missingEp)
          : formatSeason(season);
      onNotify(`${what} Is Not Installed`, item.title, 'neutral');
    }
  }, [reportEndedProgress, autoNextEp, onSelectEpisode, setIsPlaying, sendSyncAction, durationSec, playableJellyfinId, autoNext, missingEp, item, currentEffectiveSeason, onNotify]);

  const hasEnded =
    endedId !== null && endedId === playableJellyfinId && !o.player.isPlaying && o.currentTime >= o.stream.durationSec - 5;
  return { hasEnded, handleEnded };
}

export function useWatchSkipAndProgress(options: UseWatchSkipAndProgressOptions) {
  const { item, session, epState, currentTime } = options;
  const { chosenInfo, durationSec } = options.stream;
  const { lastSkip } = session;
  const sync = useWatchProgressSync({
    item, session, currentEpisode: epState.currentEpisode, playingSeason: epState.playingSeason,
    chosenInfo, durationSec, currentTime, watchThresholds: options.watchThresholds,
    onWatchProgress: options.onWatchProgress, onSaveProgress: options.onSaveProgress,
  });
  const skipRanges = useMemo(
    () => ({ recap: chosenInfo?.recap, intro: chosenInfo?.intro, outro: chosenInfo?.outro }),
    [chosenInfo]
  );
  session.skipRangesRef.current = skipRanges;
  const seek = useSeekHandlers(options);
  const auto = useAutoSkipLogic(options, skipRanges, sync.saveFinished, seek.handleSeek);
  const { hasEnded, handleEnded } = useEndedHandler(options, auto.autoNextEp, sync.reportEndedProgress);
  const activeSegment = chosenInfo ? segmentAt(skipRanges, currentTime) : null;
  const canUnskip =
    lastSkip !== null && !activeSegment && currentTime >= lastSkip.toSec - 2 && currentTime < lastSkip.toSec + UNSKIP_SEC;
  const skipAction = useResolvedSkipAction({
    item, hasEnded, nextEpObj: epState.nextEpObj, continueEp: epState.continueEp, sequel: options.sequel,
    endsRewatch: epState.endsRewatch, activeSegment, skipRanges, outroEndsVideo: auto.outroEndsVideo,
    canUnskip, lastSkip, onSelectEpisode: options.onSelectEpisode,
    onSkipSegment: auto.skipSegment, onUnskip: auto.unskip,
  });

  return {
    ...seek, skipAction, handleEnded, watchedPct: sync.watchedPct, saveProgress: sync.saveProgress,
    seekRequest: session.seekRequest, scrubbingRef: session.scrubbingRef, progressDirtyRef: session.progressDirtyRef,
  };
}
