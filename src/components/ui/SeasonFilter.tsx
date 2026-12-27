import { SeasonFilter as Season } from '../../utils/releaseSeasons';
import { FilterField } from './FilterButton';
import { SelectMenu } from './SelectMenu';

const QUARTER_OPTIONS = [
  { value: 'all', label: 'Any Season' },
  { value: 'winter', label: 'Winter' },
  { value: 'spring', label: 'Spring' },
  { value: 'summer', label: 'Summer' },
  { value: 'fall', label: 'Fall' },
];

interface SeasonFilterProps {
  value: Season;
  onChange: (season: Season) => void;
  /** The oldest year worth offering. */
  firstYear: number;
}

/** Picks a release year and optional quarter such as Spring 2026. */
export function SeasonFilter({ value, onChange, firstYear }: SeasonFilterProps) {
  const thisYear = new Date().getFullYear();
  const lastYear = thisYear + 1;
  const [selectedYear, selectedQuarter = ''] = value === 'all' ? ['', ''] : value.split('-');
  const yearOptions = [
    { value: 'all', label: 'Any Year' },
    ...Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, i) => {
      const year = String(lastYear - i);
      return { value: year, label: year };
    }),
  ];

  const handleYearChange = (year: string) => {
    if (year === 'all') {
      onChange('all');
      return;
    }
    onChange(selectedQuarter ? `${year}-${selectedQuarter}` : year);
  };

  const handleQuarterChange = (quarter: string) => {
    if (quarter === 'all') {
      onChange(selectedYear || 'all');
      return;
    }
    onChange(`${selectedYear || thisYear}-${quarter}`);
  };

  return (
    <FilterField label="Release Season">
      <div className="grid grid-cols-2 gap-2">
        <SelectMenu
          isField
          isTall
          searchable
          ariaLabel="Release Year"
          align="left"
          isActive={Boolean(selectedYear)}
          value={selectedYear || 'all'}
          options={yearOptions}
          onChange={handleYearChange}
        />
        <SelectMenu
          isField
          isTall
          ariaLabel="Release Season"
          isActive={Boolean(selectedQuarter)}
          value={selectedQuarter || 'all'}
          options={QUARTER_OPTIONS}
          onChange={handleQuarterChange}
        />
      </div>
    </FilterField>
  );
}
