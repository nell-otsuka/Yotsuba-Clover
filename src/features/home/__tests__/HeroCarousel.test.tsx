import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroCarousel } from '../HeroCarousel';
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
});
