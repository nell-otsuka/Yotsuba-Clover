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
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-zinc-300">
        Cast &amp; Voice Actors
      </h2>
      <ScrollRow label="Cast and voice actors" className="gap-4">
        {visibleCast.map((member) => (
          <div
            key={`${member.name}-${member.character}`}
            className="flex w-24 shrink-0 flex-col items-center text-center"
          >
            <div className="h-20 w-20 overflow-hidden rounded-full border border-white/15 bg-zinc-900">
              {member.profile ? (
                <img
                  src={member.profile}
                  alt={member.name}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-lg font-bold text-zinc-600">
                  {member.name[0]}
                </div>
              )}
            </div>
            <div className="mt-2 line-clamp-1 text-xs font-medium text-zinc-200">{member.name}</div>
            <div className="line-clamp-1 text-[10px] text-zinc-500">{member.character}</div>
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
