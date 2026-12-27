import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecommendedRelease } from '../RecommendedRelease';
import { ReleaseRow } from '../ReleaseRow';
import { listChoices } from '../../../utils/releaseChoices';
import { createRelease } from '../../../utils/__tests__/fixtures';

const noop = () => {};
const [sample] = listChoices([createRelease({ title: '[Group] Sample Movie (1080p)' })], {
  season: null,
  wanted: null,
  isEverything: false,
  freeGB: null,
});

describe('ReleaseRow and RecommendedRelease action labels', () => {
  it('labels row action Download when not replacing an installed target', () => {
    const html = renderToStaticMarkup(
      <ReleaseRow
        choice={sample}
        season={null}
        needsSubtitles={false}
        isDownloading={false}
        isReplacing={false}
        onPick={noop}
      />
    );
    expect(html).toContain('aria-label="Download [Group] Sample Movie (1080p)"');
    expect(html).toContain('>Download<');
    expect(html).not.toContain('>Replace<');
  });

  it('labels row action Replace when replacing an installed target', () => {
    const html = renderToStaticMarkup(
      <ReleaseRow
        choice={sample}
        season={null}
        needsSubtitles={false}
        isDownloading={false}
        isReplacing={true}
        onPick={noop}
      />
    );
    expect(html).toContain('aria-label="Replace [Group] Sample Movie (1080p)"');
    expect(html).toContain('>Replace<');
    expect(html).not.toContain('>Download<');
  });

  it('shows Downloading or Replacing while active', () => {
    const downloadingHtml = renderToStaticMarkup(
      <ReleaseRow
        choice={sample}
        season={null}
        needsSubtitles={false}
        isDownloading={true}
        isReplacing={false}
        onPick={noop}
      />
    );
    expect(downloadingHtml).toContain('>Downloading<');

    const replacingHtml = renderToStaticMarkup(
      <ReleaseRow
        choice={sample}
        season={null}
        needsSubtitles={false}
        isDownloading={true}
        isReplacing={true}
        onPick={noop}
      />
    );
    expect(replacingHtml).toContain('>Replacing<');
  });

  it('forwards isReplacing in RecommendedRelease', () => {
    const html = renderToStaticMarkup(
      <RecommendedRelease
        choice={sample}
        season={1}
        needsSubtitles={true}
        isDownloading={false}
        isReplacing={true}
        note={null}
        reason=""
        onPick={noop}
      />
    );
    expect(html).toContain('Best Choice');
    expect(html).toContain('aria-label="Replace [Group] Sample Movie (1080p)"');
    expect(html).toContain('>Replace<');
  });
});
