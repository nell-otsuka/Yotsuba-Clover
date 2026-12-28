import type { ReactNode, RefObject } from 'react';
import { useEffect, useRef } from 'react';
import {
  Lock,
  Maximize,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MetaLine } from '../../components/ui/MetaLine';
import { SliderBar } from '../../components/ui/SliderBar';

export interface PlayerPlaybackControlsState {
  isPlaying: boolean;
  /** Why Play is locked in a watch party, or null. */
  playLock: string | null;
  volume: number;
  muted: boolean;
  onTogglePlay: () => void;
  onSkipDelta: (delta: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (vol: number) => void;
}

export interface PlayerChromeState {
  visible: boolean;
  inMpv?: boolean;
  theaterMode: boolean;
  canToggleTheater?: boolean;
  canPip?: boolean;
  inPip?: boolean;
  isFullscreen: boolean;
  showFullscreenChat?: boolean;
  fullscreenChatOpen?: boolean;
  hasUnreadChat?: boolean;
  onTogglePip?: () => void;
  onToggleFullscreenChat?: () => void;
  onToggleTheater: () => void;
  onToggleFullscreen: () => void;
  onScreenshot: () => void;
  onControlsHoverChange?: (hovered: boolean) => void;
}

export function DesktopFullscreenHeader({
  visible,
  nowPlaying,
}: {
  visible: boolean;
  nowPlaying: { title: string; details: ReactNode };
}) {
  return (
    <div
      className={`absolute inset-x-0 top-0 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-6 pb-14 pt-5 transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <p className="truncate font-display text-lg font-bold text-white">{nowPlaying.title}</p>
      <MetaLine className="mt-0.5 text-sm text-zinc-300">{nowPlaying.details}</MetaLine>
    </div>
  );
}

interface PlayerControlBarProps {
  menusRef: RefObject<HTMLDivElement | null>;
  playback: PlayerPlaybackControlsState;
  chrome: PlayerChromeState;
  pager?: { onPrevious?: () => void; onNext?: () => void } | null;
  slots: {
    time: ReactNode;
    aniList?: ReactNode;
    screenshotButton: ReactNode;
    menus: ReactNode;
    chatButton: ReactNode;
    pipButton: ReactNode;
  };
}

export function PlayerControlBar({ menusRef, playback, chrome, pager, slots }: PlayerControlBarProps) {
  const inMpv = chrome.inMpv ?? false;
  const canToggleTheater = chrome.canToggleTheater ?? true;

  return (
    <div className="z-30 flex items-center justify-between gap-1 sm:gap-2">
      <div className="flex min-w-0 items-center gap-0.5 sm:gap-2.5">
        <PlayToggleButton
          isPlaying={playback.isPlaying}
          playLock={playback.playLock}
          onTogglePlay={playback.onTogglePlay}
        />
        {pager && <DesktopPagerButtons pager={pager} />}
        <button
          type="button"
          onClick={() => playback.onSkipDelta(-10)}
          title="Back 10s (←)"
          aria-label="Back 10 seconds"
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => playback.onSkipDelta(10)}
          title="Forward 10s (→)"
          aria-label="Forward 10 seconds"
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        {!inMpv && <VolumeControl playback={playback} />}
        {slots.time}
      </div>

      <div ref={menusRef} className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {slots.aniList}
        {slots.screenshotButton}
        {slots.menus}
        {slots.chatButton}
        {slots.pipButton}
        {canToggleTheater && !chrome.isFullscreen && (
          <button
            type="button"
            onClick={chrome.onToggleTheater}
            title={chrome.theaterMode ? 'Leave Theater Mode (T)' : 'Theater Mode (T)'}
            aria-label={chrome.theaterMode ? 'Leave Theater Mode' : 'Theater Mode'}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white lg:flex"
          >
            {chrome.theaterMode ? (
              <PanelRightOpen className="h-4 w-4" />
            ) : (
              <PanelRightClose className="h-4 w-4" />
            )}
          </button>
        )}
        {!inMpv && (
          <button
            type="button"
            onClick={chrome.onToggleFullscreen}
            title={chrome.isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={chrome.isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
          >
            {chrome.isFullscreen ? (
              <Minimize className="h-4 w-4" />
            ) : (
              <Maximize className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function PlayToggleButton({
  isPlaying,
  playLock,
  onTogglePlay,
}: {
  isPlaying: boolean;
  playLock: string | null;
  onTogglePlay: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onTogglePlay}
      title={isPlaying ? 'Pause (Space)' : playLock || 'Play (Space)'}
      aria-label={isPlaying ? 'Pause' : playLock || 'Play'}
      aria-disabled={!isPlaying && Boolean(playLock)}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
        !isPlaying && playLock ? 'cursor-not-allowed text-zinc-400' : 'text-white hover:bg-white/15'
      }`}
    >
      {isPlaying ? (
        <Pause className="h-4 w-4 fill-current" />
      ) : playLock ? (
        <Lock className="h-4 w-4" />
      ) : (
        <Play className="ml-0.5 h-4 w-4 fill-current" />
      )}
    </button>
  );
}

function DesktopPagerButtons({
  pager,
}: {
  pager: { onPrevious?: () => void; onNext?: () => void };
}) {
  return (
    <>
      <button
        type="button"
        disabled={!pager.onPrevious}
        onClick={pager.onPrevious}
        title="Previous Episode"
        aria-label="Previous Episode"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-35"
      >
        <SkipBack className="h-4 w-4 fill-current" />
      </button>
      <button
        type="button"
        disabled={!pager.onNext}
        onClick={pager.onNext}
        title="Next Episode"
        aria-label="Next Episode"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-35"
      >
        <SkipForward className="h-4 w-4 fill-current" />
      </button>
    </>
  );
}

function VolumeControl({ playback }: { playback: PlayerPlaybackControlsState }) {
  const volumeWrapRef = useRef<HTMLDivElement>(null);
  const volumeStateRef = useRef(playback);
  volumeStateRef.current = playback;

  // React attaches synthetic onWheel passively, so preventDefault() is ignored;
  // bind a native non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = volumeWrapRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const { volume, muted, onChangeVolume } = volumeStateRef.current;
      onChangeVolume((muted ? 0 : volume) + (e.deltaY < 0 ? 5 : -5));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const silent = playback.muted || playback.volume === 0;
  return (
    <div
      ref={volumeWrapRef}
      className="flex shrink-0 items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-white/10 sm:px-1.5"
    >
      <button
        type="button"
        onClick={playback.onToggleMute}
        title={silent ? 'Unmute (M)' : 'Mute (M)'}
        aria-label={silent ? 'Unmute' : 'Mute'}
        className="text-zinc-200 transition-colors hover:text-white"
      >
        {silent ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
      <SliderBar
        ariaLabel="Volume"
        size="sm"
        className="w-22 max-sm:hidden"
        valuePct={playback.muted ? 0 : playback.volume}
        onChangePct={(pct) => playback.onChangeVolume(pct)}
      />
    </div>
  );
}
