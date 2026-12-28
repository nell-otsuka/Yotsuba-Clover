import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaItem, UserAccount } from '../types';
import {
  clampVolume,
  loadPlayerVolume,
  resolvePlaybackRate,
  savePlayerVolume,
} from '../utils/playerVolume';
import { usePlayerFullscreen } from './usePlayerFullscreen';
import { shouldIgnorePlayerShortcut, usePlayerKeyboard } from './usePlayerKeyboard';

export { shouldIgnorePlayerShortcut };

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const NORMAL_SPEED_IDX = 1;

interface UsePlayerOptions {
  item: MediaItem;
  currentUser: UserAccount;
  durationSec: number;
  initialTimeSec: number;
  /** Changes when the active episode changes so position resets without reacting to async metadata. */
  episodeKey?: string;
  /** The watch party's speed while in one; it locks the speed controls. */
  syncRate?: number | null;
  /** Why Play is locked in a watch party, or null. */
  playLock?: string | null;
  playerRef: RefObject<HTMLDivElement | null>;
  onKeyboardSeek?: (sec: number) => void;
  onKeyboardTogglePlay?: () => void;
  onBeforeEscape?: () => boolean;
  onUpdateProfile?: (patch: Partial<UserAccount>) => void;
}

function usePlayerPreferenceToggles(
  currentUser: UserAccount,
  onUpdateProfile?: (patch: Partial<UserAccount>) => void
) {
  const { autoPlay, autoSkipSegments, skipRecaps, autoNext } = currentUser;
  const onUpdateProfileRef = useRef(onUpdateProfile);
  onUpdateProfileRef.current = onUpdateProfile;
  const prefValuesRef = useRef({ autoSkipSegments, skipRecaps, autoNext });
  prefValuesRef.current = { autoSkipSegments, skipRecaps, autoNext };

  return {
    autoPlay,
    autoSkipSegments,
    skipRecaps,
    autoNext,
    toggleAutoSkipSegments: useCallback(() => {
      onUpdateProfileRef.current?.({ autoSkipSegments: !prefValuesRef.current.autoSkipSegments });
    }, []),
    toggleSkipRecaps: useCallback(() => {
      onUpdateProfileRef.current?.({ skipRecaps: !prefValuesRef.current.skipRecaps });
    }, []),
    toggleAutoNext: useCallback(() => {
      onUpdateProfileRef.current?.({ autoNext: !prefValuesRef.current.autoNext });
    }, []),
  };
}

interface PlaybackResetOptions {
  itemId: string;
  userId: string;
  resolvedEpisodeKey: string;
  initialTimeSec: number;
  startsPlaying: boolean;
  setCurrentTime: (sec: number) => void;
  setIsPlaying: (playing: boolean) => void;
}

function usePlayerPlaybackReset({
  itemId,
  userId,
  resolvedEpisodeKey,
  initialTimeSec,
  startsPlaying,
  setCurrentTime,
  setIsPlaying,
}: PlaybackResetOptions) {
  const initialTimeSecRef = useRef(initialTimeSec);
  initialTimeSecRef.current = initialTimeSec;
  const startsPlayingRef = useRef(startsPlaying);
  startsPlayingRef.current = startsPlaying;
  const prevResetRef = useRef({ itemId, userId, episodeKey: resolvedEpisodeKey });

  // Reset only when switching titles, users, or episodes (not when async playbackInfo resolves)
  useEffect(() => {
    const prev = prevResetRef.current;
    const itemOrUserChanged = prev.itemId !== itemId || prev.userId !== userId;
    const episodeChanged = prev.episodeKey !== resolvedEpisodeKey;
    prevResetRef.current = { itemId, userId, episodeKey: resolvedEpisodeKey };
    if (!itemOrUserChanged && !episodeChanged) return;
    setCurrentTime(initialTimeSecRef.current);
    if (itemOrUserChanged) setIsPlaying(startsPlayingRef.current);
  }, [itemId, userId, resolvedEpisodeKey, setCurrentTime, setIsPlaying]);
}

