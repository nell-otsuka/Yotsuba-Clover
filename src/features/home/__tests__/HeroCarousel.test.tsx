import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { HeroCarousel } from '../HeroCarousel';

function renderHero(patch: Parameters<typeof createItem>[0]) {
  const item = createItem(patch);
  const onWatch = vi.fn();
  const onOpen = vi.fn();
  render(
    <HeroCarousel
      slides={[item]} activeIndex={0} bannerRotationSec={8} onSelect={vi.fn()} onWatch={onWatch} onOpen={onOpen}
    />
  );
  return { item, onWatch, onOpen, user: userEvent.setup() };
}

describe('HeroCarousel', () => {
  it('watches what can be played', async () => {
    const { item, onWatch, user } = renderHero({ resumeEpisode: 4 });
    await user.click(screen.getByRole('button', { name: 'Watch Episode 4' }));
    expect(onWatch).toHaveBeenCalledExactlyOnceWith(item);
  });

  it.each([
    ['was watched', { watched: true }],
    ['waits for its next episode', { nextMissing: { season: 1, episode: 7 } }],
    ['is not installed', { libraryStatus: 'saved' as const }],
  ])('only opens a title that %s', async (_name, patch) => {
    const { item, onOpen, user } = renderHero(patch);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Details']);
    expect(screen.queryByText('Not Installed')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(item);
  });

  it('renders slide navigation dots with active indicator', () => {
    const first = createItem({ id: 'a', title: 'First Show' });
    const second = createItem({ id: 'b', title: 'Second Show' });
    render(
      <HeroCarousel
        slides={[first, second]}
        activeIndex={0}
        bannerRotationSec={0}
        onSelect={vi.fn()}
        onWatch={vi.fn()}
        onOpen={vi.fn()}
      />
    );
    const firstDot = screen.getByRole('button', { name: 'Show First Show' });
    const secondDot = screen.getByRole('button', { name: 'Show Second Show' });
    expect(firstDot).toHaveAttribute('aria-current', 'true');
    expect(secondDot).toHaveAttribute('aria-current', 'false');
    expect(firstDot.className).not.toContain('min-w-7');
    expect(firstDot.className).not.toContain('pointer-coarse:min-w-11');
  });
});
