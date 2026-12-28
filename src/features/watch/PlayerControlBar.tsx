import type { ReactNode } from 'react';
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
import { episodeTitle, formatEpisodeLabel } from '../../utils/format';
import { getEpisodePager, useWatchPlayer } from './WatchPlayerContext';

/** What is playing, for fullscreen, where the page around the player cannot be seen. */
export function DesktopFullscreenHeader() {
  const { item, epState, controlsVisible } = useWatchPlayer();
  const { currentEpisode } = epState;
  return (
    <div
      className={`absolute inset-x-0 top-0 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-6 pb-14 pt-5 transition-opacity duration-200 ${
        controlsVisible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <p className="truncate font-display text-lg font-bold text-white">{item.title}</p>
      <MetaLine className="mt-0.5 text-sm text-zinc-300">
        {currentEpisode && [formatEpisodeLabel(item, currentEpisode), episodeTitle(item, currentEpisode)]}
      </MetaLine>
    </div>
  );
}

interface PlayerControlBarProps {
  /** Next to the buttons that move the video. */
  time: ReactNode;
  /** The buttons on the right, before theater mode and fullscreen. */
  children: ReactNode;
}

export function PlayerControlBar({ time, children }: PlayerControlBarProps) {
  const watch = useWatchPlayer();
  const { controls, player, skipProgress, effectiveTheaterMode: inTheater } = watch;
  const { isFullscreen } = player;
  // Out of fullscreen, the bar above the player has them
  const pager = isFullscreen ? getEpisodePager(watch) : null;

  return (
    <div className="z-30 flex items-center justify-between gap-1 sm:gap-2">
      <div className="flex min-w-0 items-center gap-0.5 sm:gap-2.5">
        <PlayToggleButton
          isPlaying={player.isPlaying}
          playLock={watch.party.playLock}
          onTogglePlay={watch.handleTogglePlay}
        />
        {pager && <DesktopPagerButtons pager={pager} />}
        <button
          type="button"
          onClick={() => skipProgress.seekBy(-10)}
          title="Back 10s (←)"
          aria-label="Back 10 seconds"
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => skipProgress.seekBy(10)}
          title="Forward 10s (→)"
          aria-label="Forward 10 seconds"
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        {!controls.inMpv && <VolumeControl />}
        {time}
      </div>

      <div ref={controls.playerMenusRef} className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {children}
        {watch.hasRightRail && !isFullscreen && (
          <button
            type="button"
            onClick={() => player.setTheaterMode((v) => !v)}
            title={inTheater ? 'Leave Theater Mode (T)' : 'Theater Mode (T)'}
            aria-label={inTheater ? 'Leave Theater Mode' : 'Theater Mode'}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white lg:flex"
          >
            {inTheater ? (
              <PanelRightOpen className="h-4 w-4" />
            ) : (
              <PanelRightClose className="h-4 w-4" />
            )}
          </button>
        )}
        {!controls.inMpv && (
          <button
            type="button"
            onClick={player.toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
          >
            {isFullscreen ? (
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

function VolumeControl() {
  const { volume, muted, setMuted, setVolumeSafe } = useWatchPlayer().player;
  const volumeWrapRef = useRef<HTMLDivElement>(null);
  const shownVolume = muted ? 0 : volume;
  const shownVolumeRef = useRef(shownVolume);
  shownVolumeRef.current = shownVolume;

  // React attaches synthetic onWheel passively, so preventDefault() is ignored;
  // bind a native non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = volumeWrapRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setVolumeSafe(shownVolumeRef.current + (e.deltaY < 0 ? 5 : -5));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [setVolumeSafe]);

  const silent = shownVolume === 0;
  return (
    <div
      ref={volumeWrapRef}
      className="flex shrink-0 items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-white/10 sm:px-1.5"
    >
      <button
        type="button"
        onClick={() => setMuted((m) => !m)}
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
        valuePct={shownVolume}
        onChangePct={setVolumeSafe}
      />
    </div>
  );
}
