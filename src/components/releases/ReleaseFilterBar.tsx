import { useFeatures } from '../../hooks/useFeatures';
import { NO_FILTERS, ReleaseFilters } from '../../utils/releases';
import { FilterButton, SegmentedFilter } from '../ui/FilterButton';

interface ReleaseFilterBarProps {
  filters: ReleaseFilters;
  needsSubtitles: boolean;
  onChange: (filters: ReleaseFilters) => void;
}

export function ReleaseFilterBar({ filters, needsSubtitles, onChange }: ReleaseFilterBarProps) {
  const language = useFeatures().subtitleLanguage.name;
  const count = (Object.keys(filters) as (keyof ReleaseFilters)[]).filter(
    (key) => filters[key] !== NO_FILTERS[key]
  ).length;
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="font-display text-sm font-bold text-white">Releases</h3>
      <FilterButton
        mode="popover"
        count={count}
        onReset={() => onChange(NO_FILTERS)}
        panelWidth={312}
      >
        <SegmentedFilter
          label="Quality"
          value={filters.quality}
          defaultValue="all"
          columnsClass="grid-cols-4"
          options={[
            { value: 'all', label: 'Any' },
            { value: '2160', label: '4K' },
            { value: '1080', label: '1080p' },
            { value: '720', label: '720p' },
          ]}
          onChange={(quality) => onChange({ ...filters, quality })}
        />
        {needsSubtitles && (
          <SegmentedFilter
            label="Subtitles"
            value={filters.subtitles}
            defaultValue="all"
            columnsClass="grid-cols-2"
            options={[
              { value: 'all', label: 'Any' },
              { value: 'wanted', label: language },
            ]}
            onChange={(subtitles) => onChange({ ...filters, subtitles })}
          />
        )}
        <SegmentedFilter
          label="Sort By"
          value={filters.sort}
          defaultValue="seeders"
          columnsClass="grid-cols-2"
          options={[
            { value: 'seeders', label: 'Most Seeders' },
            { value: 'size', label: 'Smallest First' },
          ]}
          onChange={(sort) => onChange({ ...filters, sort })}
        />
      </FilterButton>
    </div>
  );
}
