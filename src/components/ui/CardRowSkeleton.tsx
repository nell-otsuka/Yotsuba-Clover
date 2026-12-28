import { ScrollRow } from './ScrollRow';

interface CardRowSkeletonProps {
  title: string;
  /** `video` is a wide card, `poster` a tall one and `event` a small box with a picture. */
  kind: 'video' | 'poster' | 'event';
  /** Lines of text under each picture. */
  lines?: number;
}

const WIDTH = {
  video: 'w-[248px] sm:w-[300px]',
  poster: 'w-[164px] sm:w-[168px]',
  event: 'w-[248px]',
};

const ARROW_OFFSET = {
  video: 'top-[84px]',
  poster: 'top-[114px] sm:top-[126px]',
  event: 'top-9',
};

/** A row of cards while it loads, with its title and in its final size. */
export function CardRowSkeleton({ title, kind, lines = 2 }: CardRowSkeletonProps) {
  return (
    <section className="flex flex-col gap-3" aria-busy="true">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        {title}
      </h2>
      <ScrollRow
        label={title}
        className={kind === 'event' ? 'gap-3' : 'gap-4'}
        arrowOffsetClass={ARROW_OFFSET[kind]}
      >
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`shrink-0 animate-pulse ${WIDTH[kind]}`}>
            {kind === 'event' ? (
              <div className="h-[66px] rounded-xl bg-white/[0.05]" />
            ) : (
              <>
                <div
                  className={`rounded-xl bg-white/[0.06] ${kind === 'video' ? 'aspect-video' : 'aspect-[2/3]'}`}
                />
                <div className="mt-2.5 h-5 w-2/3 rounded bg-white/[0.06]" />
                {lines > 1 && <div className="mt-1 h-4 w-14 rounded bg-white/[0.06]" />}
              </>
            )}
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
