import { memo } from 'react';
import { FastForward } from 'lucide-react';
import { MEDIA_FROST_PILL_CLASS } from '../../components/ui/overlayClasses';
import { hasNativePlayer, usesWindowFullscreen } from '../../utils/nativePlayer';
import { ChatPopups } from './ChatPopups';
import { MpvScreen } from './MpvScreen';
import { PlayerControls } from './PlayerControls';
import { ScreenshotNotePill } from './ScreenshotNotePill';
import { WatchFullscreenChat } from './WatchFullscreenChat';
import { useWatchPlayer } from './WatchPlayerContext';
import { WatchVideo } from './WatchVideo';

// Phones and small tablets: edge to edge, and on top while the episodes scroll in portrait
const TOUCH_FRAME_BASE =
  'relative pointer-coarse:max-lg:-mx-3.5 pointer-coarse:max-lg:-mt-4 pointer-coarse:max-lg:w-auto pointer-coarse:max-lg:max-h-[calc(100dvh-4rem)] pointer-coarse:landscape:max-lg:aspect-auto pointer-coarse:landscape:max-lg:h-[calc(100dvh-4rem)] pointer-coarse:max-lg:rounded-none pointer-coarse:max-lg:border-0 pointer-coarse:sm:max-lg:-mx-7 pointer-coarse:sm:max-lg:-mt-6';
const TOUCH_FRAME_STICKY =
  'pointer-coarse:portrait:max-lg:sticky pointer-coarse:portrait:max-lg:top-14 pointer-coarse:portrait:sm:max-lg:top-16 pointer-coarse:portrait:max-lg:z-30';

/** The box with the video, its controls and the fullscreen chat. The time alone never renders it again. */
export const WatchViewportArea = memo(function WatchViewportArea() {
  const c = useWatchPlayer();
  const { currentUser, sync, controls, player, stream, syncState } = c;
  const showMpv = controls.inMpv && !(stream.streamError && !stream.loadingStream);
  const nativeFrame = hasNativePlayer() && !showMpv && Boolean(stream.playbackInfo);
  const touchFrame = nativeFrame ? TOUCH_FRAME_BASE : `${TOUCH_FRAME_BASE} ${TOUCH_FRAME_STICKY}`;
  const frameClass = player.isFullscreen
    ? usesWindowFullscreen()
      ? 'window-fullscreen fixed inset-0 z-50 h-screen w-screen flex-col rounded-none border-0 landscape:flex-row'
      : 'relative h-dvh flex-col rounded-none border-0 landscape:flex-row'
    : c.effectiveTheaterMode
      ? `${touchFrame} aspect-video rounded-2xl lg:col-span-2 lg:aspect-auto lg:h-[calc(100dvh-164px)] lg:min-h-[380px]`
      : `${touchFrame} aspect-video max-h-[calc(100dvh-180px)] rounded-2xl`;

  return (
    <div
      ref={controls.playerRef}
      className={`group flex w-full overflow-hidden border border-white/[0.12] bg-black shadow-player select-none ${nativeFrame ? 'native-video-frame ' : ''}${frameClass}`}
    >
      <div
        onMouseMove={controls.touch ? undefined : controls.bumpControlsVisibility}
        onMouseLeave={() => {
          if (controls.touch) return;
          controls.setControlsHovered(false);
          if (player.isPlaying && !controls.openMenu) controls.setMouseActive(false);
        }}
        onClick={() => controls.setOpenMenu(null)}
        className={`relative h-full min-w-0 flex-1 ${!c.controlsVisible ? 'cursor-none' : ''}`}
      >
        {showMpv ? <MpvScreen /> : <WatchVideo />}

        {player.isBoosted && (
          <div className="pointer-events-none absolute left-1/2 top-10 z-20 -translate-x-1/2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border border-white/15 ${MEDIA_FROST_PILL_CLASS} px-3 py-1 font-mono text-xs font-semibold text-white shadow-lg`}
            >
              <FastForward className="h-3.5 w-3.5 text-accent" />
              2x
            </span>
          </div>
        )}

        <ScreenshotNotePill note={c.screenshot.note} />
        <PlayerControls />
        <ChatPopups
          messages={syncState.chatPopups}
          currentUser={currentUser}
          assignedUsername={sync.assignedUsername}
        />
      </div>

      {c.showsFullscreenChat && syncState.fsChatOpen && <WatchFullscreenChat />}
    </div>
  );
});
