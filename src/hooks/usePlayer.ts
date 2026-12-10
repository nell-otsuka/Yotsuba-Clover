import { RefObject, useCallback, useEffect, useState } from 'react';
import { MediaItem, UserAccount } from '../types';
import { isTauriRuntime, toggleTauriFullscreen } from '../utils/tauriDesktop';

export const SUB_TRACKS = ['EN ASS (Styled)', 'EN SRT', 'Off'];
export const AUDIO_TRACKS = ['Japanese · Original', 'English'];
export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];

interface UsePlayerOptions {
  item: MediaItem;
  currentUser: UserAccount;
  durationSec: number;
  initialTimeSec: number;
  isLiveVideo: boolean;
  playerRef: RefObject<HTMLDivElement | null>;
  onKeyboardSeek?: (sec: number) => void;
}

export function usePlayer({
  item,
  currentUser,
  durationSec,
  initialTimeSec,
  isLiveVideo,
  playerRef,
  onKeyboardSeek,
}: UsePlayerOptions) {
  const defaultSub =
    currentUser.preferredSubs === 'off'
      ? SUB_TRACKS[2]
      : item.category === 'anime'
      ? SUB_TRACKS[0]
      : SUB_TRACKS[1];

  const defaultAudio =
    currentUser.preferredAudio === 'english' || item.category !== 'anime'
      ? AUDIO_TRACKS[1]
      : AUDIO_TRACKS[0];

  const [isPlaying, setIsPlaying] = useState(currentUser.autoPlay);
  const [currentTime, setCurrentTime] = useState(initialTimeSec);
  const [volume, setVolume] = useState(82);
  const [muted, setMuted] = useState(false);
  const [subTrack, setSubTrack] = useState(defaultSub);
  const [audioTrack, setAudioTrack] = useState(defaultAudio);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [theaterMode, setTheaterMode] = useState(false);
  const [lightsOff, setLightsOff] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoPlay, setAutoPlay] = useState(currentUser.autoPlay);
  const [autoSkipIntro, setAutoSkipIntro] = useState(currentUser.autoSkipIntro);
  const [autoNext, setAutoNext] = useState(currentUser.autoNext);

  useEffect(() => {
    setCurrentTime(initialTimeSec);
    setIsPlaying(currentUser.autoPlay);
    setSubTrack(defaultSub);
    setAudioTrack(defaultAudio);
    setAutoPlay(currentUser.autoPlay);
    setAutoSkipIntro(currentUser.autoSkipIntro);
    setAutoNext(currentUser.autoNext);
  }, [
    item.id,
    currentUser.id,
    initialTimeSec,
    defaultSub,
    defaultAudio,
    currentUser.autoPlay,
    currentUser.autoSkipIntro,
    currentUser.autoNext,
  ]);

  // Fallback preview ticker only when no live <video> is attached
  useEffect(() => {
    if (isLiveVideo || !isPlaying) return;
    const speed = PLAYBACK_SPEEDS[speedIdx];
    const id = setInterval(() => {
      setCurrentTime((t) => {
        if (t + speed >= durationSec) {
          setIsPlaying(false);
          return durationSec;
        }
        return t + speed;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [isLiveVideo, isPlaying, speedIdx, durationSec]);

  const toggleFullscreen = useCallback(() => {
    if (isTauriRuntime()) {
      void toggleTauriFullscreen()
        .then((nextFs) => setIsFullscreen(nextFs))
        .catch(() => {});
      return;
    }
    if (!document.fullscreenElement) {
      playerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [playerRef]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Cinema keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 't') {
        setTheaterMode((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'Escape' && isFullscreen && isTauriRuntime()) {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        setCurrentTime((t) => {
          const next = Math.min(durationSec, t + 10);
          onKeyboardSeek?.(next);
          return next;
        });
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        setCurrentTime((t) => {
          const next = Math.max(0, t - 10);
          onKeyboardSeek?.(next);
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setVolume((v) => Math.min(100, v + 5));
        setMuted(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, v - 5);
          if (next === 0) setMuted(true);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [durationSec, isFullscreen, toggleFullscreen, onKeyboardSeek]);

  const setVolumeSafe = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setVolume(clamped);
    if (clamped > 0 && muted) setMuted(false);
    if (clamped === 0) setMuted(true);
  };

  return {
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    volume,
    setVolumeSafe,
    muted,
    setMuted,
    subTrack,
    setSubTrack,
    audioTrack,
    setAudioTrack,
    speedIdx,
    setSpeedIdx,
    theaterMode,
    setTheaterMode,
    lightsOff,
    setLightsOff,
    isFullscreen,
    toggleFullscreen,
    autoPlay,
    setAutoPlay,
    autoSkipIntro,
    setAutoSkipIntro,
    autoNext,
    setAutoNext,
  };
}
