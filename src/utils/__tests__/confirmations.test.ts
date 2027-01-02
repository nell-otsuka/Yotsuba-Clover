import { describe, expect, it } from 'vitest';
import {
  cancelDownloadRequest,
  deleteSeasonRequest,
  deleteTitleRequest,
  markNotWatchedRequest,
  replaceReleaseRequest,
} from '../confirmations';
import { EpisodeItem } from '../../types';
import { createDownload, createItem } from './fixtures';

const nothing = () => {};
const episodes = [1, 2, 3].map(
  (number) => ({ number, season: 1, downloaded: number < 3 }) as EpisodeItem
);
const show = createItem({ title: 'Show', format: 'tv', libraryStatus: 'ready', episodes });

describe('cancelDownloadRequest', () => {
  it('says that installed episodes go too', () => {
    const download = createDownload({ title: 'Show', season: 2, installedCount: 9 });
    const { title, message } = cancelDownloadRequest(download, nothing);
    expect(title).toBe('Cancel Show Season 2?');
    expect(message).toBe(
      'This stops it and deletes everything from this download, including 9 episodes already installed.'
    );
  });

  it('stops nothing that has failed', () => {
    const download = createDownload({ step: 'failed', season: null });
    expect(cancelDownloadRequest(download, nothing).message).toBe(
      'This deletes everything from this download.'
    );
  });
});

describe('replaceReleaseRequest', () => {
  const ask = (chosen: number[] | null, running = [] as ReturnType<typeof createDownload>[]) =>
    replaceReleaseRequest(show, 1, chosen, running, nothing);

  it('counts what goes', () => {
    expect(ask(null)?.message).toBe(
      'This deletes the 2 episodes you have now, then downloads the new release.'
    );
    expect(ask([1])).toMatchObject({
      title: 'Replace Show Season 1 Episode 1?',
      message: 'This deletes the 1 episode you have now, then downloads the new release.',
    });
    expect(ask([3], [createDownload({ season: 1 })])?.message).toBe(
      'This ends the current download, then downloads the new release.'
    );
  });

  it('asks nothing when nothing goes', () => {
    expect(ask([3])).toBeNull();
  });
});

describe('markNotWatchedRequest', () => {
  it('supports both counted and unknown multi-episode unmarks', () => {
    expect(markNotWatchedRequest(5, nothing)).toMatchObject({
      title: 'Mark 5 Episodes as Not Watched?',
      confirmLabel: 'Mark as Not Watched',
    });
    expect(markNotWatchedRequest(undefined, nothing)).toMatchObject({
      title: 'Mark as Not Watched?',
      confirmLabel: 'Mark as Not Watched',
    });
  });
});

describe('deleting', () => {
  it('says that what is downloading goes too', () => {
    const busy = { ...show, downloads: [createDownload({ season: 1, step: 'downloading' })] };
    const goes = 'Running downloads are cancelled too.';
    expect(deleteTitleRequest(busy, nothing).message).toContain(goes);
    expect(deleteSeasonRequest(busy, 1, nothing).message).toContain(goes);
    expect(deleteSeasonRequest(show, 1, nothing).message).not.toContain(goes);
  });

  it('calls counted season-0 episodes episodes instead of specials', () => {
    const joined = { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } };
    const card = createItem({
      title: 'Special Card',
      libraryStatus: 'ready',
      joined,
      episodes: [
        { season: 0, number: 42, downloaded: true } as EpisodeItem,
        { season: 0, number: 43, downloaded: false } as EpisodeItem,
      ],
    });
    expect(deleteSeasonRequest(card, 0, nothing).message).toContain('1 episode');
    expect(deleteSeasonRequest(card, 0, nothing).message).toContain('Other episodes stay.');
    expect(cancelDownloadRequest(createDownload({ title: 'Special Card', season: 0, installedCount: 1, joined }), nothing).message).toContain(
      '1 episode already installed'
    );
    expect(replaceReleaseRequest(card, 0, [42], [], nothing)?.message).toContain('1 episode you have now');
  });
});
