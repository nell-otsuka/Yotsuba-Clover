import { ComponentProps, ReactNode, RefObject, useEffect, useRef } from 'react';
import {
  Camera,
  Lock,
  Maximize,
  MessageSquare,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PlaybackQuality, PlaybackTrickplay } from '../../api/playbackApi';
import { MetaLine } from '../../components/ui/MetaLine';
import { SliderBar } from '../../components/ui/SliderBar';
import type { SubtitleSize } from '../../types';
import { formatTime } from '../../utils/format';
import { PlayerMenus, PlayerPopoverId, TrackOption } from './PlayerMenus';
import { PlayerSkipAction, SkipButton } from './SkipButton';
import { TouchPlayerLayout } from './TouchPlayerLayout';
import { TrickplayTooltip } from './TrickplayTooltip';

export type TouchControls = Pick<
  ComponentProps<typeof TouchPlayerLayout>,
  | 'title'
  | 'subtitle'
  | 'loading'
  | 'onBack'
  | 'failed'
  | 'scrubbing'
  | 'onPreviousEpisode'
  | 'onNextEpisode'
  | 'onToggleControls'
  | 'onActivity'
  | 'onHold'
>;

interface PlayerControlsProps {
  menusRef: RefObject<HTMLDivElement | null>;
  visible: boolean;
  isPlaying: boolean;
  currentTime: number;
  durationSec: number;
  bufferedPct?: number;
  recapStart?: number;
  recapEnd?: number;
  introStart?: number;
  introEnd?: number;
  outroStart?: number;
  outroEnd?: number;
  trickplay?: PlaybackTrickplay | null;
  showSeekThumbnails?: boolean;
  volume: number;
  muted: boolean;
  subOptions?: TrackOption[];
  audioOptions?: TrackOption[];
  areTracksLoading?: boolean;
  subTrack: string;
  audioTrack: string;
  qualities?: PlaybackQuality[];
  quality: string;
  onSelectQuality: (id: string) => void;
  speedIdx: number;
  speedLocked?: boolean;
  autoSkipSegments: boolean;
  skipRecaps: boolean;
  autoNext: boolean;
  theaterMode: boolean;
  canToggleTheater?: boolean;
  canPip?: boolean;
  inPip?: boolean;
  onTogglePip?: () => void;
  isFullscreen: boolean;
  showFullscreenChat?: boolean;
  fullscreenChatOpen?: boolean;
  hasUnreadChat?: boolean;
  onToggleFullscreenChat?: () => void;
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  onTogglePlay: () => void;
  /** Why Play is locked in a watch party, or null. */
  playLock: string | null;
  onSeekSec: (sec: number) => void;
  onScrubSec?: (sec: number) => void;
  onSkipDelta: (delta: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (vol: number) => void;
  onSelectSub: (t: string) => void;
  subtitleSize: SubtitleSize;
  onSelectSubtitleSize: (size: SubtitleSize) => void;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  onToggleHonorifics: (keep: boolean) => void;
  onToggleSoundDescriptions: (keep: boolean) => void;
  onSelectAudio: (t: string) => void;
  onSelectSpeedIdx: (idx: number) => void;
  onToggleAutoSkipSegments: () => void;
  onToggleSkipRecaps: () => void;
  onToggleAutoNext: () => void;
  onToggleTheater: () => void;
  onToggleFullscreen: () => void;
  onManageSubtitles?: () => void;
  onScreenshot: () => void;
  skipAction?: PlayerSkipAction | null;
  /** Set in fullscreen, where the bar above the player cannot be seen. */
  pager?: { onPrevious?: () => void; onNext?: () => void } | null;
  onControlsHoverChange?: (hovered: boolean) => void;
  /** The button of the AniList menu. */
  aniList?: ReactNode;
  /** Shown at the top in fullscreen, where the page around the player cannot be seen. */
  nowPlaying?: { title: string; details: ReactNode };
  inMpv?: boolean;
  /** Set on phones and tablets, which get their own layout. */
  touch?: TouchControls | null;
}

export function PlayerControls({
  menusRef,
  visible,
  isPlaying,
  currentTime,
  durationSec,
  bufferedPct,
  recapStart,
  recapEnd,
  introStart,
  introEnd,
  outroStart,
  outroEnd,
  trickplay,
  showSeekThumbnails = true,
  volume,
  muted,
  subOptions,
  audioOptions,
  areTracksLoading,
  subTrack,
  audioTrack,
  qualities,
  quality,
  onSelectQuality,
  speedIdx,
  speedLocked = false,
  autoSkipSegments,
  skipRecaps,
  autoNext,
  theaterMode,
  canToggleTheater = true,
  canPip = false,
  inPip = false,
  onTogglePip,
  isFullscreen,
  showFullscreenChat = false,
  fullscreenChatOpen = false,
  hasUnreadChat = false,
  onToggleFullscreenChat,
  openMenu,
  onToggleMenu,
  onTogglePlay,
  playLock,
  onSeekSec,
  onScrubSec,
  onSkipDelta,
  onToggleMute,
  onChangeVolume,
  onSelectSub,
  subtitleSize,
  onSelectSubtitleSize,
  keepHonorifics,
  keepSoundDescriptions,
  onToggleHonorifics,
  onToggleSoundDescriptions,
  onSelectAudio,
  onSelectSpeedIdx,
  onToggleAutoSkipSegments,
  onToggleSkipRecaps,
  onToggleAutoNext,
  onToggleTheater,
  onToggleFullscreen,
  onManageSubtitles,
  onScreenshot,
  skipAction = null,
  pager = null,
  onControlsHoverChange,
  aniList,
  nowPlaying,
  inMpv = false,
  touch = null,
}: PlayerControlsProps) {
  const safeDuration = Math.max(1, durationSec);
  const volumeWrapRef = useRef<HTMLDivElement>(null);
  const volumeStateRef = useRef({ volume, muted, onChangeVolume });
  volumeStateRef.current = { volume, muted, onChangeVolume };

  // React attaches synthetic onWheel passively, so preventDefault() is ignored;
  // bind a native non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = volumeWrapRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const { volume: vol, muted: isMuted, onChangeVolume: updateVol } = volumeStateRef.current;
      const delta = e.deltaY < 0 ? 5 : -5;
      updateVol((isMuted ? 0 : vol) + delta);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [inMpv]);
  const progressPct = Math.min(100, (currentTime / safeDuration) * 100);
  const resolvedBuffered = bufferedPct ?? 0;

