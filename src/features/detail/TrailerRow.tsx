import { useState } from 'react';
import { X } from 'lucide-react';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import {
  OVERLAY_HEADER_CLASS,
  OVERLAY_TITLE_CLASS,
  Z_CLASS,
} from '../../components/ui/overlayClasses';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../../components/ui/CardCover';
import { CardRowSkeleton } from '../../components/ui/CardRowSkeleton';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { useLatchedPresence } from '../../hooks/usePresence';
import type { Trailer } from '../../types';
import { formatSeason } from '../../utils/format';

const CARD_CLASS = 'w-[248px] shrink-0 sm:w-[300px]';

interface TrailerRowProps {
  /** Undefined while they load. */
  trailers?: Trailer[];
  /** Keeps room for the season below each trailer while they load. */
  hasSeasons: boolean;
}

export function TrailerRow({ trailers, hasSeasons }: TrailerRowProps) {
  const [playing, setPlaying] = useState<Trailer | null>(null);
  const { shown, mounted, closing } = useLatchedPresence(playing, 140);

  if (!trailers)
    return <CardRowSkeleton title="Trailers" kind="video" lines={hasSeasons ? 2 : 1} />;
  if (trailers.length === 0) return null;

  // With one season there is nothing to tell apart
  const isDivided = new Set(trailers.flatMap((t) => t.season ?? [])).size > 1;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        Trailers
      </h2>
      <ScrollRow label="Trailers" className="gap-4" arrowOffsetClass="top-[70px] sm:top-[85px]">
        {trailers.map((trailer) => (
          <button
            key={trailer.key}
            type="button"
            aria-label={trailer.name}
            onClick={() => setPlaying(trailer)}
            className={`group ${CARD_CLASS} rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40`}
          >
            <CardCover
              src={`https://i.ytimg.com/vi/${trailer.key}/hqdefault.jpg`}
              className="aspect-video"
              actions={
                <span className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}>
                  <PlayIcon />
                </span>
              }
            />
            <span
              title={trailer.name}
              className="mt-2.5 block truncate px-0.5 text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white"
            >
              {trailer.name}
            </span>
            {isDivided && trailer.season !== undefined && (
              <span className="mt-1 block px-0.5 text-[11px] leading-4 text-zinc-500">
                {formatSeason(trailer.season)}
              </span>
            )}
          </button>
        ))}
      </ScrollRow>
      <ModalShell
        mounted={mounted}
        closing={closing}
        onClose={() => setPlaying(null)}
        variant="center"
        ariaLabel={shown?.name}
        zIndexClass={Z_CLASS.dialog}
        backdropClassName="items-center justify-center p-3 sm:p-6"
        panelClassName="flex w-full max-w-[min(80rem,calc((100dvh-6.5rem)*16/9))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-surface-elevated shadow-2xl"
      >
        <div className={OVERLAY_HEADER_CLASS}>
          <h2 className={OVERLAY_TITLE_CLASS}>{shown?.name}</h2>
          <button
            type="button"
            onClick={() => setPlaying(null)}
            aria-label="Close"
            className={CLOSE_BUTTON_CLASS}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="aspect-video w-full bg-black">
          {shown && (
            <iframe
              title={shown.name}
              src={`https://www.youtube-nocookie.com/embed/${shown.key}?autoplay=1&playsinline=1&rel=0`}
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              // Without it, YouTube refuses to play
              referrerPolicy="strict-origin-when-cross-origin"
              className="block h-full w-full"
            />
          )}
        </div>
      </ModalShell>
    </section>
  );
}
