import { ReactNode, useEffect, useState } from 'react';
import { Film, Tv2 } from 'lucide-react';
import { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';
import { formatStorageBytes, totalItemBytes } from '../../utils/storage';

interface DetailSpecsCardProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  canViewAdmin: boolean;
}

export function DetailSpecsCard({ item, seasonGroups, canViewAdmin }: DetailSpecsCardProps) {
  const [studiosOpen, setStudiosOpen] = useState(false);
  const isMovie = isMovieFormat(item.format);
  const storageBytes = totalItemBytes(item);

  useEffect(() => {
    setStudiosOpen(false);
  }, [item.id]);

  const studios =
    item.studios && item.studios.length > 0 ? item.studios : item.studio ? [item.studio] : [];
  const primaryStudio = studios[0] || item.studio;
  const remainingStudios = studios.slice(1);

  const facts: { label: string; value: ReactNode }[] = [
    {
      label: 'Format',
      value: (
        <span className="inline-flex items-center gap-1">
          {isMovie ? <Film className="h-3 w-3 shrink-0" /> : <Tv2 className="h-3 w-3 shrink-0" />}
          {formatReadableType(item.format)}
        </span>
      ),
    },
  ];
  if (seasonGroups.length > 0) {
    const installed = seasonGroups.filter((g) => g.downloadedCount > 0).length;
    facts.push({ label: 'Seasons', value: `${installed} / ${seasonGroups.length} Installed` });
  }
  facts.push({ label: 'Status', value: item.releaseStatus });
  if (primaryStudio) {
    facts.push({
      label: 'Studio',
      value: (
        <>
          <span className="flex min-w-0 max-w-full items-center">
            <span className="truncate">{primaryStudio}</span>
            {remainingStudios.length > 0 && (
              <button
                type="button"
                aria-expanded={studiosOpen}
                onClick={() => setStudiosOpen((v) => !v)}
                className="ml-1.5 shrink-0 text-zinc-400 transition-colors hover:text-white"
              >
                +{remainingStudios.length}
              </button>
            )}
          </span>
          {studiosOpen && (
            <span className="text-right text-zinc-300 md:text-left">
              {remainingStudios.join(', ')}
            </span>
          )}
        </>
      ),
    });
  }
  if (canViewAdmin && storageBytes > 0) {
    facts.push({ label: 'Storage', value: formatStorageBytes(storageBytes) });
  }

  return (
    <dl className="glass-panel order-last md:order-none col-span-2 flex flex-col gap-2 rounded-xl p-3 text-xs md:grid md:auto-cols-fr md:grid-flow-col md:gap-0 md:divide-x md:divide-white/[0.07] md:px-0 lg:col-span-1 lg:col-start-2 lg:self-end">
      {facts.map(({ label, value }) => (
        <div
          key={label}
          className="flex min-w-0 items-start justify-between gap-3 md:flex-col md:justify-start md:gap-1 md:px-4"
        >
          <dt className="shrink-0 text-zinc-400">{label}</dt>
          <dd className="flex min-w-0 max-w-full flex-col items-end gap-1 font-medium text-zinc-200 md:items-start">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
