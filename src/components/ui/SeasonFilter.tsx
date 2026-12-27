import { useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { listSeasonOptions, SeasonFilter as Season } from '../../utils/releaseSeasons';
import { FilterGroup } from './FilterButton';

interface SeasonFilterProps {
  value: Season;
  onChange: (season: Season) => void;
  /** The oldest year worth offering. */
  firstYear: number;
}

/** Picks a season such as Spring 2026, one year at a time. */
export function SeasonFilter({ value, onChange, firstYear }: SeasonFilterProps) {
  const thisYear = new Date().getFullYear();
  const lastYear = thisYear + 1;
  const [year, setYear] = useState(() => (value === 'all' ? thisYear : Number(value.slice(0, 4))));

  const step = (delta: number, label: string, Icon: typeof ChevronLeft) => {
    const target = Math.min(lastYear, Math.max(firstYear, year + delta));
    return (
      <button
        type="button"
        disabled={target === year}
        onClick={() => setYear(target)}
        aria-label={label}
        title={label}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30 pointer-coarse:h-10 pointer-coarse:w-9"
      >
        <Icon className="h-3.5 w-3.5" />
      </button>
    );
  };

  return (
    <FilterGroup
      label="Release Season"
      className="grid grid-cols-3 [&>button]:px-1"
      options={listSeasonOptions(year)}
      value={value}
      onChange={onChange}
      action={
        <div className="flex items-center" role="group" aria-label="Year">
          {step(-10, 'Ten Years Back', ChevronsLeft)}
          {step(-1, 'Previous Year', ChevronLeft)}
          <span className="w-10 text-center text-xs font-semibold tabular-nums text-white">
            {year}
          </span>
          {step(1, 'Next Year', ChevronRight)}
          {step(10, 'Ten Years On', ChevronsRight)}
        </div>
      }
    />
  );
}
