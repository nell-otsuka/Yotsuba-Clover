import { ReactNode, useEffect, useState } from 'react';
import { Film, Tv2 } from 'lucide-react';
import { MetaLine } from '../../components/ui/MetaLine';
import { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { countSeasons, SeasonGroup } from '../../utils/seasons';
import { formatStorageBytes, totalItemBytes } from '../../utils/storage';

interface DetailFactsProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  canViewAdmin: boolean;
  /** Whether it is watched again, unless AniList says so already. */
  isRewatch?: boolean;
  /** Where the title stands on AniList. */
  aniList?: ReactNode;
}

/** What kind of title it is, in one quiet line under the buttons. */
export function DetailFacts({
  item,
  seasonGroups,
  canViewAdmin,
  isRewatch,
  aniList,
}: DetailFactsProps) {
  const [studiosOpen, setStudiosOpen] = useState(false);
  const isMovie = isMovieFormat(item.format);
  const storageBytes = totalItemBytes(item);

  useEffect(() => {
    setStudiosOpen(false);
  }, [item.id]);

  const studios =
    item.studios && item.studios.length > 0 ? item.studios : item.studio ? [item.studio] : [];
  const seasons = countSeasons(seasonGroups);
  const FormatIcon = isMovie ? Film : Tv2;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-4">
      <MetaLine className="text-xs text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <FormatIcon className="h-3.5 w-3.5 shrink-0" />
          {formatReadableType(item.format)}
        </span>
        {item.releaseStatus && <span>{item.releaseStatus}</span>}
        {seasons.installed > 0 && seasons.installed < seasons.out && (
          <span>
            {seasons.installed} of {seasons.out} Seasons Installed
          </span>
        )}
        {(studiosOpen ? studios : studios.slice(0, 1)).map((studio, index) => (
          <span key={studio}>
            {studio}
            {index === 0 && studios.length > 1 && !studiosOpen && (
              <button
                type="button"
                aria-label="Show all studios"
                onClick={() => setStudiosOpen(true)}
                className="ml-1.5 text-zinc-200 transition-colors hover:text-white"
              >
                {studios.length - 1} more
              </button>
            )}
          </span>
        ))}
        {canViewAdmin && storageBytes > 0 && <span>{formatStorageBytes(storageBytes)}</span>}
        {isRewatch && <span>Rewatching</span>}
      </MetaLine>
      {aniList}
    </div>
  );
}
