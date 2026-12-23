import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroCarousel } from '../HeroCarousel';
import { isKeyboardFocusTarget, nextSlideTransition } from '../heroCarouselState';
import { createItem } from '../../../utils/__tests__/fixtures';

const noop = () => {};

function renderHero(itemPatch: Parameters<typeof createItem>[0], isAdmin = true) {
  return renderToStaticMarkup(
    <HeroCarousel
      slides={[createItem(itemPatch)]}
      activeIndex={0}
      bannerRotationSec={0}
      isAdmin={isAdmin}
      onPrev={noop}
      onNext={noop}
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
  it('preserves seq and clears previous when slide list updates but active slide ID stays the same', () => {
    const initial = {
      slideKey: 'a,b',
      activeId: 'b',
      current: 1,
      previous: 0,
      dir: 1 as const,
      seq: 2,
    };
    const next = nextSlideTransition(initial, {
      slideKey: 'b,c,d',
      safeIndex: 0,
      activeId: 'b',
      dir: 1,
    });
    expect(next).toEqual({
      slideKey: 'b,c,d',
      activeId: 'b',
      current: 0,
      previous: null,
      dir: 1,
      seq: 2,
    });
  });

  it('increments seq without animating sideways when active slide ID changes due to list replacement', () => {
    const initial = {
      slideKey: 'a,b',
      activeId: 'a',
      current: 0,
      previous: null,
      dir: 1 as const,
      seq: 1,
    };
    const next = nextSlideTransition(initial, {
      slideKey: 'x,y',
      safeIndex: 0,
      activeId: 'x',
      dir: -1,
    });
    expect(next).toEqual({
      slideKey: 'x,y',
      activeId: 'x',
      current: 0,
      previous: null,
      dir: 1,
      seq: 2,
    });
  });

  it('transitions with direction and previous index when navigating within the same slide list', () => {
    const initial = {
      slideKey: 'a,b,c',
      activeId: 'a',
      current: 0,
      previous: null,
      dir: 1 as const,
      seq: 0,
    };
    const next = nextSlideTransition(initial, {
      slideKey: 'a,b,c',
      safeIndex: 2,
      activeId: 'c',
      dir: -1,
    });
    expect(next).toEqual({
      slideKey: 'a,b,c',
      activeId: 'c',
      current: 2,
      previous: 0,
      dir: -1,
      seq: 1,
    });
  });

  it('returns false for non-Element targets in isKeyboardFocusTarget', () => {
    expect(isKeyboardFocusTarget(null)).toBe(false);
    expect(isKeyboardFocusTarget({})).toBe(false);
  });
});
