import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProgressReport } from '../api/playbackApi';
import { playbackApi } from '../api/playbackApi';
import type { SyncMessage } from '../types';
import type { MpvExpected, MpvTracks } from '../utils/mpvSync';
import { SETTLE_MS } from '../utils/mpvSync';
import type { MpvChange } from '../utils/tauriDesktop';
import { mpvScreen } from '../utils/tauriDesktop';
import {
  shouldApplyMpvSeek,
  useMpvControlSync,
  useMpvScreenPolling,
} from './useMpvScreenPolling';

export { shouldApplyMpvSeek };

export interface MpvScreenOptions {
  /** Null while the episode's stream info is still loading. */
  itemId: string | null;
  mediaSourceId?: string;
  title: string;
  startSec: number;
  durationSec: number;
  /** What is chosen in the menus of the player, or null while that is not known. */
  tracks: MpvTracks | null;
  inRoom: boolean;
  isAnime?: boolean;
  subtitlesOff?: boolean;
  subtitleLanguages?: string;
  isPlaying: boolean;
  /** The playback speed selected while watching alone. */
  playbackRate?: number;
  /** The speed the room asks for, or null when watching alone. */
  roomSpeed: number | null;
  seekRequest: { sec: number; nonce: number } | null;
  /** New chat messages to show over the video. */
  messages: readonly SyncMessage[];
  /** Set to where MPV is, so reports to the room are exact. */
  positionRef: MutableRefObject<(() => number) | null>;
  onTime: (sec: number) => void;
  /** The viewer pressed play or pause in MPV. False when the room does not allow it. */
  onViewerPause: (paused: boolean, position: number) => string | null;
  onViewerSeek: (position: number) => void;
  onLoading: (loading: boolean) => void;
  onEnded: () => void;
  /** The MPV window was closed. */
  onClosed: () => void;
  onFailed: (message: string) => void;
  /** MPV was open, but the video did not start or did not go on. */
  onLost: (message: string) => void;
  saveProgress: (report: ProgressReport) => Promise<void>;
}

/** What the desktop app says when MPV does not react, in words that help. */
function describeMpvError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return /timed out|connect to MPV|MPV closed/i.test(message)
    ? 'MPV does not answer. Close it and try again.'
    : message;
}

async function openMpvVideo(
  itemId: string,
  options: MpvScreenOptions,
  expected: MutableRefObject<MpvExpected>,
  isCancelled: () => boolean
): Promise<boolean> {
  const {
    title,
    startSec,
    inRoom,
    isPlaying,
    isAnime,
    subtitlesOff,
    subtitleLanguages,
    mediaSourceId,
    roomSpeed,
    playbackRate,
    tracks,
  } = options;
  const { streamPath } = await playbackApi.getNativeSource(itemId, mediaSourceId);
  if (isCancelled()) return false;
  const initialPaused = !isPlaying;
  expected.current = {
    position: startSec,
    paused: initialPaused,
    speed: roomSpeed ?? playbackRate ?? 1,
    at: Date.now(),
    settleUntil: Date.now() + SETTLE_MS,
  };
  await mpvScreen.open({
    streamPath,
    title,
    startSec: Math.floor(startSec),
    inRoom,
    paused: initialPaused,
    isAnime,
    subtitlesOff,
    subtitleLanguages,
    audioTrack: tracks?.audioTrack,
    subtitleTrack: tracks?.subtitleTrack,
    subtitlePaths: tracks?.subtitleFiles.map((file) => streamPath + file),
  });
  return true;
}

/** Plays one video in MPV and keeps it matching the player, both ways. */
export function useMpvScreen(options: MpvScreenOptions) {
  const latest = useRef(options);
  latest.current = options;
  const expected = useRef<MpvExpected>({
    position: 0,
    paused: true,
    speed: 1,
    at: 0,
    settleUntil: 0,
  });
  /** What progress is saved against: the video actually in MPV, not the one being opened. */
  const shown = useRef<{ itemId: string; mediaSourceId?: string } | null>(null);
  const stoppedReported = useRef(false);
  const mountedRef = useRef(true);
  /** The video MPV is showing, once it is open. */
  const [openItem, setOpenItem] = useState<string | null>(null);

  const apply = useCallback((change: MpvChange) => {
    const now = Date.now();
    expected.current = {
      position: change.seek ?? expected.current.position,
      paused: change.paused ?? expected.current.paused,
      speed: change.speed ?? expected.current.speed,
      at: now,
      settleUntil: now + SETTLE_MS,
    };
    void mpvScreen.apply(change).catch(() => {});
  }, []);

  const report = useCallback((stopped: boolean) => {
    const target = shown.current;
    if (!target) return;
    const { position, paused } = expected.current;
    if (position <= 1) return;
    if (stopped) stoppedReported.current = true;
    void latest.current
      .saveProgress({ ...target, positionSec: position, isPaused: paused, stopped })
      .catch(() => {});
  }, []);

  const { itemId } = options;
  useEffect(() => {
    if (!itemId) return;
    let cancelled = false;
    stoppedReported.current = false;
    openMpvVideo(itemId, latest.current, expected, () => cancelled)
      .then((opened) => {
        if (!opened) return;
        if (cancelled) {
          // Nothing follows it that would take its window over
          if (!mountedRef.current || latest.current.itemId === null) void mpvScreen.close().catch(() => {});
          return;
        }
        shown.current = { itemId, mediaSourceId: latest.current.mediaSourceId };
        setOpenItem(itemId);
      })
      .catch((err: unknown) => {
        if (!cancelled) latest.current.onFailed(describeMpvError(err));
      });
    return () => {
      cancelled = true;
      setOpenItem(null);
      if (!stoppedReported.current) report(true);
      shown.current = null;
    };
  }, [itemId, report]);

  // The window goes away with the screen
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void mpvScreen.close().catch(() => {});
    };
  }, []);

  const ready = Boolean(itemId && openItem === itemId);
  useMpvControlSync(ready, options, latest, apply);
  useMpvScreenPolling(ready, { latest, expected, apply, report });
}
