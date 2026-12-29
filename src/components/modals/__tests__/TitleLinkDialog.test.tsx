import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { animeApi } from '../../../api/animeApi';
import type { MediaItem } from '../../../types';
import { TitleLinkDialog } from '../TitleLinkDialog';

const card = { id: 'al-7', entryId: 7, title: 'Harbour Stories' } as MediaItem;

function open(source: 'list' | 'admin') {
  vi.spyOn(animeApi, 'getLink').mockResolvedValue({ link: { key: 'tv:1', source } });
  vi.spyOn(animeApi, 'searchTitles').mockResolvedValue({
    titles: [{ key: 'movie:5', isMovie: true, title: 'Harbour Film', year: '2021', poster: '' }],
  });
  const setLink = vi.spyOn(animeApi, 'setLink').mockResolvedValue({ link: null });
  const onChanged = vi.fn();
  const onClose = vi.fn();
  render(<TitleLinkDialog item={card} onClose={onClose} onChanged={onChanged} />);
  return { user: userEvent.setup(), setLink, onChanged, onClose };
}

describe('TitleLinkDialog', () => {
  afterEach(() => vi.restoreAllMocks());

  it('links the entry to the title that was picked, and reads the card again', async () => {
    const { user, setLink, onChanged, onClose } = open('list');
    await user.click(await screen.findByRole('button', { name: /Harbour Film/ }));
    expect(animeApi.searchTitles).toHaveBeenCalledWith('Harbour Stories');
    expect(setLink).toHaveBeenCalledExactlyOnceWith(7, 'movie:5');
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(card);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Use Automatic' })).not.toBeInTheDocument();
  });

  it('takes back what was picked by hand, and stays open when that fails', async () => {
    const { user, setLink, onChanged } = open('admin');
    setLink.mockRejectedValueOnce(new Error('Yotsuba does not answer'));
    await user.click(await screen.findByRole('button', { name: 'Use Automatic' }));
    expect(setLink).toHaveBeenCalledWith(7, null);
    expect(await screen.findByRole('alert')).toHaveTextContent('Yotsuba does not answer');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
