import { MediaImage } from '../../components/ui/MediaImage';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { CastMember } from '../../types';

interface CastStripProps {
  cast: CastMember[];
}

export function CastStrip({ cast }: CastStripProps) {
  const visibleCast = cast.slice(0, 12);
  if (visibleCast.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        Cast &amp; Voice Actors
      </h2>
      <ScrollRow label="Cast and voice actors" className="gap-4" arrowOffsetClass="top-10">
        {visibleCast.map((member) => (
          <div
            key={`${member.name}-${member.character}`}
            className="flex w-24 shrink-0 flex-col items-center text-center"
          >
            <MediaImage
              src={member.profile}
              loading="lazy"
              className="h-20 w-20 rounded-full border border-white/15"
              fallback={
                <span className="flex h-full w-full items-center justify-center text-lg font-bold text-zinc-600">
                  {member.name[0]}
                </span>
              }
            />
            <div className="mt-2 line-clamp-1 text-xs font-medium text-zinc-200">{member.name}</div>
            <div className="line-clamp-1 text-[10px] text-zinc-500">{member.character}</div>
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
