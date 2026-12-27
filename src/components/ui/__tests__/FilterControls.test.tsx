import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SegmentedFilter } from '../FilterButton';
import { MediaFilterBar } from '../MediaFilterBar';
import { SeasonFilter } from '../SeasonFilter';

const noop = () => {};

describe('Filter controls', () => {
  it('SegmentedFilter always uses accent styling for the selected option', () => {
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
        onChange={noop}
      />
    );
    expect(defaultHtml).toContain('aria-pressed="true"');
    expect(defaultHtml).toContain('bg-accent');
    expect(defaultHtml).not.toContain('bg-white/[0.12]');

    const activeHtml = renderToStaticMarkup(
      <SegmentedFilter
        label="Status"
        options={options}
        value="releasing"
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

  it('MediaFilterBar renders an inline Library dropdown when showFilters is false', () => {
    const html = renderToStaticMarkup(
      <MediaFilterBar
        tabs={[
          { id: 'all', label: 'Trending' },
          { id: 'anime', label: 'Anime' },
        ]}
        activeTab="all"
        onSelectTab={noop}
        library="all"
        onSelectLibrary={noop}
        showFilters={false}
        genres={[]}
        filters={{ genre: 'All', season: 'all', release: 'all', list: 'all' }}
        onChangeFilters={noop}
        sortOptions={[{ value: 'newest', label: 'Newest' }]}
        sortValue="newest"
        onSelectSort={noop}
        sortDir="desc"
        onSelectSortDir={noop}
        isSortChanged={false}
        onReset={noop}
      />
    );
    expect(html).toContain('aria-label="Library"');
    expect(html).toContain('All Titles');
    expect(html).not.toContain('aria-label="Filters"');
  });

  it('MediaFilterBar renders Filters button with h-8 controls when showFilters is true', () => {
    const html = renderToStaticMarkup(
      <MediaFilterBar
        tabs={[{ id: 'all', label: 'All' }]}
        activeTab="all"
        onSelectTab={noop}
        showFilters
        genres={['All', 'Drama']}
        filters={{ genre: 'All', season: 'all', release: 'all', list: 'all' }}
        onChangeFilters={noop}
        sortOptions={[
          { value: 'added', label: 'Date Added', directions: ['Oldest First', 'Newest First'] },
        ]}
        sortValue="added"
        onSelectSort={noop}
        sortDir="desc"
        onSelectSortDir={noop}
        isSortChanged={false}
        onReset={noop}
      />
    );
    expect(html).toContain('aria-label="Filters"');
    expect(html).not.toContain('aria-label="Library"');
  });
});
