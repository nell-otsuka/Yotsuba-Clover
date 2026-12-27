interface ChipListProps<T extends string> {
  options: { value: T; label: string }[];
  chosen: T[];
  onPress: (value: T) => void;
  /** How the chips are laid out. Side by side without it. */
  className?: string;
}

/** Choices that are all in sight and pressed directly. */
export function ChipList<T extends string>({
  options,
  chosen,
  onPress,
  className = 'flex flex-wrap',
}: ChipListProps<T>) {
  return (
    <div className={`${className} gap-1.5`}>
      {options.map(({ value, label }) => {
        const active = chosen.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onPress(value)}
            className={`h-8 max-w-full truncate rounded-lg px-3 text-xs font-medium transition-colors max-sm:h-9 pointer-coarse:h-9 ${
              active
                ? 'bg-accent text-accent-fg'
                : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