  const highlightRanges: { startPct: number; widthPct: number }[] = [];
  if (recapStart !== undefined && recapEnd !== undefined && recapEnd > recapStart) {
    highlightRanges.push({
      startPct: (recapStart / safeDuration) * 100,
      widthPct: ((recapEnd - recapStart) / safeDuration) * 100,
    });
  }
  if (introStart !== undefined && introEnd !== undefined && introEnd > introStart) {
    highlightRanges.push({
      startPct: (introStart / safeDuration) * 100,
      widthPct: ((introEnd - introStart) / safeDuration) * 100,
    });
  }
  if (outroStart !== undefined && outroEnd !== undefined && outroEnd > outroStart) {
    highlightRanges.push({
      startPct: (outroStart / safeDuration) * 100,
      widthPct: ((outroEnd - outroStart) / safeDuration) * 100,
    });
  }

  const skipButton = <SkipButton action={skipAction} controlsVisible={visible} />;
  const seekBar = (
    <SliderBar
      ariaLabel="Seek playback"
      valuePct={progressPct}
      bufferedPct={resolvedBuffered}
      highlightRanges={highlightRanges}
      onChangePct={(pct) => (onScrubSec ?? onSeekSec)((pct / 100) * safeDuration)}
      onCommitPct={onScrubSec ? (pct) => onSeekSec((pct / 100) * safeDuration) : undefined}
      formatTooltip={(pct) => formatTime((pct / 100) * safeDuration)}
      renderTooltip={
        showSeekThumbnails && trickplay
          ? (pct) => {
              const sec = (pct / 100) * safeDuration;
              return (
                <TrickplayTooltip
                  trickplay={trickplay}
                  timeSec={sec}
                  formattedTime={formatTime(sec)}
                />
              );
            }
          : undefined
      }
      tooltipHalfWidthPx={showSeekThumbnails && trickplay ? 92 : 28}
    />
  );
  const menus = (
    <PlayerMenus
      openMenu={openMenu}
      onToggleMenu={onToggleMenu}
      subOptions={subOptions}
      audioOptions={audioOptions}
      isLoading={areTracksLoading}
      subTrack={subTrack}
      onSelectSub={onSelectSub}
      subtitleSize={subtitleSize}
      onSelectSubtitleSize={onSelectSubtitleSize}
      keepHonorifics={keepHonorifics}
      keepSoundDescriptions={keepSoundDescriptions}
      onToggleHonorifics={onToggleHonorifics}
      onToggleSoundDescriptions={onToggleSoundDescriptions}
      audioTrack={audioTrack}
      onSelectAudio={onSelectAudio}
      qualities={qualities}
      quality={quality}
      onSelectQuality={onSelectQuality}
      speedIdx={speedIdx}
      speedLocked={speedLocked}
      onSelectSpeedIdx={onSelectSpeedIdx}
      autoSkipSegments={autoSkipSegments}
      onToggleAutoSkipSegments={onToggleAutoSkipSegments}
      skipRecaps={skipRecaps}
      onToggleSkipRecaps={onToggleSkipRecaps}
      autoNext={autoNext}
      onToggleAutoNext={onToggleAutoNext}
      onManageSubtitles={onManageSubtitles}
      hideTrackMenus={inMpv}
    />
  );
  const chatButton = showFullscreenChat && onToggleFullscreenChat && (
    <button
      type="button"
      onClick={onToggleFullscreenChat}
      title={fullscreenChatOpen ? 'Hide Chat' : 'Show Chat'}
      aria-label={fullscreenChatOpen ? 'Hide Chat' : 'Show Chat'}
      className={`relative flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 transition-colors ${
        fullscreenChatOpen
          ? 'bg-white/20 text-white'
          : 'text-zinc-200 hover:bg-white/15 hover:text-white'
      }`}
    >
      <MessageSquare className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      {hasUnreadChat && !fullscreenChatOpen && (
        <span className="bg-accent absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-black/80" />
      )}
    </button>
  );
  const screenshotButton = !inMpv && (
    <button
      type="button"
      onClick={onScreenshot}
      title="Screenshot"
      aria-label="Screenshot"
      className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 sm:flex"
    >
      <Camera className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
    </button>
  );
  const pipButton = canPip && onTogglePip && (
    <button
      type="button"
      onClick={onTogglePip}
      title={inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
      aria-label={inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${
        touch ? 'max-sm:hidden' : ''
      } ${inPip ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'}`}
    >
      <PictureInPicture2 className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
    </button>
  );
  const time = (
    <span className="ml-0.5 shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-zinc-300 pointer-coarse:text-sm sm:ml-1 sm:text-xs">
      <span className="text-white">{formatTime(currentTime)}</span>
      <span className="mx-1 text-zinc-500">/</span>
      {formatTime(safeDuration)}
    </span>
  );

  if (touch) {
    return (
      <TouchPlayerLayout
        {...touch}
        visible={visible}
        isPlaying={isPlaying}
        playLock={playLock}
        isFullscreen={isFullscreen}
        onTogglePlay={onTogglePlay}
        onSkipDelta={onSkipDelta}
        onToggleFullscreen={onToggleFullscreen}
        actions={
          <>
            {aniList}
            {muted && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label="Unmute"
                className="flex h-11 w-11 items-center justify-center text-zinc-200"
              >
                <VolumeX className="h-6 w-6" />
              </button>
            )}
            {screenshotButton}
            {menus}
            {chatButton}
          </>
        }
        time={time}
        seekBar={seekBar}
        skipButton={skipButton}
      />
    );
  }

  return (
    <div
      className={`pointer-events-none absolute inset-0 flex flex-col justify-end ${
        openMenu ? 'z-40' : 'z-20'
      }`}
    >
      {isFullscreen && nowPlaying && (
        <div
          className={`absolute inset-x-0 top-0 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-6 pb-14 pt-5 transition-opacity duration-200 ${
            visible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <p className="truncate font-display text-lg font-bold text-white">{nowPlaying.title}</p>
          <MetaLine className="mt-0.5 text-sm text-zinc-300">{nowPlaying.details}</MetaLine>
        </div>
      )}
      <div className="absolute bottom-24 right-5 z-10">{skipButton}</div>
      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseEnter={() => onControlsHoverChange?.(true)}
        onMouseLeave={() => onControlsHoverChange?.(false)}
        className={`flex flex-col gap-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-2.5 pb-2.5 pt-8 transition-opacity duration-200 sm:gap-2 sm:px-4 sm:pb-3.5 sm:pt-10 ${
          visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="relative z-20">{seekBar}</div>

        <div className="z-30 flex items-center justify-between gap-1 sm:gap-2">
          <div className="flex min-w-0 items-center gap-0.5 sm:gap-2.5">
            <button
              type="button"
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause (Space)' : playLock || 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : playLock || 'Play'}
              aria-disabled={!isPlaying && Boolean(playLock)}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                !isPlaying && playLock
                  ? 'cursor-not-allowed text-zinc-400'
                  : 'text-white hover:bg-white/15'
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

            {pager && (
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
            )}

            <button
              type="button"
              onClick={() => onSkipDelta(-10)}
              title="Back 10s (←)"
              aria-label="Back 10 seconds"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onSkipDelta(10)}
              title="Forward 10s (→)"
              aria-label="Forward 10 seconds"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white sm:flex"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            {!inMpv && (
              <div
                ref={volumeWrapRef}
                className="flex shrink-0 items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-white/10 sm:px-1.5"
              >
                <button
                  type="button"
                  onClick={onToggleMute}
                  title={muted || volume === 0 ? 'Unmute (M)' : 'Mute (M)'}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                  className="text-zinc-200 transition-colors hover:text-white"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <SliderBar
                  ariaLabel="Volume"
                  size="sm"
                  className="w-22 max-sm:hidden"
                  valuePct={muted ? 0 : volume}
                  onChangePct={(pct) => onChangeVolume(pct)}
                />
              </div>
            )}

            {time}
          </div>

          <div ref={menusRef} className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {aniList}

            {screenshotButton}

            {menus}

            {chatButton}

            {pipButton}

            {canToggleTheater && !isFullscreen && (
              <button
                type="button"
                onClick={onToggleTheater}
                title={theaterMode ? 'Leave Theater Mode (T)' : 'Theater Mode (T)'}
                aria-label={theaterMode ? 'Leave Theater Mode' : 'Theater Mode'}
                className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white lg:flex"
              >
                {theaterMode ? (
                  <PanelRightOpen className="h-4 w-4" />
                ) : (
                  <PanelRightClose className="h-4 w-4" />
                )}
              </button>
            )}

            {!inMpv && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
