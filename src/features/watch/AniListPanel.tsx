import { useEffect, useState } from 'react';
import { AniListIcon } from '../../components/ui/AniListIcon';
import { AniListMatch } from '../../components/anilist/AniListMatch';
import type { useAniListSync } from '../../hooks/useAniListSync';
import { aniListShortLabel } from '../../utils/anilist';
import { MenuPanel } from './PlayerMenuPrimitives';

interface AniListPanelProps {
  sync: ReturnType<typeof useAniListSync>;
  title: string;
  isMovie: boolean;
  autoSync: boolean;
  thresholdPct: number;
  open: boolean;
  onToggle: (open: boolean) => void;
}

/** The AniList entry of what is playing, in the same kind of menu as subtitles and audio. */
export function AniListPanel({
  sync,
  title,
  isMovie,
  autoSync,
  thresholdPct,
  open,
  onToggle,
}: AniListPanelProps) {
  const { match, loading, error, disconnected } = sync;
  const [searching, setSearching] = useState(false);
  const needsUser = match?.state === 'unsure' || match?.state === 'none';

  useEffect(() => {
    if (!open) setSearching(false);
  }, [open]);

  if (!match && !loading && !error && !disconnected) return null;

  const label = match ? `AniList: ${aniListShortLabel(match, isMovie)}` : 'AniList';

  return (
    <div>
      <button
        type="button"
        onClick={() => onToggle(!open)}
        title={label}
        aria-label={label}
        className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${
          open ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'
        }`}
      >
        <AniListIcon className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
        {needsUser && (
          <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-300 ring-2 ring-black/80 pointer-coarse:right-2 pointer-coarse:top-2" />
        )}
      </button>
      <MenuPanel
        open={open}
        title="AniList"
        tall={searching}
        onClose={() => onToggle(false)}
        className="w-80 overflow-y-auto p-3"
      >
        <div className="text-xs pointer-coarse:px-3 pointer-coarse:py-2 pointer-coarse:text-sm">
          <AniListMatch
            sync={sync}
            title={title}
            isMovie={isMovie}
            searching={searching}
            onSearching={setSearching}
            playing={{ autoSync, thresholdPct }}
          />
        </div>
      </MenuPanel>
    </div>
  );
}
