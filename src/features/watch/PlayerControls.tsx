import type { ReactNode } from 'react';
import { Camera, MessageSquare, PictureInPicture2, VolumeX } from 'lucide-react';
import { supportsPipToggle } from '../../hooks/useFullscreenContainer';
import { getNativePlayer, hasNativePlayer } from '../../utils/nativePlayer';
import { episodeTitle, formatTime, hasSeveralSeasons, shownNumber } from '../../utils/format';
import { screenshotFileName } from '../../utils/screenshot';
import { AniListPanel } from './AniListPanel';
import { DesktopFullscreenHeader, PlayerControlBar } from './PlayerControlBar';
import { PlayerMenus } from './PlayerMenus';
import { PlayerTimeline } from './PlayerTimeline';
import { SkipButton } from './SkipButton';
import { TouchPlayerLayout } from './TouchPlayerLayout';
import type { WatchPlayer } from './WatchPlayerContext';
import { getEpisodePager, useWatchLive, useWatchPlayer } from './WatchPlayerContext';

/** A button that stays lit while what it opened is on. */
function PlayerToggleButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${
        active ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

function ChatToggleButton() {
  const { showsFullscreenChat, syncState } = useWatchPlayer();
  const { fsChatOpen, setFsChatOpen, hasUnreadChat } = syncState;
  if (!showsFullscreenChat) return null;
  return (
    <PlayerToggleButton
      label={fsChatOpen ? 'Hide Chat' : 'Show Chat'}
      active={fsChatOpen}
      onClick={() => setFsChatOpen((v) => !v)}
    >
      <MessageSquare className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      {hasUnreadChat && !fsChatOpen && (
        <span className="bg-accent absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-black/80" />
      )}
    </PlayerToggleButton>
  );
}

function PipToggleButton() {
  const { controls, stream } = useWatchPlayer();
  if (controls.inMpv || !stream.playbackInfo || !supportsPipToggle()) return null;
  return (
    <PlayerToggleButton
      label={controls.inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
      active={controls.inPip}
      onClick={() => controls.pipToggleRef.current?.()}
    >
      <PictureInPicture2 className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
    </PlayerToggleButton>
  );
}

function takeScreenshot({ item, player, epState, screenshot }: WatchPlayer) {
  const { currentEpisode, playingSeason } = epState;
  const episode = currentEpisode && {
    season: playingSeason,
    number:
      currentEpisode.place !== undefined && currentEpisode.displaySeason === undefined
        ? currentEpisode.place
        : shownNumber(item, currentEpisode.number, playingSeason),
    multiSeason: hasSeveralSeasons(item, playingSeason, currentEpisode.number),
  };
  void screenshot.takeScreenshot(screenshotFileName(item.title, player.currentTimeRef.current, episode));
}

function ScreenshotButton() {
  const watch = useWatchPlayer();
  const native = getNativePlayer();
  if (watch.controls.inMpv || (hasNativePlayer() && !native?.capabilities.screenshot)) return null;
  return (
    <button
      type="button"
      onClick={() => takeScreenshot(watch)}
      title="Screenshot"
      aria-label="Screenshot"
      className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 sm:flex"
    >
      <Camera className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
    </button>
  );
}

function AniListButton() {
  const { item, currentUser, controls, isAnimeMovie, anilistThresholdPct } = useWatchPlayer();
  const { anilist } = useWatchLive();
  if (item.category !== 'anime' || !currentUser.anilistConnected) return null;
  return (
    <AniListPanel
      sync={anilist}
      title={item.title}
      isMovie={isAnimeMovie}
      autoSync={currentUser.anilistAutoSync}
      thresholdPct={anilistThresholdPct}
      open={controls.openMenu === 'anilist'}
      onToggle={(open) => controls.setOpenMenu(open ? 'anilist' : null)}
    />
  );
}

function PlayerTime() {
  const { currentTime } = useWatchLive();
  const { durationSec } = useWatchPlayer().stream;
  return (
    <span className="ml-0.5 shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-zinc-300 pointer-coarse:text-sm sm:ml-1 sm:text-xs">
      <span className="text-white">{formatTime(currentTime)}</span>
      <span className="mx-1 text-zinc-500">/</span>
      {formatTime(Math.max(1, durationSec))}
    </span>
  );
}

function TouchControls() {
  const watch = useWatchPlayer();
  const { item, controls, player, epState, stream, skipProgress, controlsVisible } = watch;
  const { currentEpisode } = epState;
  const pager = getEpisodePager(watch);
  return (
    <TouchPlayerLayout
      visible={controlsVisible}
      title={item.title}
      subtitle={currentEpisode && episodeTitle(item, currentEpisode)}
      playback={{
        isPlaying: player.isPlaying,
        loading: controls.spinnerShown,
        failed: (Boolean(stream.streamError) || controls.videoFailed) && !stream.loadingStream,
        scrubbing: skipProgress.isScrubbing,
        isFullscreen: player.isFullscreen,
        playLock: watch.party.playLock,
      }}
      actions={{
        onBack: watch.actions.onBackToDetail,
        onTogglePlay: watch.handleTogglePlay,
        onSkipDelta: skipProgress.seekBy,
        onPreviousEpisode: pager?.onPrevious,
        onNextEpisode: pager?.onNext,
        onToggleFullscreen: player.toggleFullscreen,
        onToggleControls: () =>
          controlsVisible ? controls.setMouseActive(false) : controls.bumpControlsVisibility(),
        onActivity: controls.bumpControlsVisibility,
        onHold: player.setBoosted,
      }}
      slots={{
        actions: (
          <>
            <AniListButton />
            {player.muted && (
              <button
                type="button"
                onClick={() => player.setMuted((m) => !m)}
                aria-label="Unmute"
                className="flex h-11 w-11 items-center justify-center text-zinc-200"
              >
                <VolumeX className="h-6 w-6" />
              </button>
            )}
            <ScreenshotButton />
            {Boolean(getNativePlayer()?.capabilities.pip) && <PipToggleButton />}
            <PlayerMenus />
            <ChatToggleButton />
          </>
        ),
        time: <PlayerTime />,
        seekBar: <PlayerTimeline />,
        skipButton: <SkipButton action={skipProgress.skipAction} controlsVisible={controlsVisible} />,
      }}
    />
  );
}

function DesktopControls() {
  const { controls, player, skipProgress, controlsVisible } = useWatchPlayer();
  return (
    <div className={`pointer-events-none absolute inset-0 flex flex-col justify-end ${controls.openMenu ? 'z-40' : 'z-20'}`}>
      {player.isFullscreen && <DesktopFullscreenHeader />}
      <div className="absolute bottom-24 right-5 z-10">
        <SkipButton action={skipProgress.skipAction} controlsVisible={controlsVisible} />
      </div>
      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseEnter={() => controls.setControlsHovered(true)}
        onMouseLeave={() => controls.setControlsHovered(false)}
        className={`flex flex-col gap-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-2.5 pb-2.5 pt-8 transition-opacity duration-200 sm:gap-2 sm:px-4 sm:pb-3.5 sm:pt-10 ${
          controlsVisible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="relative z-20">
          <PlayerTimeline />
        </div>
        <PlayerControlBar time={<PlayerTime />}>
          <AniListButton />
          <ScreenshotButton />
          <PlayerMenus />
          <ChatToggleButton />
          <PipToggleButton />
        </PlayerControlBar>
      </div>
    </div>
  );
}

/** Fingers and the mouse each get their own controls. MPV on a touch screen keeps the plain ones. */
export function PlayerControls() {
  const { controls } = useWatchPlayer();
  return controls.touch && !controls.inMpv ? <TouchControls /> : <DesktopControls />;
}
