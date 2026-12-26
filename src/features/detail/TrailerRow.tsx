import { useEffect, useState } from 'react';
import { libraryApi } from '../../api/libraryApi';
import { ModalShell } from '../../components/modals/ModalShell';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../../components/ui/CardCover';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { usePresence } from '../../hooks/usePresence';
import { Trailer } from '../../types';
import { formatSeason } from '../../utils/format';

const ALL = 'all';
const CARD_CLASS = 'w-[248px] shrink-0 sm:w-[300px]';

/** Shown at once when a title is opened again. */
const known = new Map<string, Trailer[]>();

interface TrailerRowProps {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  /** Keeps room for the season below each trailer while they load. */
  hasSeasons: boolean;
}

export function TrailerRow({ mediaType, tmdbId, hasSeasons }: TrailerRowProps) {
  const id = `${mediaType}:${tmdbId}`;
  const [trailers, setTrailers] = useState(known.get(id));
  const [chosen, setChosen] = useState(ALL);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<Trailer | null>(null);
  const { mounted, closing } = usePresence(open, 140);

  useEffect(() => {
    let isCurrent = true;
    void libraryApi
      .getTrailers(mediaType, tmdbId)
      .then((res) => {
        known.set(id, res.trailers);
        return res.trailers;
      })
      .catch(() => known.get(id) ?? [])
      .then((list) => isCurrent && setTrailers(list));
    return () => {
      isCurrent = false;
    };
  }, [id, mediaType, tmdbId]);

  if (trailers?.length === 0) return null;

  const seasons = [...new Set(trailers?.flatMap((t) => t.season ?? []))];
  const isDivided = seasons.length > 1;
  const season = seasons.some((n) => String(n) === chosen) ? chosen : ALL;
  const shown = trailers?.filter((t) => season === ALL || String(t.season) === season);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-8 items-center justify-between gap-4 pointer-coarse:min-h-10">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          Trailers
        </h2>
        {isDivided && (
          <SelectMenu
            ariaLabel="Trailer Season"
            value={season}
            options={[
              { value: ALL, label: 'All Seasons' },
              ...seasons.map((n) => ({ value: String(n), label: formatSeason(n) })),
            ]}
            onChange={setChosen}
          />
        )}
      </div>
      <ScrollRow
        key={season}
        label="Trailers"
        className="gap-4"
        arrowOffsetClass="top-[70px] sm:top-[85px]"
      >
        {!trailers &&
          [0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={`${CARD_CLASS} animate-pulse`}>
              <div className="aspect-video rounded-xl bg-white/[0.06]" />
              <div className="mt-2.5 h-5 w-2/3 rounded bg-white/[0.06]" />
              {hasSeasons && <div className="mt-1 h-4 w-14 rounded bg-white/[0.06]" />}
            </div>
          ))}
        {shown?.map((trailer) => (
          <button
            key={trailer.key}
            type="button"
            aria-label={trailer.name}
            onClick={() => {
              setPlaying(trailer);
              setOpen(true);
            }}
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
      {/* Only the video. A tap beside it or Escape closes it. */}
      <ModalShell
        mounted={mounted}
        closing={closing}
        onClose={() => setOpen(false)}
        ariaLabel={playing?.name}
        zIndexClass="z-[70]"
        backdropClassName="items-center justify-center p-3 sm:p-6"
        panelClassName="aspect-video w-full max-w-[min(80rem,calc((100dvh-3rem)*16/9))] overflow-hidden rounded-xl bg-black shadow-2xl"
      >
        {playing && (
          <iframe
            title={playing.name}
            src={`https://www.youtube-nocookie.com/embed/${playing.key}?autoplay=1&playsinline=1&rel=0`}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            // Without it, YouTube refuses to play
            referrerPolicy="strict-origin-when-cross-origin"
            className="block h-full w-full"
          />
        )}
      </ModalShell>
    </section>
  );
}
