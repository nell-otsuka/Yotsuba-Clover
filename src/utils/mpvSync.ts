import type { PlaybackInfo } from '../api/playbackApi';
import type { MpvState } from './tauriDesktop';

export interface MpvTracks {
  /** Tracks count from 1, and subtitles with a file of their own come after the ones in the video. */
  audioTrack?: number;
  subtitleTrack?: number;
  /** Addresses of those subtitles, after the one of the stream. */
  subtitleFiles: string[];
}

/** The tracks chosen in the player, the way MPV counts them. */
export function mpvTracks(
  info: PlaybackInfo,
  audioIndex: number | undefined,
  subtitleIndex: number | null
): MpvTracks {
  // One that leaves out foreign lines is also sent as a file, with those lines added
  const files = info.subtitleTracks.filter(
    (t) => !t.hidden && !t.isPicture && (t.isExternal || t.foreignIndex !== undefined)
  );
  const chosen = info.subtitleTracks.find((t) => t.index === subtitleIndex);
  const file = chosen ? files.indexOf(chosen) : -1;
  return {
    audioTrack: info.audioTracks.find((t) => t.index === audioIndex)?.trackInFile,
    subtitleTrack: file >= 0 ? (info.subtitlesInFile ?? 0) + file + 1 : chosen?.trackInFile,
    subtitleFiles: files.map((t) => {
      const name = encodeURIComponent(t.label.replace(/[^\p{L}\p{N}]+/gu, '-'));
      const isStyled = /^(ass|ssa)$/.test(t.codec) && t.foreignIndex === undefined;
      const foreign = t.foreignIndex === undefined ? '' : `?foreign=${t.foreignIndex}`;
      return `/sub/${t.index}/${name}.${isStyled ? 'ass' : 'vtt'}${foreign}`;
    }),
  };
}

/** True when a video that says it is over stopped long before its end, like a lost connection. */
export function endedTooEarly(position: number, durationSec: number): boolean {
  return position < durationSec - Math.max(60, durationSec * 0.05);
}

/** A jump bigger than this between two looks at MPV was the viewer's doing. */
const SEEK_SEC = 2;
/** How long MPV may take to show what we asked of it. */
export const SETTLE_MS = 600;

/** What MPV should look like if the viewer has not touched it. */
export interface MpvExpected {
  position: number;
  paused: boolean;
  speed?: number;
  /** When `position` was true, in milliseconds. */
  at: number;
  /** Until then MPV may still be catching up with our own command. */
  settleUntil: number;
}

/** What the viewer did in MPV since the last look, and what to expect from now on. */
export function readMpv(
  expected: MpvExpected,
  state: MpvState,
  now: number
): { expected: MpvExpected; paused?: boolean; soughtTo?: number } {
  // Nothing moves while loading, and a jump only shows once it is done
  if (state.loading) return { expected: { ...expected, at: now } };
  if (now < expected.settleUntil) return { expected };
  const speed =
    typeof state.speed === 'number' && Number.isFinite(state.speed) && state.speed > 0
      ? state.speed
      : (expected.speed ?? 1);
  const next: MpvExpected = {
    ...expected,
    position: state.position,
    paused: state.paused,
    speed,
    at: now,
  };
  const moved = expected.paused ? 0 : ((now - expected.at) / 1000) * (expected.speed ?? 1);
  return {
    expected: next,
    // Reaching the end pauses MPV by itself
    paused: state.paused !== expected.paused && !state.ended ? state.paused : undefined,
    soughtTo:
      Math.abs(state.position - (expected.position + moved)) > SEEK_SEC
        ? state.position
        : undefined,
  };
}

/** Where MPV should start: the current playback position after seeking, else the saved resume point. */
export function resolveMpvStartSec(
  hasLocalProgress: boolean,
  currentTime: number,
  resumeSec: number
): number {
  return Math.max(0, hasLocalProgress ? currentTime : resumeSec);
}

/** True when the desktop binary predates the IPC screen commands (`<= v0.4.0`). */
export function isLegacyMpvError(message: string): boolean {
  return /\bmpv_open\b.*not found|unknown command[:\s]+['"`]?mpv_open\b|command\s+['"`]?mpv_open['"`]?\s+not found/i.test(
    message
  );
}
