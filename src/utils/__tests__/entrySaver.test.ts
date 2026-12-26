import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AniListEntry } from '../../api/anilistApi';
import { createEntrySaver } from '../entrySaver';

const at = (progress: number): AniListEntry => ({ status: 'CURRENT', progress, score: 0 });

describe('createEntrySaver', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const create = (save: (entry: AniListEntry | null) => Promise<AniListEntry | null>) => {
    const calls = { onShown: vi.fn(), onFailed: vi.fn(), onDone: vi.fn(), save: vi.fn(save) };
    return { ...calls, saver: createEntrySaver({ saved: at(1), ...calls }) };
  };

  it('shows every tap right away and saves them together', async () => {
    const { saver, save, onShown, onDone } = create(async (entry) => entry);
    [2, 3, 4].forEach((n) => saver.change(at(n)));
    expect(onShown).toHaveBeenLastCalledWith(at(4));
    await vi.runAllTimersAsync();
    expect(save.mock.calls).toEqual([[at(4)]]);
    expect(onDone).not.toHaveBeenCalled();
    saver.close();
    await vi.runAllTimersAsync();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('still saves what was changed just before closing', async () => {
    const { saver, save, onDone } = create(async (entry) => entry);
    saver.change(at(2));
    saver.close();
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('goes back to what was saved last when AniList refuses', async () => {
    const { saver, onShown, onFailed, onDone } = create(async (entry) => {
      if (entry?.progress === 3) throw new Error('down');
      return entry;
    });
    saver.change(at(2));
    await vi.runAllTimersAsync();
    saver.change(at(3));
    await vi.runAllTimersAsync();
    expect(onShown).toHaveBeenLastCalledWith(at(2));
    expect(onFailed).toHaveBeenCalledTimes(1);
    saver.close();
    await vi.runAllTimersAsync();
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
