import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SegmentedFilter } from '../FilterButton';
import { SeasonFilter } from '../SeasonFilter';

const noop = () => {};

describe('Filter controls', () => {
  it('SegmentedFilter uses calm neutral styling for the default option and accent for active choices', () => {
    const options = [
      { value: 'all', label: 'Any' },
      { value: 'upcoming', label: 'Upcoming' },
      { value: 'releasing', label: 'Releasing' },
      { value: 'finished', label: 'Finished' },
    ];

    const defaultHtml = renderToStaticMarkup(
      <SegmentedFilter
        label="Status"
        options={options}
        value="all"
        defaultValue="all"
        onChange={noop}
      />
    );
    expect(defaultHtml).toContain('aria-pressed="true"');
    expect(defaultHtml).toContain('bg-white/[0.12]');
    expect(defaultHtml).not.toContain('bg-accent');

    const activeHtml = renderToStaticMarkup(
      <SegmentedFilter
        label="Status"
        options={options}
        value="releasing"
        defaultValue="all"
        onChange={noop}
      />
    );
    expect(activeHtml).toContain('bg-accent');
    expect(activeHtml).not.toContain('bg-white/[0.12]');
  });

  it('SeasonFilter renders paired year and season dropdowns with calm default labels', () => {
    const html = renderToStaticMarkup(
      <SeasonFilter value="all" onChange={noop} firstYear={2020} />
    );
    expect(html).toContain('Release Season');
    expect(html).toContain('aria-label="Release Year"');
    expect(html).toContain('aria-label="Release Season"');
    expect(html).toContain('Any Year');
    expect(html).toContain('Any Season');
    expect(html).not.toContain('Previous Year');
    expect(html).not.toContain('Ten Years Back');
  });
});
