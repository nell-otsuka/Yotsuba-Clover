import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroCarousel } from '../../features/home/HeroCarousel';
import { ScheduleView } from '../../features/schedule/ScheduleView';
import { createItem } from '../../utils/__tests__/fixtures';
import { ModalShell } from '../modals/ModalShell';
import { MediaMetaBar } from '../ui/MediaMetaBar';

const noop = () => {};

describe('UI cleanups', () => {
  it('HeroCarousel shows a single Pick Release button and hides it on Upcoming titles', () => {
    const released = createItem({
      libraryStatus: 'discover',
      releaseStatus: 'Released',
      rating: 0,
      episodesCount: 0,
    });
    const html = renderToStaticMarkup(
      <HeroCarousel
        slides={[released]}
        activeIndex={0}
        bannerRotationSec={0}
        isAdmin={true}
        onPrev={noop}
        onNext={noop}
        onWatch={noop}
        onOpen={noop}
        onOpenReleases={noop}
      />
    );
    expect(html).toContain('Pick Release');
    expect(html.match(/Pick Release/g)?.length).toBe(1);
    expect(html).not.toContain('>Download<');
    expect(html).not.toContain('lucide-star');
    expect(html).not.toContain('>0.0<');
    expect(html).not.toContain('Episodes');

    const upcoming = createItem({
      libraryStatus: 'discover',
      releaseStatus: 'Upcoming',
    });
    const upcomingHtml = renderToStaticMarkup(
      <HeroCarousel
        slides={[upcoming]}
        activeIndex={0}
        bannerRotationSec={0}
        isAdmin={true}
        onPrev={noop}
        onNext={noop}
        onWatch={noop}
        onOpen={noop}
        onOpenReleases={noop}
      />
    );
    expect(upcomingHtml).not.toContain('Pick Release');
  });

  it('MediaMetaBar omits 0.0 ratings and zero episode counts', () => {
    const html = renderToStaticMarkup(
      <MediaMetaBar year="2025" rating={0} episodesCount={0} />
    );
    expect(html).toContain('2025');
    expect(html).not.toContain('0.0');
    expect(html).not.toContain('Episodes');
    expect(html).not.toContain('>0<');
  });

  it('ScheduleView omits the fake Track/Tracking button', () => {
    const html = renderToStaticMarkup(
      <ScheduleView
        events={[
          {
            id: 'ev-1',
            mediaId: 'm-1',
            title: 'Frieren',
            subtitle: 'Episode 1',
            source: 'Sonarr',
            category: 'anime',
            airDate: '2026-12-24',
            countdown: 'Tomorrow',
            poster: '',
            monitored: false,
          },
        ]}
        allItems={[]}
        onOpenItem={noop}
      />
    );
    expect(html).toContain('Frieren');
    expect(html).not.toContain('Track');
    expect(html).not.toContain('Tracking');
    expect(html).not.toContain('role="button"');
    expect(html).not.toContain('hover:underline');

    const linkedHtml = renderToStaticMarkup(
      <ScheduleView
        events={[
          {
            id: 'ev-1',
            mediaId: 'm-1',
            title: 'Frieren',
            subtitle: 'Episode 1',
            source: 'Sonarr',
            category: 'anime',
            airDate: '2026-12-24',
            countdown: 'Tomorrow',
            poster: '',
            monitored: false,
          },
        ]}
        allItems={[createItem({ id: 'm-1', title: 'Frieren' })]}
        onOpenItem={noop}
      />
    );
    expect(linkedHtml).toContain('<button type="button"');
    expect(linkedHtml).toContain('group-hover:underline');
    expect(linkedHtml).not.toContain('role="button"');
  });

  it('ModalShell renders an accessible modal dialog container', () => {
    const closedHtml = renderToStaticMarkup(
      <ModalShell mounted={false} closing={false} onClose={noop} ariaLabel="Hidden modal">
        <div>Hidden</div>
      </ModalShell>
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToStaticMarkup(
      <ModalShell
        mounted={true}
        closing={false}
        onClose={noop}
        role="alertdialog"
        ariaLabel="Confirm action"
      >
        <div>Body</div>
      </ModalShell>
    );
    expect(openHtml).toContain('role="alertdialog"');
    expect(openHtml).toContain('aria-modal="true"');
    expect(openHtml).toContain('aria-label="Confirm action"');
    expect(openHtml).toContain('Body');
  });
});
