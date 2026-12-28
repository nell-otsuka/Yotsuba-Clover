import type { MouseEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronsLeft,
  ChevronsRight,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { TapState } from '../../utils/playerTaps';
import { DOUBLE_TAP_MS, readTap, SKIP_CHAIN_MS, tapZone } from '../../utils/playerTaps';

const SKIP_SEC = 10;
const HOLD_MS = 450;
const ROUND =
  'relative flex shrink-0 items-center justify-center rounded-full text-white transition-colors';

export interface TouchPlayerPlaybackState {
  isPlaying: boolean;
  /** The video is loading: its spinner takes the place of Play. */
  loading: boolean;
  /** The error card takes the place of the middle buttons. */
  failed: boolean;
  scrubbing: boolean;
  isFullscreen: boolean;
  playLock: string | null;
}

export interface TouchPlayerActions {
  /** Back to the title page. Fullscreen has its own way out. */
  onBack: () => void;
  onTogglePlay: () => void;
  onSkipDelta: (delta: number) => void;
  onPreviousEpisode?: () => void;
  onNextEpisode?: () => void;
  onToggleFullscreen: () => void;
  onToggleControls: () => void;
  /** Any touch on the controls keeps them on screen a little longer. */
  onActivity: () => void;
  /** Double speed while a finger rests on the video. */
  onHold: (held: boolean) => void;
}

export interface TouchPlayerSlots {
  /** Buttons at the top right. */
  actions: ReactNode;
  time: ReactNode;
  seekBar: ReactNode;
  /** Skip Opening and the like. It decides itself when it shows. */
  skipButton: ReactNode;
}

interface TouchPlayerLayoutProps {
  visible: boolean;
  /** Shown in fullscreen, where the page title is hidden. */
  title: string;
  subtitle?: string;
  playback: TouchPlayerPlaybackState;
  actions: TouchPlayerActions;
  slots: TouchPlayerSlots;
}

/** Player controls for fingers: tapping the picture never pauses it. */
export function TouchPlayerLayout({
  visible,
  title,
  subtitle,
  playback,
  actions,
  slots,
}: TouchPlayerLayoutProps) {
  const tapRef = useRef<TapState | null>(null);
  const toggleTimer = useRef<number | undefined>(undefined);
  const holdTimer = useRef<number | undefined>(undefined);
  const heldRef = useRef(false);
  const [skipped, setSkipped] = useState<{ side: 'left' | 'right'; sec: number } | null>(null);

  useEffect(() => {
    if (!skipped) return;
    const id = window.setTimeout(() => setSkipped(null), SKIP_CHAIN_MS);
    return () => window.clearTimeout(id);
  }, [skipped]);

  useEffect(
    () => () => {
      window.clearTimeout(toggleTimer.current);
      window.clearTimeout(holdTimer.current);
    },
    []
  );

  const handleTap = (e: MouseEvent<HTMLDivElement>) => {
    if (heldRef.current) {
      heldRef.current = false;
      return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    const zone = tapZone(e.clientX - box.left, box.width);
    const { action, state } = readTap(tapRef.current, zone, Date.now());
    tapRef.current = state;
    window.clearTimeout(toggleTimer.current);
    if (action === 'toggle') {
      actions.onToggleControls();
    } else if (action === 'wait') {
      toggleTimer.current = window.setTimeout(actions.onToggleControls, DOUBLE_TAP_MS);
    } else if (zone !== 'middle') {
      actions.onSkipDelta(zone === 'left' ? -SKIP_SEC : SKIP_SEC);
      setSkipped((s) => ({ side: zone, sec: (s?.side === zone ? s.sec : 0) + SKIP_SEC }));
    }
  };

  const startHold = () => {
    heldRef.current = false;
    window.clearTimeout(holdTimer.current);
    if (!playback.isPlaying) return;
    holdTimer.current = window.setTimeout(() => {
      heldRef.current = true;
      actions.onHold(true);
    }, HOLD_MS);
  };
  const endHold = () => {
    window.clearTimeout(holdTimer.current);
    if (heldRef.current) actions.onHold(false);
  };

  const shown = visible
    ? 'pointer-events-auto opacity-100'
    : 'pointer-events-none opacity-0 [&_*]:pointer-events-none';

  return (
    <div
      data-own-swipes="all"
      className="absolute inset-0 z-20"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        data-testid="player-touch-surface"
        className={`absolute inset-0 touch-manipulation transition-colors duration-200 [-webkit-touch-callout:none] ${
          visible ? 'bg-black/45' : ''
        }`}
        onClick={handleTap}
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerCancel={endHold}
        onContextMenu={(e) => e.preventDefault()}
      />

      {skipped && <TouchSkipIndicator side={skipped.side} sec={skipped.sec} />}

      <TouchTopBar
        visible={visible}
        shown={shown}
        isFullscreen={playback.isFullscreen}
        title={title}
        subtitle={subtitle}
        onBack={actions.onBack}
        onActivity={actions.onActivity}
        trailing={slots.actions}
      />

      {!playback.scrubbing && !skipped && !playback.failed && (
        <TouchCenterControls shown={shown} playback={playback} actions={actions} />
      )}

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 px-3 landscape:px-6 landscape:pb-2"
        // The seek bar keeps its touches to itself
        onPointerDownCapture={actions.onActivity}
        // After a long drag they stay for a moment
        onPointerUpCapture={actions.onActivity}
        onPointerCancelCapture={actions.onActivity}
      >
        <div className="flex items-center gap-1">
          <div className={`mr-auto transition-opacity duration-200 ${shown}`}>{slots.time}</div>
          {!playback.scrubbing && slots.skipButton}
          <button
            type="button"
            aria-label={playback.isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            onClick={actions.onToggleFullscreen}
            className={`-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-white transition-opacity duration-200 ${shown}`}
          >
            {playback.isFullscreen ? (
              <Minimize className="h-6 w-6" />
            ) : (
              <Maximize className="h-6 w-6" />
            )}
          </button>
        </div>
        <div className={`transition-opacity duration-200 ${shown}`}>{slots.seekBar}</div>
      </div>
    </div>
  );
}

function TouchSkipIndicator({ side, sec }: { side: 'left' | 'right'; sec: number }) {
  return (
    <div
      className={`pointer-events-none absolute inset-y-0 flex w-[35%] flex-col items-center justify-center gap-1 bg-white/10 text-white ${
        side === 'left' ? 'left-0 rounded-r-[50%]' : 'right-0 rounded-l-[50%]'
      }`}
    >
      {side === 'left' ? (
        <ChevronsLeft className="h-7 w-7" />
      ) : (
        <ChevronsRight className="h-7 w-7" />
      )}
      <span className="text-sm font-semibold tabular-nums">{sec}s</span>
    </div>
  );
}

function TouchTopBar({
  visible,
  shown,
  isFullscreen,
  title,
  subtitle,
  onBack,
  onActivity,
  trailing,
}: {
  visible: boolean;
  shown: string;
  isFullscreen: boolean;
  title: string;
  subtitle?: string;
  onBack: () => void;
  onActivity: () => void;
  trailing: ReactNode;
}) {
  return (
    <div
      className={`absolute inset-x-0 top-0 flex items-start justify-between gap-1 px-1.5 pt-1 transition-opacity duration-200 sm:gap-3 landscape:px-4 landscape:pt-2 ${shown} !pointer-events-none`}
      onPointerDown={onActivity}
    >
      {isFullscreen ? (
        <div className="min-w-0 flex-1 pl-2 pt-2">
          <p className="truncate font-display text-base font-semibold text-white">{title}</p>
          {subtitle && <p className="truncate text-xs text-zinc-300">{subtitle}</p>}
        </div>
      ) : (
        <button
          type="button"
          aria-label="Back to Details"
          onClick={onBack}
          className={`flex h-11 w-11 shrink-0 items-center justify-center text-white ${
            visible ? 'pointer-events-auto' : ''
          }`}
        >
          <ArrowLeft className="h-6 w-6" />
        </button>
      )}
      <div
        className={`flex min-w-0 flex-wrap items-center justify-end ${visible ? 'pointer-events-auto' : ''}`}
      >
        {trailing}
      </div>
    </div>
  );
}

function TouchCenterControls({
  shown,
  playback,
  actions,
}: {
  shown: string;
  playback: TouchPlayerPlaybackState;
  actions: TouchPlayerActions;
}) {
  const hasEpisodes = Boolean(actions.onPreviousEpisode || actions.onNextEpisode);
  const { isPlaying, playLock, loading } = playback;
  return (
    <div
      className={`absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-3 transition-opacity duration-200 landscape:gap-8 ${shown}`}
      onPointerDown={actions.onActivity}
    >
      {hasEpisodes && (
        <button
          type="button"
          aria-label="Previous Episode"
          disabled={!actions.onPreviousEpisode}
          onClick={actions.onPreviousEpisode}
          className={`${ROUND} h-12 w-12 disabled:opacity-30`}
        >
          <SkipBack className="h-6 w-6 fill-current" />
        </button>
      )}
      <button
        type="button"
        aria-label="Back 10 seconds"
        onClick={() => actions.onSkipDelta(-SKIP_SEC)}
        className={`${ROUND} h-12 w-12`}
      >
        <RotateCcw className="h-9 w-9" strokeWidth={1.5} />
        <span className="absolute text-[10px] font-bold">{SKIP_SEC}</span>
      </button>
      <button
        type="button"
        aria-label={isPlaying ? 'Pause' : playLock || 'Play'}
        aria-disabled={!isPlaying && Boolean(playLock)}
        onClick={actions.onTogglePlay}
        className={`${ROUND} h-16 w-16 ${loading ? 'invisible' : ''}`}
      >
        {isPlaying ? (
          <Pause className="h-11 w-11 fill-current" />
        ) : playLock ? (
          <Lock className="h-9 w-9 text-zinc-300" />
        ) : (
          <Play className="ml-1 h-11 w-11 fill-current" />
        )}
      </button>
      <button
        type="button"
        aria-label="Forward 10 seconds"
        onClick={() => actions.onSkipDelta(SKIP_SEC)}
        className={`${ROUND} h-12 w-12`}
      >
        <RotateCw className="h-9 w-9" strokeWidth={1.5} />
        <span className="absolute text-[10px] font-bold">{SKIP_SEC}</span>
      </button>
      {hasEpisodes && (
        <button
          type="button"
          aria-label="Next Episode"
          disabled={!actions.onNextEpisode}
          onClick={actions.onNextEpisode}
          className={`${ROUND} h-12 w-12 disabled:opacity-30`}
        >
          <SkipForward className="h-6 w-6 fill-current" />
        </button>
      )}
    </div>
  );
}
