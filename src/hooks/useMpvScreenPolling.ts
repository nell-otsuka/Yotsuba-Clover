import type { MutableRefObject } from 'react';
import { useEffect, useRef } from 'react';
import { endedTooEarly, readMpv } from '../utils/mpvSync';
import type { MpvExpected } from '../utils/mpvSync';
import type { MpvChange, MpvState } from '../utils/tauriDesktop';
import { mpvScreen } from '../utils/tauriDesktop';
import type { MpvScreenOptions } from './useMpvScreen';

const POLL_MS = 250;
const PROGRESS_MS = 8000;

interface PollState {
  hasStarted: boolean;
  ended: boolean;
  loading: boolean;
}

interface PollDeps {
  latest: MutableRefObject<MpvScreenOptions>;
  expected: MutableRefObject<MpvExpected>;
  apply: (change: MpvChange) => void;
  report: (stopped: boolean) => void;
}

function handleMpvState(state: MpvState | null, poll: PollState, deps: PollDeps): boolean {
  const { latest, expected, apply, report } = deps;
  if (!state) {
    if (poll.hasStarted) latest.current.onClosed();
    else latest.current.onLost('It closed before the video started');
    return false;
  }
  if (!state.loading) poll.hasStarted = true;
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
  if (poll.loading !== state.loading) {
    poll.loading = state.loading;
    latest.current.onLoading(state.loading);
  }
  if (state.ended && !poll.ended) {
    report(true);
    if (endedTooEarly(state.position, latest.current.durationSec)) {
      latest.current.onLost('The video stopped before its end');
      return false;
    }
    latest.current.onEnded();
  }
  poll.ended = state.ended;
  return true;
}

export function shouldApplyMpvSeek(
  ready: boolean,
  request: { sec: number; nonce: number } | null,
  appliedNonce: number | undefined
): boolean {
  return Boolean(ready && request && request.nonce !== appliedNonce);
}

/** Keeps MPV playback state, seeks, speed, and OSD messages synchronized with the player UI. */
export function useMpvControlSync(
  ready: boolean,
  options: MpvScreenOptions,
  latest: MutableRefObject<MpvScreenOptions>,
  apply: (change: MpvChange) => void
) {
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
  const { itemId } = options;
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
  }, [ready, nonce, latest, apply]);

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

/** Polls MPV IPC status and periodically reports progress while playing. */
export function useMpvScreenPolling(ready: boolean, deps: PollDeps) {
  const { latest, expected, apply, report } = deps;
  useEffect(() => {
    if (!ready) return;
    const { positionRef } = latest.current;
    let stopped = false;
    let timer = 0;
    const poll: PollState = { hasStarted: false, ended: false, loading: false };
    const scheduleLook = () => {
      timer = window.setTimeout(() => {
        void look();
      }, POLL_MS);
    };
    const look = async () => {
      let state: MpvState | null;
      try {
        state = await mpvScreen.state();
      } catch {
        // Keep polling on transient IPC errors instead of falsely closing the screen.
        if (!stopped) scheduleLook();
        return;
      }
      if (stopped) return;
      if (!handleMpvState(state, poll, { latest, expected, apply, report })) return;
      scheduleLook();
    };
    scheduleLook();
    const progress = window.setInterval(() => {
      if (!expected.current.paused) report(false);
    }, PROGRESS_MS);
    const clearLoading = () => latest.current.onLoading(false);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(progress);
      positionRef.current = null;
      clearLoading();
    };
  }, [ready, latest, expected, apply, report]);
}
