import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadsApi } from '../../api/downloadsApi';
import { createItem } from '../../utils/__tests__/fixtures';
import { useAutoDownloads } from '../useAutoDownloads';

const card = createItem({ id: 'al-7', entryId: 7, tmdbId: 1, format: 'anime-series' });
const other = createItem({ id: 'al-8', entryId: 8, tmdbId: 1, format: 'anime-series' });
const movie = createItem({ id: 'al-9', entryId: 9, tmdbId: 2, format: 'anime-movie' });
const notify = vi.fn();
const onChanged = vi.fn();
const render = (canUse = true) =>
  renderHook((props) => useAutoDownloads({ isShown: true, notify, onChanged, ...props }), { initialProps: { canUse } });

beforeEach(() => {
  vi.spyOn(downloadsApi, 'listAutomatic').mockResolvedValue({ ids: ['al-7', 'tmdb-movie-2'] });
  vi.spyOn(downloadsApi, 'setAutomatic').mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  notify.mockReset();
  onChanged.mockReset();
});

it('knows each card on its own, and changes one', async () => {
  const { result } = render();
  expect(result.current!.isKnown).toBe(false);
  await waitFor(() => expect(result.current!.isKnown).toBe(true));
  expect([card, other, movie].map((item) => result.current!.isOn(item))).toEqual([true, false, true]);
  act(() => result.current!.toggle(other));
  expect(result.current!.isChanging(other)).toBe(true);
  await waitFor(() => expect(result.current!.isOn(other)).toBe(true));
  expect(result.current!.isChanging(other)).toBe(false);
  expect(downloadsApi.setAutomatic).toHaveBeenCalledWith(other, true);
  expect(onChanged).toHaveBeenCalledTimes(1);
});

it('stays as it was when it fails', async () => {
  vi.mocked(downloadsApi.setAutomatic).mockRejectedValue(new Error('Sonarr does not answer'));
  const { result } = render();
  await waitFor(() => expect(result.current!.isKnown).toBe(true));
  act(() => result.current!.toggle(card));
  await waitFor(() => expect(notify).toHaveBeenCalledWith('Could Not Change Download', 'Sonarr does not answer', 'warning'));
  expect([result.current!.isOn(card), result.current!.isChanging(card)]).toEqual([true, false]);
});

it('asks nothing for people who cannot use it, and forgets after signing out', async () => {
  render(false);
  expect(downloadsApi.listAutomatic).not.toHaveBeenCalled();
  const { result, rerender } = render();
  await waitFor(() => expect(result.current!.isKnown).toBe(true));
  rerender({ canUse: false });
  expect(result.current).toBeUndefined();
  vi.mocked(downloadsApi.listAutomatic).mockReturnValue(new Promise(() => {}));
  rerender({ canUse: true });
  expect(result.current!.isKnown).toBe(false);
});
