import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AniListMedia } from '../../../api/anilistApi';
import { AniListSearch } from '../AniListSearch';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMedia(id: number, title: string): AniListMedia {
  return {
    id,
    format: 'TV',
    episodes: 12,
    year: 2024,
    title: { english: title, romaji: title, native: null },
    cover: null,
  };
}

function submitSearch(query: string) {
  const input = screen.getByRole('textbox', { name: 'Search AniList' });
  fireEvent.change(input, { target: { value: query } });
  fireEvent.submit(input.closest('form')!);
}

describe('AniListSearch', () => {
  it('ignores out-of-order responses and errors from superseded searches', async () => {
    const first = deferred<AniListMedia[]>();
    const second = deferred<AniListMedia[]>();
    const onSearch = vi
      .fn<(q: string) => Promise<AniListMedia[]>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(
      <AniListSearch initialQuery="First" onSearch={onSearch} onPick={vi.fn()} onBack={vi.fn()} />
    );

    submitSearch('Second');
    await act(async () => {
      second.resolve([makeMedia(2, 'Second Show')]);
      await second.promise;
    });
    expect(screen.getByText('Second Show')).toBeInTheDocument();

    // Late resolution of the superseded first request must not overwrite results
    await act(async () => {
      first.resolve([makeMedia(1, 'First Show')]);
      await first.promise;
    });
    expect(screen.getByText('Second Show')).toBeInTheDocument();
    expect(screen.queryByText('First Show')).not.toBeInTheDocument();
    expect(screen.queryByText('Searching')).not.toBeInTheDocument();
  });

  it('keeps loading active when a superseded search settles before the latest search', async () => {
    const first = deferred<AniListMedia[]>();
    const second = deferred<AniListMedia[]>();
    const onSearch = vi
      .fn<(q: string) => Promise<AniListMedia[]>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(
      <AniListSearch initialQuery="First" onSearch={onSearch} onPick={vi.fn()} onBack={vi.fn()} />
    );

    submitSearch('Second');
    await act(async () => {
      first.reject(new Error('Stale failure'));
      await first.promise.catch(() => undefined);
    });

    expect(screen.getByText('Searching')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await act(async () => {
      second.resolve([makeMedia(2, 'Latest Show')]);
      await second.promise;
    });
    expect(screen.queryByText('Searching')).not.toBeInTheDocument();
    expect(screen.getByText('Latest Show')).toBeInTheDocument();
  });

  it('clears stale results when a subsequent search starts or fails', async () => {
    const second = deferred<AniListMedia[]>();
    const onSearch = vi
      .fn<(q: string) => Promise<AniListMedia[]>>()
      .mockResolvedValueOnce([makeMedia(1, 'Old Show')])
      .mockReturnValueOnce(second.promise);

    render(
      <AniListSearch initialQuery="Old" onSearch={onSearch} onPick={vi.fn()} onBack={vi.fn()} />
    );

    expect(await screen.findByText('Old Show')).toBeInTheDocument();

    submitSearch('Broken');
    expect(screen.queryByText('Old Show')).not.toBeInTheDocument();

    await act(async () => {
      second.reject(new Error('Network down'));
      await second.promise.catch(() => undefined);
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Old Show')).not.toBeInTheDocument();
  });
});
