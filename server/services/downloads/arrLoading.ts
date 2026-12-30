import { sleep } from '../../utils/sleep.js';
import type { ArrSource } from '../arrRequest.js';
import type { ArrRequester } from './arrTitleHelpers.js';

/** Thousands of episodes take minutes, on a slow machine even more. */
const LOADED_WAIT_MS = 5 * 60_000;
/** Sonarr and Radarr begin with it at once. */
const LOADING_WAIT_MS = 5_000;
/** What each one does with a new title, and where it says which one. */
const LOADING = {
  sonarr: { name: 'RefreshSeries', ids: 'seriesIds' },
  radarr: { name: 'RefreshMovie', ids: 'movieIds' },
} as const;

/**
 * A new title is loaded in the background and then saved the way it was before. Anything that is
 * changed until then is lost, so nothing may go on before. `isNew`: it was added just now.
 */
export async function waitUntilLoaded(
  request: ArrRequester,
  source: ArrSource,
  id: number,
  isNew: boolean
): Promise<void> {
  const { name, ids } = LOADING[source];
  const begin = Date.now();
  for (;;) {
    const commands = await request<{ name: string; status: string; body?: Record<string, unknown> }[]>(
      source, 'command'
    );
    const own = commands.filter(({ name: other, body }) => other === name && [body?.[ids]].flat().includes(id));
    const isRunning = own.some(({ status }) => status === 'queued' || status === 'started');
    const waited = Date.now() - begin;
    if (!isRunning && (own.length > 0 || !isNew || waited > LOADING_WAIT_MS)) return;
    if (waited > LOADED_WAIT_MS) {
      const service = source === 'sonarr' ? 'Sonarr' : 'Radarr';
      throw new Error(`${service} is still loading this title. Try again in a few minutes`);
    }
    await sleep(500);
  }
}
