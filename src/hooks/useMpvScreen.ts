import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { playbackApi, ProgressReport } from '../api/playbackApi';
import { SyncMessage } from '../types';
import { MpvExpected, readMpv, SETTLE_MS } from '../utils/mpvSync';
import { MpvChange, mpvScreen } from '../utils/tauriDesktop';

const POLL_MS = 250;
const PROGRESS_MS = 8000;

export interface MpvScreenOptions {
  /** Null while the episode's stream info is still loading. */
  itemId: string | null;
  mediaSourceId?: string;
  title: string;
  startSec: number;
  inRoom: boolean;
  isPlaying: boolean;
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
  saveProgress: (report: ProgressReport) => Promise<void>;
}

/** Plays one video in MPV and keeps it matching the player, both ways. */
export function useMpvScreen(options: MpvScreenOptions) {
  const latest = useRef(options);
  latest.current = options;
  const expected = useRef<MpvExpected>({
    position: 0,
    paused: true,
    at: 0,
    settleUntil: 0,
  });
  /** What progress is saved against: the video actually in MPV, not the one being opened. */
  const shown = useRef<{ itemId: string; mediaSourceId?: string } | null>(null);
  const stoppedReported = useRef(false);
  /** The video MPV is showing, once it is open. */
  const [openItem, setOpenItem] = useState<string | null>(null);

  const apply = useCallback((change: MpvChange) => {
    const now = Date.now();
    expected.current = {
      position: change.seek ?? expected.current.position,
      paused: change.paused ?? expected.current.paused,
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
      const { title, startSec, inRoom } = latest.current;
      const { streamPath } = await playbackApi.getNativeSource(itemId);
      if (cancelled) return;
      expected.current = {
        position: startSec,
        paused: false,
        at: Date.now(),
        settleUntil: Date.now() + SETTLE_MS,
      };
      await mpvScreen.open({
        streamPath,
        title,
        startSec: Math.floor(startSec),
        inRoom,
      });
      if (cancelled) return;
      shown.current = { itemId, mediaSourceId: latest.current.mediaSourceId };
      setOpenItem(itemId);
    };
    open().catch((err: unknown) => {
      if (!cancelled) latest.current.onFailed(err instanceof Error ? err.message : String(err));
    });
    return () => {
      cancelled = true;
      setOpenItem(null);
      if (!stoppedReported.current) report(true);
      shown.current = null;
    };
  }, [itemId, report]);

  // The window goes away with the screen
  useEffect(() => () => void mpvScreen.close().catch(() => {}), []);

  const ready = Boolean(itemId && openItem === itemId);

  useEffect(() => {
    if (ready) apply({ paused: !options.isPlaying });
  }, [ready, options.isPlaying, apply]);

  // The speed is the viewer's own again after leaving a room
  const roomSpeedSet = useRef(false);
  useEffect(() => {
    if (!ready || (options.roomSpeed === null && !roomSpeedSet.current)) return;
    roomSpeedSet.current = options.roomSpeed !== null;
    apply({ speed: options.roomSpeed ?? 1 });
  }, [ready, options.roomSpeed, apply]);

  // Seeks made before MPV took over are already in where it started
  const nonce = options.seekRequest?.nonce;
  const appliedNonce = useRef(nonce);
  useEffect(() => {
    const request = latest.current.seekRequest;
    if (!ready || !request || request.nonce === appliedNonce.current) return;
    appliedNonce.current = request.nonce;
    apply({ seek: request.sec });
  }, [ready, nonce, apply]);

  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let ended = false;
    let loading = false;
    let timer = 0;
    const look = async () => {
      const state = await mpvScreen.state().catch(() => null);
      if (stopped) return;
      if (!state) {
        latest.current.onClosed();
        return;
      }
      const now = Date.now();
      const read = readMpv(expected.current, state, now);
      expected.current = read.expected;
      latest.current.positionRef.current = () => {
        const { position, paused, at } = expected.current;
        return paused ? position : position + (Date.now() - at) / 1000;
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

  const newest = options.messages.at(-1)?.id;
  useEffect(() => {
    if (!ready || newest === undefined) return;
    const text = latest.current.messages.map((m) => `${m.sender}: ${m.text}`).join('\n');
    void mpvScreen.showText(text).catch(() => {});
  }, [ready, newest]);
}
