import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DownloadCard } from '../DownloadCard';
import { EpisodeProgressList } from '../EpisodeProgressList';
import { createDownload } from '../../../utils/__tests__/fixtures';

describe('EpisodeProgressList', () => {
  it('omits output when there are zero or one episodes', () => {
    expect(renderToStaticMarkup(<EpisodeProgressList episodes={[]} />)).toBe('');
    expect(
      renderToStaticMarkup(<EpisodeProgressList episodes={[{ number: 1, progressPct: 45 }]} />)
    ).toBe('');
  });

  it('renders the episode grid with the provided id for multiple episodes', () => {
    const html = renderToStaticMarkup(
      <EpisodeProgressList
        id="ep-grid"
        episodes={[
          { number: 1, progressPct: 100 },
          { number: 2, progressPct: 40 },
        ]}
      />
    );
    expect(html).toContain('id="ep-grid"');
    expect(html).toContain('Ep 1');
    expect(html).toContain('100%');
    expect(html).toContain('Ep 2');
    expect(html).toContain('40%');
  });
});

describe('DownloadCard episode details', () => {
  it('omits the episode toggle and sub-list for single-episode downloads', () => {
    const html = renderToStaticMarkup(
      <DownloadCard
        download={createDownload({
          progressPct: 65,
          episodes: [{ number: 1, progressPct: 65 }],
        })}
      />
    );
    expect(html).not.toContain('Show Details');
    expect(html).not.toContain('Hide details');
    expect(html).not.toContain('aria-expanded');
    expect(html).not.toContain('Ep 1');
  });

  it('collapses multi-episode progress by default with summary and aria attributes', () => {
    const html = renderToStaticMarkup(
      <DownloadCard
        download={createDownload({
          progressPct: 50,
          episodes: [
            { number: 1, progressPct: 100 },
            { number: 2, progressPct: 60 },
            { number: 3, progressPct: 20 },
            { number: 4, progressPct: 20 },
          ],
        })}
      />
    );
    expect(html).toContain('1 of 4 episodes complete');
    expect(html).toContain('Show Details');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/aria-controls="[^"]+"/);
    expect(html).not.toContain('Hide details');
    expect(html).not.toContain('Ep 1');
  });

  it('shows only the episode count when zero episodes are complete', () => {
    const html = renderToStaticMarkup(
      <DownloadCard
        download={createDownload({
          progressPct: 25,
          episodes: [
            { number: 1, progressPct: 30 },
            { number: 2, progressPct: 20 },
          ],
        })}
      />
    );
    expect(html).toContain('2 episodes');
    expect(html).not.toContain('complete');
    expect(html).toContain('Show Details');
  });
});
