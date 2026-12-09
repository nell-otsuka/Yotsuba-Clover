interface GenreStripProps {
  genres: string[];
  selected: string;
  onSelect: (genre: string) => void;
}

export function GenreStrip({ genres, selected, onSelect }: GenreStripProps) {
  return (
    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
      {genres.map((genre) => {
        const active = selected === genre;
        return (
          <button
            key={genre}
            onClick={() => onSelect(genre)}
            className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-all ${
              active
                ? 'bg-accent text-accent-fg font-semibold shadow-sm'
                : 'border border-white/[0.08] bg-white/[0.035] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            {genre}
          </button>
        );
      })}
    </div>
  );
}
