import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DownloadEpisode } from '../../../types';
import { createDownload } from '../../../utils/__tests__/fixtures';
import { DownloadCard } from '../DownloadCard';
import { EpisodeProgressList } from '../EpisodeProgressList';

const listEpisodes = (...progress: number[]): DownloadEpisode[] =>
  progress.map((progressPct, index) => ({ number: index + 1, progressPct }));

function renderCard(...progress: number[]) {
  render(<DownloadCard download={createDownload({ progressPct: 50, episodes: listEpisodes(...progress) })} />);
  return userEvent.setup();
}

describe('EpisodeProgressList', () => {
  it('shows nothing for no episode or a single one', () => {
    const { container, rerender } = render(<EpisodeProgressList episodes={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<EpisodeProgressList episodes={listEpisodes(45)} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('DownloadCard episode details', () => {
  it('has no details for a single episode', () => {
    renderCard(65);
    expect(screen.queryByRole('button', { name: /Details/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Ep 1')).not.toBeInTheDocument();
  });

  it('opens and closes the progress of every episode', async () => {
    const user = renderCard(100, 60, 20, 20);
    expect(screen.getByText('1 of 4 episodes complete')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Show Details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Hide Details');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('list');
    expect(toggle).toHaveAttribute('aria-controls', list.id);
    expect(within(list).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Ep 1100%',
      'Ep 260%',
      'Ep 320%',
      'Ep 420%',
    ]);

    await user.click(toggle);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows only the episode count when none is complete', () => {
    renderCard(30, 20);
    expect(screen.getByText('2 episodes')).toBeInTheDocument();
    expect(screen.queryByText(/complete/)).not.toBeInTheDocument();
  });

  it('labels counted season-0 downloads with AniList Episode numbers', () => {
    const joined = { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } };
    render(
      <DownloadCard
        download={createDownload({
          title: 'Special Card',
          season: 0,
          episodes: [{ number: 42 }],
          missing: [43],
          joined,
        })}
      />
    );
    expect(screen.getByRole('article', { name: 'Special Card, Episode 1' })).toBeInTheDocument();
    expect(screen.getByText('Episode 2 was not in the release')).toBeInTheDocument();
    expect(screen.queryByText(/Special 42/)).not.toBeInTheDocument();
  });
});
