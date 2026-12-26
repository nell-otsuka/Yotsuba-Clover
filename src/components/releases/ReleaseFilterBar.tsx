import { useFeatures } from '../../hooks/useFeatures';
import { ReleaseFilters } from '../../utils/releases';
import { SelectMenu } from '../ui/SelectMenu';

interface ReleaseFilterBarProps {
  filters: ReleaseFilters;
  needsSubtitles: boolean;
  onChange: (filters: ReleaseFilters) => void;
}

export function ReleaseFilterBar({ filters, needsSubtitles, onChange }: ReleaseFilterBarProps) {
  const language = useFeatures().subtitleLanguage.name;
  return (
    <div
      className={`grid items-center gap-2 sm:flex sm:flex-wrap ${needsSubtitles ? 'grid-cols-[repeat(3,auto)] max-sm:gap-1.5 max-sm:tracking-tight max-sm:[&_button]:gap-1 max-sm:[&_button]:px-1.5 max-sm:[&_button]:text-[11px]' : 'grid-cols-2'}`}
    >
      <SelectMenu
        ariaLabel="Quality"
        align="left"
        fullWidth
        value={filters.quality}
        options={[
          { value: 'all', label: 'Any Quality' },
          { value: '2160', label: '4K' },
          { value: '1080', label: '1080p' },
          { value: '720', label: '720p' },
        ]}
        onChange={(quality) => onChange({ ...filters, quality })}
      />
      {needsSubtitles && (
        <SelectMenu
          ariaLabel="Subtitles"
          align="left"
          fullWidth
          value={filters.subtitles}
          options={[
            { value: 'all', label: 'Any Subtitles' },
            { value: 'wanted', label: `${language} Subtitles` },
          ]}
          onChange={(subtitles) => onChange({ ...filters, subtitles })}
        />
      )}
      <div className="min-w-0 sm:ml-auto">
        <SelectMenu
          ariaLabel="Sort"
          fullWidth
          value={filters.sort}
          options={[
            { value: 'seeders', label: 'Most Seeders' },
            { value: 'size', label: 'Smallest First' },
          ]}
          onChange={(sort) => onChange({ ...filters, sort })}
        />
      </div>
    </div>
  );
}
