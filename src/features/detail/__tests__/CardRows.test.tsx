import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RelatedRow } from '../../../components/media/MoreLikeThis';
import type { EpisodeItem } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';
import { groupEpisodesBySeason } from '../../../utils/seasons';
import { DetailEpisodesArea } from '../DetailEpisodesArea';
import type { DetailSeasonContext } from '../detailHelpers';

const episode = (season: number, number: number, title: string): EpisodeItem => ({
  season, number, title, overview: '', durationMin: 24, airDate: '2026-01-01', still: '', downloaded: true, watched: false,
});

function renderEpisodes(entryId?: number) {
  const episodes = [episode(1, 1, 'Paper'), episode(0, 1, 'Picnic')];
  const item = createItem({ id: 'al-1', entryId, episodes });
  const seasonGroups = groupEpisodesBySeason(episodes);
  const context = {
    seasonGroups, activeSeason: 1, isDivided: false, isLoading: false, isMovie: false, hasCards: false, showsAll: false,
  } as unknown as DetailSeasonContext;
  const none = vi.fn();
  render(
    <DetailEpisodesArea
      item={item} context={context} isAdmin={false} onOpenSeason={none} onWatchEpisode={none}
      onSetReleaseOrder={none} onMark={none} onOpenReleases={none}
    />
  );
}

describe('the page of a card', () => {
  it('has its specials in a row of their own', () => {
    renderEpisodes(1);
    const specials = screen.getByRole('heading', { name: /Specials/ }).closest('section')!;
    expect(within(specials).getByText(/Picnic/)).toBeInTheDocument();
    expect(within(specials).queryByText(/Paper/)).toBeNull();
  });

  it('leaves the specials of a series in its season menu', () => {
    renderEpisodes();
    expect(screen.queryByRole('heading', { name: /Specials/ })).toBeNull();
  });

  it('names how every related title belongs to it, and has no empty row', () => {
    const sequel = createItem({ id: 'al-2', entryId: 2, title: 'Paper Fox Again', libraryStatus: 'discover' });
    const item = createItem({ id: 'al-1', entryId: 1, related: [{ relation: 'SEQUEL', item: sequel }] });
    const actions = { onOpenItem: vi.fn(), onWatchItem: vi.fn() };
    const { rerender, container } = render(<RelatedRow item={item} allItems={[item]} {...actions} />);
    expect(screen.getByText('Paper Fox Again')).toBeInTheDocument();
    expect(screen.getByText(/Sequel/)).toBeInTheDocument();
    rerender(<RelatedRow item={{ ...item, related: [] }} allItems={[item]} {...actions} />);
    expect(container).toBeEmptyDOMElement();
  });
});
