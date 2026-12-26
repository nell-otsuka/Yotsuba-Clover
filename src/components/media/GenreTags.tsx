import { useRef } from 'react';
import { useScrollEdges } from '../../hooks/useScrollEdges';

/** Anime has many tags. They come sorted, so the first ones say the most. */
const MAX_SHOWN = 6;

interface GenreTagsProps {
  genres: string[];
  className?: string;
  /** Something stands to the right, so the row ends before it. */
  inset?: boolean;
}

/** Runs over the right edge of the screen on phones and tablets, so it only fades on the left. */
const BLEED =
  '-mr-3.5 pr-3.5 max-sm:[--fade-right:0px]! pointer-coarse:[--fade-right:0px]! pointer-coarse:sm:-mr-7 pointer-coarse:sm:pr-7 pointer-fine:sm:mr-0 pointer-fine:sm:pr-0';

/** The tags of a title in one row that scrolls sideways. */
export function GenreTags({ genres, className = '', inset = false }: GenreTagsProps) {
  const rowRef = useRef<HTMLSpanElement>(null);
  const { isDragging, update, fadeStyle } = useScrollEdges(rowRef, genres);
  if (genres.length === 0) return null;
  return (
    <span
      ref={rowRef}
      onScroll={update}
      style={fadeStyle}
      className={`no-scrollbar flex min-w-0 gap-1.5 edge-fade overflow-x-auto ${inset ? '' : BLEED} ${isDragging ? 'cursor-grabbing select-none' : ''} ${className}`}
    >
      {genres.slice(0, MAX_SHOWN).map((genre) => (
        <span
          key={genre}
          className="shrink-0 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-300 sm:px-2.5"
        >
          {genre}
        </span>
      ))}
    </span>
  );
}
