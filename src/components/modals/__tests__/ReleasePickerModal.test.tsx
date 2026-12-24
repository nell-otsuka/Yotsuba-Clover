import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ReleasePickerModal } from '../ReleasePickerModal';

const noop = () => {};

describe('ReleasePickerModal and ArtworkPickerModal polish', () => {
  it('excludes Season 0 from downloadable seasons and uses unified close button styling', () => {
    const item = createItem({
      format: 'tv',
      libraryStatus: 'ready',
      episodes: [
        {
          season: 0,
          number: 1,
          title: 'OVA Special',
          overview: '',
          durationMin: 24,
          airDate: '2024-01-01',
          still: '',
          downloaded: false,
          watched: false,
        },
        {
          season: 1,
          number: 1,
          title: 'Episode 1',
          overview: '',
          durationMin: 24,
          airDate: '2024-01-08',
          still: '',
          downloaded: true,
          watched: false,
        },
        {
          season: 2,
          number: 1,
          title: 'Episode 1',
          overview: '',
          durationMin: 24,
          airDate: '2025-01-08',
          still: '',
          downloaded: false,
          watched: false,
        },
      ],
    });

    const html = renderToStaticMarkup(
      <ReleasePickerModal
        request={{ item }}
        downloads={[]}
        freeGB={120}
        onClose={noop}
        onPick={noop}
      />
    );

    expect(html).toContain('aria-label="Season"');
    expect(html).toContain('Season 2');
    expect(html).not.toContain('Season 0');
    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-label="Close"[^>]*h-9 w-9[^>]*rounded-xl/);
  });

  it('keeps scrollbar gutter stability and role="alert" on ArtworkPickerModal errors', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/components/modals/ArtworkPickerModal.tsx'),
      'utf8'
    );
    expect(src).toContain('overflow-y-auto [scrollbar-gutter:stable]');
    expect(src).toContain('role="alert"');
    expect(src).toContain('h-9 w-9');
    expect(src).toContain('type="button"');
  });
});
