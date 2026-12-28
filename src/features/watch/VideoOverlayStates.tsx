import type { ReactNode } from 'react';
import { AlertCircle, Download, Loader2, Lock, Play, RefreshCw } from 'lucide-react';
import {
  MEDIA_FROST_BADGE_CLASS,
  MEDIA_FROST_CONTROL_CLASS,
} from '../../components/ui/overlayClasses';
import type { SubtitleSize } from '../../types';
import { subtitleFontPx } from '../../utils/subtitles';

/** Subtitles stay above the player controls while they are shown. */
const CONTROLS_CLEARANCE_PX = 80;
const TOUCH_CONTROLS_CLEARANCE_PX = 84;
/** Below this the touch controls fill the picture, so subtitles make way for them. */
export const MIN_SHARED_HEIGHT_PX = 320;

const CARD_ACTION_CLASS =
  'mt-1 inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-transparent hover:bg-accent hover:text-accent-fg';

export function PlayError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <PlayerCard icon={<AlertCircle className="h-7 w-7 text-amber-400" />}>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-white">Could Not Load the Video</p>
        <p className="text-xs text-zinc-300">{message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className={CARD_ACTION_CLASS}>
          <RefreshCw className="h-3.5 w-3.5" />
          Try Again
        </button>
      )}
    </PlayerCard>
  );
}

export function NotInstalled({ title, onPickRelease }: { title: string; onPickRelease?: () => void }) {
  return (
    <PlayerCard icon={<Download className="h-7 w-7 text-zinc-400" />}>
      <p className="text-sm font-semibold text-white">{title}</p>
      {onPickRelease && (
        <button type="button" onClick={onPickRelease} className={CARD_ACTION_CLASS}>
          Pick Release
        </button>
      )}
    </PlayerCard>
  );
}

/** Takes the place of the Play button. */
function PlayerCard({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute inset-0 flex items-center justify-center p-6 pointer-coarse:pointer-events-none pointer-coarse:z-30"
    >
      <div
        className={`pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-white/15 ${MEDIA_FROST_BADGE_CLASS} px-6 py-5 pointer-coarse:gap-1.5 pointer-coarse:py-3 text-center shadow-2xl`}
      >
        {icon}
        {children}
      </div>
    </div>
  );
}

/** The big button in the middle of a paused video, a lock while a watch party waits. */
export function BigPlayIcon({ playLock }: { playLock: string | null }) {
  if (playLock) {
    return (
      <div
        className={`flex h-16 w-16 cursor-not-allowed items-center justify-center rounded-full border border-white/15 ${MEDIA_FROST_CONTROL_CLASS} text-zinc-300 shadow-2xl`}
      >
        <Lock className="h-6 w-6" />
      </div>
    );
  }
  return (
    <div
      className={`flex h-16 w-16 items-center justify-center rounded-full border border-white/25 ${MEDIA_FROST_CONTROL_CLASS} text-white shadow-2xl transition-transform hover:scale-105`}
    >
      <Play className="ml-1 h-7 w-7 fill-current" />
    </div>
  );
}

/** Above the player controls and their shade. */
export function LoadingSpinner({ touch }: { touch: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
    >
      {touch ? (
        <Loader2 className="h-10 w-10 animate-spin text-white" strokeWidth={1.75} />
      ) : (
        <div
          className={`flex h-14 w-14 items-center justify-center rounded-full border border-white/20 ${MEDIA_FROST_CONTROL_CLASS} text-white`}
        >
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
    </div>
  );
}

export function SubtitleOverlay({
  cueLines,
  pictureWidth,
  viewportHeight,
  subtitleSize,
  controlsVisible,
  touch,
}: {
  cueLines: string[];
  pictureWidth: number;
  viewportHeight: number;
  subtitleSize: SubtitleSize;
  controlsVisible: boolean;
  touch: boolean;
}) {
  const bottomPx = Math.max(
    viewportHeight * 0.04,
    !controlsVisible
      ? 0
      : touch
        ? TOUCH_CONTROLS_CLEARANCE_PX
        : Math.min(CONTROLS_CLEARANCE_PX, Math.max(52, viewportHeight * 0.24))
  );

  return (
    <div
      className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-[0.1em] text-center transition-[bottom] duration-200"
      style={{
        width: pictureWidth * 0.9,
        fontSize: subtitleFontPx(subtitleSize, viewportHeight, touch),
        bottom: bottomPx,
      }}
    >
      {cueLines.map((line, idx) => (
        <span
          key={idx}
          className="subtitle-cue-text text-balance whitespace-pre-line px-[0.3em] font-sans font-semibold leading-snug tracking-[0.01em] text-white"
        >
          {line}
        </span>
      ))}
    </div>
  );
}
