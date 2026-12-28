import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryApi } from '../../../api/libraryApi';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ArtworkPickerModal } from '../ArtworkPickerModal';
import { ConfirmDialog } from '../ConfirmDialog';

const noop = () => {};

describe('windows that close', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the title of the artwork window until it is gone', async () => {
    vi.spyOn(libraryApi, 'getTmdbRemoteImages').mockResolvedValue({ images: [], providers: [] });
    const item = createItem({ title: 'Made Up Show', tmdbId: 4242, jellyfinId: undefined });
    const props = { onClose: noop, onApplied: noop, onFailed: noop };
    const { rerender } = render(<ArtworkPickerModal {...props} item={item} />);
    await act(async () => vi.advanceTimersByTime(0));
    rerender(<ArtworkPickerModal {...props} item={null} />);
    expect(screen.getByRole('dialog', { name: 'Made Up Show' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(140));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the question until it is gone', () => {
    const request = { title: 'Delete It?', message: 'Files stay.', confirmLabel: 'Delete', onConfirm: noop };
    const { rerender } = render(<ConfirmDialog request={request} onClose={noop} />);
    rerender(<ConfirmDialog request={null} onClose={noop} />);
    expect(screen.getByRole('alertdialog', { name: 'Delete It?' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(140));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
