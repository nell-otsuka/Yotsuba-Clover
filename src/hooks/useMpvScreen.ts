import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { playbackApi, ProgressReport } from '../api/playbackApi';
import type { SyncMessage } from '../types';
import { endedTooEarly, MpvExpected, MpvTracks, readMpv, SETTLE_MS } from '../utils/mpvSync';
import { MpvChange, mpvScreen, MpvState } from '../utils/tauriDesktop';

const POLL_MS = 250;
const PROGRESS_MS = 8000;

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

export function shouldApplyMpvSeek(
  ready: boolean,
  request: { sec: number; nonce: number } | null,
  appliedNonce: number | undefined
): boolean {
  return Boolean(ready && request && request.nonce !== appliedNonce);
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
    const { saveProgress } = latest.current;
    const { position, paused } = expected.current;
    if (position <= 1) return;
    if (stopped) stoppedReported.current = true;
    void saveProgress({
      ...target,
      positionSec: position,
      isPaused: paused,
      stopped,
    }).catch(() => {});
  }, []);

  const { itemId } = options;
  useEffect(() => {
    if (!itemId) return;
    let cancelled = false;
    stoppedReported.current = false;
    const open = async () => {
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
      } = latest.current;
      const { streamPath } = await playbackApi.getNativeSource(itemId, mediaSourceId);
      if (cancelled) return;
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
      if (cancelled) {
        if (!mountedRef.current) {
          void mpvScreen.close().catch(() => {});
        }
        return;
      }
      shown.current = { itemId, mediaSourceId: latest.current.mediaSourceId };
      setOpenItem(itemId);
    };
    open().catch((err: unknown) => {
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

  useEffect(() => {
    if (ready) apply({ paused: !options.isPlaying });
  }, [ready, options.isPlaying, apply]);

  // Apply room or solo playback speed changes, keeping the user's mpv.conf speed on initial solo 1x
  const appliedSpeedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) {
      appliedSpeedRef.current = null;
      return;
    }
    const target = options.roomSpeed ?? options.playbackRate;
    if (target === undefined) return;
    if (appliedSpeedRef.current === null && options.roomSpeed === null && target === 1) {
      appliedSpeedRef.current = 1;
      return;
    }
    if (appliedSpeedRef.current === target) return;
    appliedSpeedRef.current = target;
    apply({ speed: target });
  }, [ready, options.roomSpeed, options.playbackRate, apply]);

  // Seeks made before MPV took over are already in where it started
  const nonce = options.seekRequest?.nonce;
  const appliedNonce = useRef<number | undefined>(nonce);
  const prevSeekItemIdRef = useRef(itemId);
  useEffect(() => {
    if (prevSeekItemIdRef.current === itemId) return;
    prevSeekItemIdRef.current = itemId;
    appliedNonce.current = undefined;
  }, [itemId]);
  useEffect(() => {
    const request = latest.current.seekRequest;
    if (!shouldApplyMpvSeek(ready, request, appliedNonce.current) || !request) return;
    appliedNonce.current = request.nonce;
    apply({ seek: request.sec });
  }, [ready, nonce, apply]);

  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let ended = false;
    let loading = false;
    let hasStarted = false;
    let timer = 0;
    const look = async () => {
      let state: MpvState | null;
      try {
        state = await mpvScreen.state();
      } catch {
        // Keep polling on transient IPC errors instead of falsely closing the screen.
        if (!stopped) timer = window.setTimeout(look, POLL_MS);
        return;
      }
      if (stopped) return;
      if (!state) {
        if (hasStarted) latest.current.onClosed();
        else latest.current.onLost('It closed before the video started');
        return;
      }
      if (!state.loading) hasStarted = true;
      const now = Date.now();
      const read = readMpv(expected.current, state, now);
      expected.current = read.expected;
      latest.current.positionRef.current = () => {
        const { position, paused, at, speed = 1 } = expected.current;
        return paused ? position : position + ((Date.now() - at) / 1000) * speed;
      };
      if (!state.loading && now >= read.expected.settleUntil) {
        latest.current.onTime(state.position);
      }
      if (read.soughtTo !== undefined) latest.current.onViewerSeek(read.soughtTo);
      if (read.paused !== undefined) {
        const refusal = latest.current.onViewerPause(read.paused, state.position);
        if (refusal) {
          apply({ paused: true });
          void mpvScreen.showText(refusal).catch(() => {});
        }
      }
      if (loading !== state.loading) latest.current.onLoading((loading = state.loading));
      if (state.ended && !ended) {
        report(true);
        if (endedTooEarly(state.position, latest.current.durationSec)) {
          latest.current.onLost('The video stopped before its end');
          return;
        }
        latest.current.onEnded();
      }
      ended = state.ended;
      timer = window.setTimeout(look, POLL_MS);
    };
    timer = window.setTimeout(look, POLL_MS);
    const progress = window.setInterval(() => {
      if (!expected.current.paused) report(false);
    }, PROGRESS_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(progress);
      latest.current.positionRef.current = null;
    };
  }, [ready, apply, report]);

  const osdText = options.messages.map((m) => `${m.sender}: ${m.text}`).join('\n');
  const hadOsdRef = useRef(false);
  useEffect(() => {
    if (!ready) {
      hadOsdRef.current = false;
      return;
    }
    if (!osdText) {
      if (hadOsdRef.current) {
        hadOsdRef.current = false;
        void mpvScreen.showText('').catch(() => {});
      }
      return;
    }
    hadOsdRef.current = true;
    void mpvScreen.showText(osdText).catch(() => {});
  }, [ready, osdText]);
}
