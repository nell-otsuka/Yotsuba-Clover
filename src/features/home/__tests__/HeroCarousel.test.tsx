import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { HeroCarousel } from '../HeroCarousel';

const noop = () => {};

const renderHero = (patch: Parameters<typeof createItem>[0]) =>
  renderToStaticMarkup(
    <HeroCarousel
      slides={[createItem(patch)]}
      activeIndex={0}
      bannerRotationSec={8}
      onSelect={noop}
      onWatch={noop}
      onOpen={noop}
    />
  );

describe('HeroCarousel', () => {
  it('offers to watch only what can be played, and never to download', () => {
    expect(renderHero({ resumeEpisode: 4 })).toContain('Watch Episode 4');
    for (const patch of [
      { watched: true },
      { nextMissing: { season: 1, episode: 7 } },
      { libraryStatus: 'saved' as const },
    ]) {
      const html = renderHero(patch);
      expect(html).toContain('Details');
      expect(html).not.toMatch(/Watch|Rewatch|Pick Release|Not Installed/);
    }
  });
});
