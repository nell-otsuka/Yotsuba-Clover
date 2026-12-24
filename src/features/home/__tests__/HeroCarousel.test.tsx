import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroCarousel } from '../HeroCarousel';
import { isKeyboardFocusTarget, placeSlides, settleSwipe } from '../heroCarouselState';
import { createItem } from '../../../utils/__tests__/fixtures';

const noop = () => {};

function renderHero(itemPatch: Parameters<typeof createItem>[0], isAdmin = true) {
  return renderToStaticMarkup(
    <HeroCarousel
      slides={[createItem(itemPatch)]}
      activeIndex={0}
      bannerRotationSec={0}
      isAdmin={isAdmin}
      onSelect={noop}
      onWatch={noop}
      onOpen={noop}
      onOpenReleases={noop}
    />
  );
}

describe('HeroCarousel upcoming title actions', () => {
  it('hides Pick Release on unreleased Upcoming titles', () => {
    const html = renderHero({ libraryStatus: 'saved', releaseStatus: 'Upcoming' });
    expect(html).not.toContain('Pick Release');
    expect(html).not.toContain('>Download<');
    expect(html).toContain('Details');
  });

  it('shows a single Pick Release action on Releasing, Released, and Finished titles', () => {
    for (const releaseStatus of ['Releasing', 'Released', 'Finished']) {
      const html = renderHero({ libraryStatus: 'discover', releaseStatus });
      expect(html).toContain('Pick Release');
      expect(html).not.toContain('>Download<');
    }
  });

  it('keeps Watch CTA on installed Upcoming titles', () => {
    const html = renderHero({ libraryStatus: 'ready', releaseStatus: 'Upcoming' });
    expect(html).toContain('Watch Now');
  });

  it('omits literal 0 when episodesCount is 0', () => {
    const html = renderHero({ episodesCount: 0, rating: 0 });
    expect(html).not.toContain('Episodes');
    expect(html).not.toContain('>0<');
  });
});

describe('heroCarouselState', () => {
  it('changes the slide after a long drag or a flick, and goes back otherwise', () => {
    expect(settleSwipe(-150, 0, 390)).toBe(1);
    expect(settleSwipe(150, 0, 390)).toBe(-1);
    expect(settleSwipe(-60, 0, 390)).toBe(0);
    expect(settleSwipe(-60, -0.8, 390)).toBe(1);
    // Pulled far, then flicked back before lifting
    expect(settleSwipe(-200, 0.8, 390)).toBe(0);
    expect(settleSwipe(0, 0, 390)).toBe(0);
  });

  it('keeps a slide ready on each side, and the chosen one on the side it comes from', () => {
    expect(placeSlides(0, 6, null)).toEqual([
      { index: 0, side: 0 },
      { index: 1, side: 1 },
      { index: 5, side: -1 },
    ]);
    expect(placeSlides(0, 6, { target: 4, dir: 1 })).toEqual([
      { index: 0, side: 0 },
      { index: 4, side: 1 },
      { index: 5, side: -1 },
    ]);
    expect(placeSlides(0, 2, { target: 1, dir: -1 })).toEqual([
      { index: 0, side: 0 },
      { index: 1, side: -1 },
    ]);
    expect(placeSlides(0, 1, null)).toEqual([{ index: 0, side: 0 }]);
  });

  it('returns false for non-Element targets in isKeyboardFocusTarget', () => {
    expect(isKeyboardFocusTarget(null)).toBe(false);
    expect(isKeyboardFocusTarget({})).toBe(false);
  });
});
