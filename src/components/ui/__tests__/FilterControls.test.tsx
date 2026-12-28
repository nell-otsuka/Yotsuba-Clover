import type { ComponentProps } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedFilter } from '../FilterButton';
import { MediaFilterBar } from '../MediaFilterBar';
import { SeasonFilter } from '../SeasonFilter';

describe('SegmentedFilter', () => {
  it('shows the one chosen option, the normal one too, and picks another', async () => {
    const onChange = vi.fn();
    const filter = (value: string) => (
      <SegmentedFilter
        label="Status"
        options={[
          { value: 'all', label: 'Any' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'releasing', label: 'Releasing' },
        ]}
        value={value}
        onChange={onChange}
      />
    );
    const { rerender } = render(filter('all'));
    const group = within(screen.getByRole('group', { name: 'Status' }));
    const chosen = () => group.getAllByRole('button', { pressed: true }).map((b) => b.textContent);
    expect(chosen()).toEqual(['Any']);
    await userEvent.click(group.getByRole('button', { name: 'Releasing' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('releasing');
    rerender(filter('releasing'));
    expect(chosen()).toEqual(['Releasing']);
  });
});

describe('SeasonFilter', () => {
  it('picks a year and a season, each in its own menu', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<SeasonFilter value="all" onChange={onChange} firstYear={2020} />);
    const year = screen.getByRole('button', { name: 'Release Year' });
    const season = screen.getByRole('button', { name: 'Release Season' });
    expect(year).toHaveTextContent('Any Year');
    expect(season).toHaveTextContent('Any Season');

    await user.click(year);
    await user.click(screen.getByRole('option', { name: '2021' }));
    expect(onChange).toHaveBeenLastCalledWith('2021');
    rerender(<SeasonFilter value="2021" onChange={onChange} firstYear={2020} />);
    await user.click(season);
    await user.click(screen.getByRole('option', { name: 'Spring' }));
    expect(onChange).toHaveBeenLastCalledWith('2021-spring');
  });
});

describe('MediaFilterBar', () => {
  function renderBar(props: Partial<ComponentProps<typeof MediaFilterBar<string, string>>>) {
    const onChangeFilters = vi.fn();
    render(
      <MediaFilterBar
        tabControl={{ tabs: [{ id: 'all', label: 'All' }], activeTab: 'all', onSelectTab: vi.fn() }}
        genres={['All', 'Drama']}
        filters={{ genre: 'All', season: 'all', release: 'all', list: 'all' }}
        onChangeFilters={onChangeFilters}
        sortControl={{
          options: [{ value: 'added', label: 'Date Added' }],
          value: 'added',
          onSelect: vi.fn(),
          dir: 'desc',
          onSelectDir: vi.fn(),
          isChanged: false,
        }}
        onReset={vi.fn()}
        {...props}
      />
    );
    return { user: userEvent.setup(), onChangeFilters };
  }

  it('has only a Library menu where the other filters do not work', async () => {
    const onSelect = vi.fn();
    const { user } = renderBar({ filterConfig: { show: false }, libraryControl: { value: 'all', onSelect } });
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    const library = screen.getByRole('button', { name: 'Library' });
    expect(library).toHaveTextContent('All Titles');
    await user.click(library);
    await user.click(screen.getByRole('option', { name: 'In Library' }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('in-library');
  });

  it('keeps every filter behind one button and closes it on Escape', async () => {
    const { user, onChangeFilters } = renderBar({ filterConfig: { show: true } });
    expect(screen.queryByRole('button', { name: 'Library' })).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: 'Filters' });
    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'Filters' });
    await user.click(within(panel).getByRole('button', { name: 'Upcoming' }));
    expect(onChangeFilters).toHaveBeenCalledExactlyOnceWith({ release: 'upcoming' });
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await waitFor(() => expect(panel).not.toBeInTheDocument());
  });
});
