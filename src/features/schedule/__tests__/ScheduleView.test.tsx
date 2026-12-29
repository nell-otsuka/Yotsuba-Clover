import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ScheduleEvent } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ScheduleView } from '../ScheduleView';

const makeEvent = (id: string, title: string, airDate: string): ScheduleEvent => ({
  id,
  mediaId: `m-${id}`,
  title,
  subtitle: 'Episode 1',
  source: 'sonarr',
  category: 'anime',
  airDate,
  poster: '',
  monitored: false,
});

function renderSchedule(props: Partial<ComponentProps<typeof ScheduleView>>) {
  const onOpenItem = vi.fn();
  render(
    <ScheduleView
      onSelectCollection={vi.fn()} events={[]} allItems={[]} state="ready" onRetry={vi.fn()} onOpenItem={onOpenItem}
      {...props}
    />
  );
  return { onOpenItem };
}

describe('ScheduleView', () => {
  it('sorts by date and puts what has no date last', () => {
    renderSchedule({
      events: [
        makeEvent('late', 'Later Release', '2026-12-30T10:00:00Z'),
        makeEvent('invalid', 'Unknown Date', 'not-a-date'),
        makeEvent('early', 'Earliest Release', '2026-12-24T08:00:00Z'),
        makeEvent('mid', 'Middle Release', '2026-12-26T15:00:00Z'),
      ],
    });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Earliest Release',
      'Middle Release',
      'Later Release',
      'Unknown Date',
    ]);
  });

  it('says what is installed, also before it airs', () => {
    renderSchedule({ events: [{ ...makeEvent('a', 'Paper Fox', '2099-01-01T10:00:00Z'), isInstalled: true }] });
    expect(screen.getByText('Installed')).toBeInTheDocument();
    expect(screen.queryByText(/^In /)).not.toBeInTheDocument();
  });

  it('downloads what comes next by itself, for each title on its own', async () => {
    const toggle = vi.fn();
    const automatic = { isKnown: true, isOn: ({ entryId }: { entryId?: number }) => entryId === 7, isChanging: () => false, toggle };
    const release = (id: number, change: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
      ...makeEvent(`e${id}`, `Show ${id}`, '2099-01-01T10:00:00Z'), mediaId: `al-${id}`, tmdbId: 5, source: 'anilist', ...change,
    });
    const events = [release(7), release(8), release(9, { isInstalled: true }), release(10, { tmdbId: 0 })];
    renderSchedule({ events, automatic });
    const buttons = screen.getAllByRole('button', { name: /Automatically$/ });
    expect(buttons.map((button) => [button.getAttribute('aria-label'), button.getAttribute('aria-pressed')])).toEqual([
      ['Download Show 7 Automatically', 'true'], ['Download Show 8 Automatically', 'false'],
    ]);
    await userEvent.click(buttons[1]);
    expect(toggle).toHaveBeenCalledWith(expect.objectContaining({ entryId: 8, tmdbId: 5, format: 'anime-series', title: 'Show 8' }));
  });

  it('opens a title of the library, and offers nothing for one that is not in it', async () => {
    const known = createItem({ id: 'm-known', title: 'Known Show' });
    const { onOpenItem } = renderSchedule({
      events: [
        makeEvent('known', 'Known Show', '2026-12-24'),
        makeEvent('other', 'Other Show', '2026-12-25'),
      ],
      allItems: [known],
    });
    expect(screen.getByText('Other Show').closest('button')).toBeNull();
    expect(screen.queryByText(/Track/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Known Show/ }));
    expect(onOpenItem).toHaveBeenCalledExactlyOnceWith(known);
  });
});
