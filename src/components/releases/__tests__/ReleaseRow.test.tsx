import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecommendedRelease } from '../RecommendedRelease';
import { ReleaseRow } from '../ReleaseRow';
import { createRelease } from '../../../utils/__tests__/fixtures';

const noop = () => {};
const sampleRelease = createRelease({ title: '[Group] Sample Movie (1080p)' });

describe('ReleaseRow and RecommendedRelease action labels', () => {
  it('labels row action Download when not replacing an installed target', () => {
    const html = renderToStaticMarkup(
      <ReleaseRow
        release={sampleRelease}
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
        release={sampleRelease}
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
        release={sampleRelease}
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
        release={sampleRelease}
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
        release={sampleRelease}
        isSearching={false}
        season={1}
        needsSubtitles={true}
        isDownloading={false}
        isReplacing={true}
        note={null}
        onPick={noop}
      />
    );
    expect(html).toContain('Best Choice');
    expect(html).toContain('aria-label="Replace [Group] Sample Movie (1080p)"');
    expect(html).toContain('>Replace<');
  });
});
