import type { ReactNode, RefObject } from 'react';
import { Camera, MessageSquare, PictureInPicture2, VolumeX } from 'lucide-react';
import { formatTime } from '../../utils/format';
import type { PlayerChromeState, PlayerPlaybackControlsState } from './PlayerControlBar';
import { DesktopFullscreenHeader, PlayerControlBar } from './PlayerControlBar';
import type {
  PlayerAudioMenuState,
  PlayerPopoverId,
  PlayerSettingsMenuState,
  PlayerSubtitleMenuState,
} from './PlayerMenus';
import { PlayerMenus } from './PlayerMenus';
import type { PlayerTimelineState } from './PlayerTimeline';
import { PlayerTimeline } from './PlayerTimeline';
import type { PlayerSkipAction } from './SkipButton';
import { SkipButton } from './SkipButton';
import { TouchPlayerLayout } from './TouchPlayerLayout';

export type { PlayerChromeState, PlayerPlaybackControlsState, PlayerTimelineState };

export interface TouchControls {
  title: string;
  subtitle?: string;
  loading: boolean;
  failed: boolean;
  scrubbing: boolean;
  onBack: () => void;
  onPreviousEpisode?: () => void;
  onNextEpisode?: () => void;
  onToggleControls: () => void;
  onActivity: () => void;
  onHold: (held: boolean) => void;
}

export interface PlayerMenusConfig {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  areTracksLoading?: boolean;
  subtitles: PlayerSubtitleMenuState;
  audio: PlayerAudioMenuState;
  settings: PlayerSettingsMenuState;
}

export interface PlayerControlsExtras {
  skipAction?: PlayerSkipAction | null;
  /** Set in fullscreen, where the bar above the player cannot be seen. */
  pager?: { onPrevious?: () => void; onNext?: () => void } | null;
  /** The button of the AniList menu. */
  aniList?: ReactNode;
  /** Shown at the top in fullscreen, where the page around the player cannot be seen. */
  nowPlaying?: { title: string; details: ReactNode };
  /** Set on phones and tablets, which get their own layout. */
  touch?: TouchControls | null;
}

interface PlayerControlsProps {
  menusRef: RefObject<HTMLDivElement | null>;
  timeline: PlayerTimelineState;
  playback: PlayerPlaybackControlsState;
  menus: PlayerMenusConfig;
  chrome: PlayerChromeState;
  extras?: PlayerControlsExtras;
}

function ChatToggleButton({ chrome }: { chrome: PlayerChromeState }) {
  if (!chrome.showFullscreenChat || !chrome.onToggleFullscreenChat) return null;
  const label = chrome.fullscreenChatOpen ? 'Hide Chat' : 'Show Chat';
  return (
    <button
      type="button"
      onClick={chrome.onToggleFullscreenChat}
      title={label}
      aria-label={label}
      className={`relative flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 transition-colors ${
        chrome.fullscreenChatOpen ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'
      }`}
    >
      <MessageSquare className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      {chrome.hasUnreadChat && !chrome.fullscreenChatOpen && (
        <span className="bg-accent absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-black/80" />
      )}
    </button>
  );
}

