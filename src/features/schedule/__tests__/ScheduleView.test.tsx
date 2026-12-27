import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScheduleEvent } from '../../../types';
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
  monitored: true,
});

describe('ScheduleView', () => {
  it('sorts events chronologically by airDate and places invalid dates last', () => {
    const events: ScheduleEvent[] = [
      makeEvent('late', 'Later Release', '2026-12-30T10:00:00Z'),
      makeEvent('invalid', 'Unknown Date', 'not-a-date'),
      makeEvent('early', 'Earliest Release', '2026-12-24T08:00:00Z'),
      makeEvent('mid', 'Middle Release', '2026-12-26T15:00:00Z'),
    ];

    const html = renderToStaticMarkup(
      <ScheduleView
        onSelectCollection={() => {}}
        events={events}
        allItems={[]}
        state="ready"
        onRetry={() => {}}
        onOpenItem={() => {}}
      />
    );

    const earlyIdx = html.indexOf('Earliest Release');
    const midIdx = html.indexOf('Middle Release');
    const lateIdx = html.indexOf('Later Release');
    const invalidIdx = html.indexOf('Unknown Date');

    expect(earlyIdx).toBeGreaterThan(-1);
    expect(earlyIdx).toBeLessThan(midIdx);
    expect(midIdx).toBeLessThan(lateIdx);
    expect(lateIdx).toBeLessThan(invalidIdx);
  });
});
