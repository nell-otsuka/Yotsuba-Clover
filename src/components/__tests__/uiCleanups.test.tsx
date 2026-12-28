import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScheduleView } from '../../features/schedule/ScheduleView';
import { createItem } from '../../utils/__tests__/fixtures';
import { ModalShell } from '../modals/ModalShell';
import { MediaMetaBar } from '../ui/MediaMetaBar';

const noop = () => {};

describe('UI cleanups', () => {
  it('MediaMetaBar omits 0.0 ratings and zero episode counts', () => {
    const html = renderToStaticMarkup(
      <MediaMetaBar item={createItem({ year: '2025', rating: 0, episodesCount: 0 })} />
    );
    expect(html).toContain('2025');
    expect(html).not.toContain('0.0');
    expect(html).not.toContain('Episodes');
    expect(html).not.toContain('>0<');
  });

  it('ScheduleView omits the fake Track/Tracking button', () => {
    const html = renderToStaticMarkup(
      <ScheduleView
        onSelectCollection={() => {}}
        state="ready"
        onRetry={noop}
        events={[
          {
            id: 'ev-1',
            mediaId: 'm-1',
            title: 'Frieren',
            subtitle: 'Episode 1',
            source: 'Sonarr',
            category: 'anime',
            airDate: '2026-12-24',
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
        onSelectCollection={() => {}}
        state="ready"
        onRetry={noop}
        events={[
          {
            id: 'ev-1',
            mediaId: 'm-1',
            title: 'Frieren',
            subtitle: 'Episode 1',
            source: 'Sonarr',
            category: 'anime',
            airDate: '2026-12-24',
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
    const { rerender } = render(
      <ModalShell mounted={false} closing={false} onClose={noop} ariaLabel="Hidden modal">
        <div>Hidden</div>
      </ModalShell>
    );
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();

    rerender(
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
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm action' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('Body');
  });
});