function PipToggleButton({ chrome, isTouch }: { chrome: PlayerChromeState; isTouch: boolean }) {
  if (!chrome.canPip || !chrome.onTogglePip) return null;
  const label = chrome.inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture';
  return (
    <button
      type="button"
      onClick={chrome.onTogglePip}
      title={label}
      aria-label={label}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${
        isTouch ? 'max-sm:hidden' : ''
      } ${chrome.inPip ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'}`}
    >
      <PictureInPicture2 className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
    </button>
  );
}

function buildSharedSlots(
  timeline: PlayerTimelineState,
  menus: PlayerMenusConfig,
  chrome: PlayerChromeState,
  skipAction: PlayerSkipAction | null | undefined,
  isTouch: boolean
) {
  const safeDuration = Math.max(1, timeline.durationSec);
  const inMpv = Boolean(chrome.inMpv);
  return {
    skipButton: <SkipButton action={skipAction ?? null} controlsVisible={chrome.visible} />,
    seekBar: <PlayerTimeline timeline={timeline} />,
    menus: (
      <PlayerMenus
        openMenu={menus.openMenu}
        onToggleMenu={menus.onToggleMenu}
        isLoading={menus.areTracksLoading}
        subtitles={menus.subtitles}
        audio={menus.audio}
        settings={menus.settings}
        hideTrackMenus={inMpv}
      />
    ),
    chatButton: <ChatToggleButton chrome={chrome} />,
    pipButton: <PipToggleButton chrome={chrome} isTouch={isTouch} />,
    screenshotButton: inMpv ? null : (
      <button
        type="button"
        onClick={chrome.onScreenshot}
        title="Screenshot"
        aria-label="Screenshot"
        className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/15 hover:text-white pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 sm:flex"
      >
        <Camera className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      </button>
    ),
    time: (
      <span className="ml-0.5 shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-zinc-300 pointer-coarse:text-sm sm:ml-1 sm:text-xs">
        <span className="text-white">{formatTime(timeline.currentTime)}</span>
        <span className="mx-1 text-zinc-500">/</span>
        {formatTime(safeDuration)}
      </span>
    ),
  };
}

export function PlayerControls({ menusRef, timeline, playback, menus, chrome, extras = {} }: PlayerControlsProps) {
  const touch = extras.touch ?? null;
  const slots = buildSharedSlots(timeline, menus, chrome, extras.skipAction, Boolean(touch));

  if (touch) {
    return (
      <TouchPlayerLayout
        visible={chrome.visible}
        title={touch.title}
        subtitle={touch.subtitle}
        playback={{
          isPlaying: playback.isPlaying, loading: touch.loading, failed: touch.failed,
          scrubbing: touch.scrubbing, isFullscreen: chrome.isFullscreen, playLock: playback.playLock,
        }}
        actions={{
          onBack: touch.onBack, onTogglePlay: playback.onTogglePlay, onSkipDelta: playback.onSkipDelta,
          onPreviousEpisode: touch.onPreviousEpisode, onNextEpisode: touch.onNextEpisode,
          onToggleFullscreen: chrome.onToggleFullscreen, onToggleControls: touch.onToggleControls,
          onActivity: touch.onActivity, onHold: touch.onHold,
        }}
        slots={{
          actions: (
            <>
              {extras.aniList}
              {playback.muted && (
                <button type="button" onClick={playback.onToggleMute} aria-label="Unmute" className="flex h-11 w-11 items-center justify-center text-zinc-200">
                  <VolumeX className="h-6 w-6" />
                </button>
              )}
              {slots.screenshotButton}
              {slots.menus}
              {slots.chatButton}
            </>
          ),
          time: slots.time,
          seekBar: slots.seekBar,
          skipButton: slots.skipButton,
        }}
      />
    );
  }

  return (
    <div className={`pointer-events-none absolute inset-0 flex flex-col justify-end ${menus.openMenu ? 'z-40' : 'z-20'}`}>
      {chrome.isFullscreen && extras.nowPlaying && (
        <DesktopFullscreenHeader visible={chrome.visible} nowPlaying={extras.nowPlaying} />
      )}
      <div className="absolute bottom-24 right-5 z-10">{slots.skipButton}</div>
      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseEnter={() => chrome.onControlsHoverChange?.(true)}
        onMouseLeave={() => chrome.onControlsHoverChange?.(false)}
        className={`flex flex-col gap-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-2.5 pb-2.5 pt-8 transition-opacity duration-200 sm:gap-2 sm:px-4 sm:pb-3.5 sm:pt-10 ${
          chrome.visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="relative z-20">{slots.seekBar}</div>
        <PlayerControlBar
          menusRef={menusRef}
          playback={playback}
          chrome={chrome}
          pager={extras.pager}
          slots={{ time: slots.time, aniList: extras.aniList, screenshotButton: slots.screenshotButton, menus: slots.menus, chatButton: slots.chatButton, pipButton: slots.pipButton }}
        />
      </div>
    </div>
  );
}
