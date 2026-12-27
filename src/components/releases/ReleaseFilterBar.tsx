import { useFeatures } from '../../hooks/useFeatures';
import { NO_FILTERS, ReleaseFilters } from '../../utils/releases';
import { FilterButton, FilterGroup } from '../ui/FilterButton';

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
      <FilterButton count={count} onReset={() => onChange(NO_FILTERS)} panelWidth={288}>
        <FilterGroup
          label="Quality"
          value={filters.quality}
          options={[
            { value: 'all', label: 'Any' },
            { value: '2160', label: '4K' },
            { value: '1080', label: '1080p' },
            { value: '720', label: '720p' },
          ]}
          onChange={(quality) => onChange({ ...filters, quality })}
        />
        {needsSubtitles && (
          <FilterGroup
            label="Subtitles"
            value={filters.subtitles}
            options={[
              { value: 'all', label: 'Any' },
              { value: 'wanted', label: language },
            ]}
            onChange={(subtitles) => onChange({ ...filters, subtitles })}
          />
        )}
        <FilterGroup
          label="Sort By"
          value={filters.sort}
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
