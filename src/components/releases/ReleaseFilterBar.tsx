import { ReleaseFilters } from '../../utils/releases';
import { SelectMenu } from '../ui/SelectMenu';

interface ReleaseFilterBarProps {
  filters: ReleaseFilters;
  isSeries: boolean;
  needsSubtitles: boolean;
  onChange: (filters: ReleaseFilters) => void;
}

export function ReleaseFilterBar({
  filters,
  isSeries,
  needsSubtitles,
  onChange,
}: ReleaseFilterBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SelectMenu
        ariaLabel="Quality"
        align="left"
        value={filters.quality}
        options={[
          { value: 'all', label: 'Any quality' },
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
          value={filters.subtitles}
          options={[
            { value: 'all', label: 'Any subtitles' },
            { value: 'english', label: 'English subtitles' },
          ]}
          onChange={(subtitles) => onChange({ ...filters, subtitles })}
        />
      )}
      {isSeries && (
        <SelectMenu
          ariaLabel="Content"
          align="left"
          value={filters.content}
          options={[
            { value: 'all', label: 'Any content' },
            { value: 'whole', label: 'Whole season' },
            { value: 'single', label: 'Single episodes' },
          ]}
          onChange={(content) => onChange({ ...filters, content })}
        />
      )}
      <div className="sm:ml-auto">
        <SelectMenu
          ariaLabel="Sort"
          value={filters.sort}
          options={[
            { value: 'best', label: 'Best first' },
            { value: 'size', label: 'Smallest first' },
            { value: 'seeders', label: 'Most seeders' },
          ]}
          onChange={(sort) => onChange({ ...filters, sort })}
        />
      </div>
    </div>
  );
}
