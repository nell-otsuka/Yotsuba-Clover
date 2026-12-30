import { describe, expect, it, vi } from 'vitest';
import { waitUntilLoaded } from '../services/downloads/arrLoading.js';

describe('waitUntilLoaded', () => {
  it('waits until a new title is loaded, and not for others', async () => {
    const answers = ['queued', 'started', 'completed'].map((status) => [
      { name: 'RefreshSeries', status: 'started', body: { seriesIds: [8] } },
      { name: 'RefreshSeries', status, body: { seriesIds: [7] } },
    ]);
    const request = vi.fn(async () => answers.shift());
    await waitUntilLoaded(request as never, 'sonarr', 7, true);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('asks once for a title that is loaded, and never goes on while one still loads', async () => {
    const request = vi.fn(async (): Promise<unknown[]> => []);
    await waitUntilLoaded(request as never, 'radarr', 7, false);
    expect(request).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    request.mockResolvedValue([{ name: 'RefreshMovie', status: 'started', body: { movieIds: [7] } }]);
    const waiting = expect(waitUntilLoaded(request as never, 'radarr', 7, false)).rejects.toThrow('still loading');
    await vi.advanceTimersByTimeAsync(301_000);
    await waiting;
    vi.useRealTimers();
  });
});
