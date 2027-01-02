import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getNativePlayer } from '../utils/nativePlayer';
import {
  isTauriFullscreen,
  isTauriRuntime,
  setTauriFullscreen,
  toggleTauriFullscreen,
} from '../utils/tauriDesktop';
import { useEscapeKey } from './useEscapeKey';
import { lockLandscape, onPhoneTurned } from './useFullscreenContainer';
import { isTouchDevice } from './useMediaQuery';

function useTauriFullscreenSync(
  isFullscreen: boolean,
  setIsFullscreen: Dispatch<SetStateAction<boolean>>
) {
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const syncFs = () => {
      void isTauriFullscreen()
        .then((actual) => {
          if (active) setIsFullscreen(actual);
        })
        .catch(() => {});
    };
    syncFs();
    window.addEventListener('resize', syncFs);
    window.addEventListener('focus', syncFs);
    return () => {
      active = false;
      window.removeEventListener('resize', syncFs);
      window.removeEventListener('focus', syncFs);
    };
  }, [setIsFullscreen]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    return () => {
      if (isFullscreenRef.current) void setTauriFullscreen(false).catch(() => {});
    };
  }, []);

  useEscapeKey(isFullscreen && isTauriRuntime(), () => {
    void setTauriFullscreen(false)
      .then(() => setIsFullscreen(false))
      .catch(() => {});
  });
}

function useNativeFullscreenSync(
  isFullscreen: boolean,
  setIsFullscreen: Dispatch<SetStateAction<boolean>>
) {
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  const bridge = getNativePlayer();
  const enabled = Boolean(bridge?.capabilities.fullscreen);

  useEffect(() => {
    if (!enabled || !bridge) return;
    return bridge.subscribe((event) => {
      if (event.type === 'fullscreen') setIsFullscreen(event.isFullscreen);
    });
  }, [enabled, bridge, setIsFullscreen]);

  useEffect(() => {
    if (!enabled || !bridge) return;
    return () => {
      if (isFullscreenRef.current) void Promise.resolve(bridge.setFullscreen?.(false)).catch(() => {});
    };
  }, [enabled, bridge]);

  useEscapeKey(isFullscreen && enabled, () => {
    void Promise.resolve(bridge?.setFullscreen?.(false))
      .then(() => setIsFullscreen(false))
      .catch(() => {});
  });
}

export function usePlayerFullscreen(
  playerRef: RefObject<HTMLDivElement | null>,
  isPlayingRef: RefObject<boolean>
) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    const bridge = getNativePlayer();
    if (bridge?.capabilities.fullscreen && bridge.setFullscreen) {
      setIsFullscreen((prev) => {
        const next = !prev;
        void Promise.resolve(bridge.setFullscreen?.(next)).catch(() => {});
        return next;
      });
      return;
    }
    if (isTauriRuntime()) {
      void toggleTauriFullscreen()
        .then((nextFs) => setIsFullscreen(nextFs))
        .catch(() => {});
      return;
    }
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    const player = playerRef.current;
    if (player?.requestFullscreen) {
      player
        .requestFullscreen()
        .then(() => (isTouchDevice() ? lockLandscape() : undefined))
        .catch(() => {});
    } else {
      // iPhones only show the video itself in fullscreen
      player
        ?.querySelector<HTMLVideoElement & { webkitEnterFullscreen?: () => void }>('video')
        ?.webkitEnterFullscreen?.();
    }
  }, [playerRef]);

  // Turning a phone on its side opens fullscreen, turning it back leaves
  useEffect(
    () =>
      onPhoneTurned((landscape) => {
        if (!landscape && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else if (landscape && !document.fullscreenElement && isPlayingRef.current) {
          playerRef.current?.requestFullscreen?.().catch(() => {});
        }
      }),
    [playerRef, isPlayingRef]
  );

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useTauriFullscreenSync(isFullscreen, setIsFullscreen);
  useNativeFullscreenSync(isFullscreen, setIsFullscreen);

  return { isFullscreen, toggleFullscreen };
}