function usePlayerMediaState(startsPlaying: boolean, initialTimeSec: number, speedLocked: boolean) {
  const [isPlaying, setIsPlaying] = useState(startsPlaying);
  const [currentTime, setCurrentTime] = useState(initialTimeSec);
  const [initialVol] = useState(() => loadPlayerVolume());
  const [volume, setVolume] = useState(initialVol.volume);
  const [muted, setMuted] = useState(initialVol.muted);
  const [speedIdx, setSpeedIdx] = useState(NORMAL_SPEED_IDX);
  const [isBoosted, setIsBoosted] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const speedLockedRef = useRef(speedLocked);
  speedLockedRef.current = speedLocked;

  useEffect(() => {
    savePlayerVolume({ volume, muted });
  }, [volume, muted]);

  useEffect(() => {
    if (!speedLocked) return;
    setSpeedIdx(NORMAL_SPEED_IDX);
    setIsBoosted(false);
  }, [speedLocked]);

  useEffect(() => {
    if (!isPlaying) setIsBoosted(false);
  }, [isPlaying]);

  const setVolumeSafe = useCallback((nextVol: number) => {
    const clamped = clampVolume(nextVol);
    setVolume(clamped);
    setMuted(clamped === 0);
  }, []);

  const setSpeedIdxSafe = useCallback((nextIdx: number) => {
    setSpeedIdx(speedLockedRef.current ? NORMAL_SPEED_IDX : nextIdx);
  }, []);

  const setBoosted = useCallback((boosted: boolean) => {
    setIsBoosted(boosted && !speedLockedRef.current);
  }, []);

  return {
    isPlaying, setIsPlaying, currentTime, setCurrentTime,
    volume, setVolume, setVolumeSafe, muted, setMuted,
    speedIdx, setSpeedIdxSafe, isBoosted, setIsBoosted, setBoosted,
    theaterMode, setTheaterMode, volumeRef, speedLockedRef,
  };
}

export function usePlayer(options: UsePlayerOptions) {
  const { item, currentUser, durationSec, initialTimeSec, episodeKey, syncRate = null, playLock = null, playerRef } = options;
  const startsPlaying = currentUser.autoPlay && !playLock;
  const media = usePlayerMediaState(startsPlaying, initialTimeSec, syncRate !== null);
  const currentTimeRef = useRef(media.currentTime);
  currentTimeRef.current = media.currentTime;
  const isPlayingRef = useRef(media.isPlaying);
  isPlayingRef.current = media.isPlaying;
  // Kept in refs so the keyboard listener is not restarted, which would drop a held Space
  const togglePlayCbRef = useRef(options.onKeyboardTogglePlay);
  togglePlayCbRef.current = options.onKeyboardTogglePlay;
  const keyboardSeekRef = useRef(options.onKeyboardSeek);
  keyboardSeekRef.current = options.onKeyboardSeek;
  const durationRef = useRef(durationSec);
  durationRef.current = durationSec;
  const beforeEscapeRef = useRef(options.onBeforeEscape);
  beforeEscapeRef.current = options.onBeforeEscape;

  usePlayerPlaybackReset({
    itemId: item.id,
    userId: currentUser.id,
    resolvedEpisodeKey: episodeKey ?? item.id,
    initialTimeSec,
    startsPlaying,
    setCurrentTime: media.setCurrentTime,
    setIsPlaying: media.setIsPlaying,
  });

  const { isFullscreen, toggleFullscreen } = usePlayerFullscreen(playerRef, isPlayingRef);
  usePlayerKeyboard({
    isPlayingRef,
    speedLockedRef: media.speedLockedRef,
    togglePlayCbRef,
    keyboardSeekRef,
    durationRef,
    currentTimeRef,
    volumeRef: media.volumeRef,
    beforeEscapeRef,
    setIsPlaying: media.setIsPlaying,
    setIsBoosted: media.setIsBoosted,
    setMuted: media.setMuted,
    setTheaterMode: media.setTheaterMode,
    setCurrentTime: media.setCurrentTime,
    setVolume: media.setVolume,
    toggleFullscreen,
  });

  const prefs = usePlayerPreferenceToggles(currentUser, options.onUpdateProfile);
  const playbackRate = resolvePlaybackRate({
    selectedRate: PLAYBACK_SPEEDS[media.speedIdx] ?? 1,
    isBoosted: media.isBoosted,
    syncRate,
  });

  const {
    isPlaying, setIsPlaying, currentTime, setCurrentTime, volume, setVolumeSafe,
    muted, setMuted, speedIdx, setSpeedIdxSafe, isBoosted, setBoosted, theaterMode, setTheaterMode,
  } = media;

  return {
    isPlaying, setIsPlaying, currentTime, setCurrentTime, volume, setVolumeSafe,
    muted, setMuted, speedIdx, setSpeedIdx: setSpeedIdxSafe, playbackRate,
    isBoosted, setBoosted, theaterMode, setTheaterMode, isFullscreen, toggleFullscreen, ...prefs,
  };
}
