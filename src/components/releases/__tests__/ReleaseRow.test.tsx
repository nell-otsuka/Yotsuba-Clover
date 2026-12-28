import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createRelease } from '../../../utils/__tests__/fixtures';
import { listChoices } from '../../../utils/releaseChoices';
import { RecommendedRelease } from '../RecommendedRelease';
import { ReleaseRow } from '../ReleaseRow';

const title = '[Group] Sample Movie (1080p)';
const [sample] = listChoices([createRelease({ title })], {
  season: null,
  wanted: null,
  isEverything: false,
  freeGB: null,
});

function renderRow(props: Partial<ComponentProps<typeof ReleaseRow>> = {}) {
  const onPick = vi.fn();
  render(
    <ReleaseRow
      choice={sample} season={null} needsSubtitles={false} isDownloading={false} onPick={onPick} {...props}
    />
  );
  return { user: userEvent.setup(), onPick };
}

describe('ReleaseRow', () => {
  it.each([
    ['Download', false],
    ['Replace', true],
  ])('picks the release with %s', async (label, isReplacing) => {
    const { user, onPick } = renderRow({ isReplacing });
    const button = screen.getByRole('button', { name: `${label} ${title}` });
    expect(button).toHaveTextContent(label);
    await user.click(button);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(sample);
  });

  it.each([
    ['Downloading', false],
    ['Replacing', true],
  ])('says %s and cannot be picked twice', async (label, isReplacing) => {
    const { user, onPick } = renderRow({ isReplacing, isDownloading: true });
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent(label);
    await user.click(button);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('RecommendedRelease', () => {
  it('replaces with the best choice', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(
      <RecommendedRelease
        choice={sample} season={1} needsSubtitles isDownloading={false} isReplacing note={null} reason=""
        onPick={onPick}
      />
    );
    expect(screen.getByText('Best Choice')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Replace ${title}` }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(sample);
  });
});
