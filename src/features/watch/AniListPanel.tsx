import { useState } from 'react';
import { AniListIcon } from '../../components/ui/AniListIcon';
import { AniListMatch } from '../../components/anilist/AniListMatch';
import { useAniListSync } from '../../hooks/useAniListSync';
import { useTouchDevice } from '../../hooks/useMediaQuery';
import { PlayerSheet } from './PlayerSheet';

interface AniListPanelProps {
  sync: ReturnType<typeof useAniListSync>;
  title: string;
  isMovie: boolean;
  autoSync: boolean;
  thresholdPct: number;
  /** Follows the player controls, so the tab hides when the mouse is idle. */
  controlsVisible: boolean;
}

/** A thin tab at the top edge of the player that grows into the AniList panel on hover.
 *  On phones and tablets a button that opens a sheet. */
export function AniListPanel({
  sync,
  title,
  isMovie,
  autoSync,
  thresholdPct,
  controlsVisible,
}: AniListPanelProps) {
  const touch = useTouchDevice();
  const { match, loading, error, disconnected } = sync;
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const open = expanded || searching;
  const needsUser = match?.state === 'unsure' || match?.state === 'none';

  if (!match && !loading && !error && !disconnected) return null;

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  const body = (
    <AniListMatch
      sync={sync}
      title={title}
      isMovie={isMovie}
      searching={searching}
      onSearching={setSearching}
      playing={{ autoSync, thresholdPct }}
    />
  );

  if (touch) {
    return (
      <>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="AniList"
          className="relative flex h-11 w-11 items-center justify-center text-zinc-200"
        >
          <AniListIcon className="h-6 w-6" />
          {needsUser && (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-300 ring-2 ring-black/80" />
          )}
        </button>
        <PlayerSheet
          open={open}
          title="AniList"
          tall={searching}
          onClose={() => {
            setExpanded(false);
            setSearching(false);
          }}
        >
          <div className="px-3 py-2 text-sm">{body}</div>
        </PlayerSheet>
      </>
    );
  }

  return (
    <div
      onClick={stop}
      onDoubleClick={stop}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className={`absolute left-1/2 top-0 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 transition-opacity duration-200 ${
        controlsVisible || open ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <div
        className={`overflow-hidden rounded-b-xl border border-t-0 border-white/15 bg-[#111117]/95 shadow-2xl backdrop-blur-md transition-[width] duration-200 ${
          open ? 'w-72 max-w-full' : 'w-20'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label="AniList"
          aria-expanded={open}
          className="flex h-6 w-full items-center justify-center sm:h-3"
        >
          <span
            className={`h-0.5 w-8 rounded-full ${needsUser ? 'bg-amber-300' : 'bg-white/40'}`}
          />
        </button>
        <div
          className={`grid transition-[grid-template-rows] duration-200 ${
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="w-72 max-w-full px-2.5 pb-2.5 text-xs">{body}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
