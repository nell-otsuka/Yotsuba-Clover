import { sleep } from '../../utils/sleep.js';
import { ArrSource } from '../arrRequest.js';
import { BazarrClient } from '../bazarrClient.js';

const SEARCH_MS = 15 * 60_000;
const POLL_MS = 30_000;

/** Waits for English subtitles after a download, and lets Bazarr look for them when needed. */
export class SubtitleFollower {
  constructor(private readonly bazarr: BazarrClient) {}

  async follow(
    source: ArrSource,
    arrId: number,
    episodeIds: number[],
    signal: AbortSignal
  ): Promise<boolean> {
    const isComplete = () =>
      this.bazarr.hasEnglishSubtitles(source, arrId, episodeIds).catch(() => false);
    if (await isComplete()) return true;
    // Bazarr needs a moment to read new files. Most of them have subtitles inside.
    await sleep(POLL_MS, signal);
    if (await isComplete()) return true;

    await this.bazarr.searchMissing(source, arrId).catch(() => {});
    const deadline = Date.now() + SEARCH_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_MS, signal);
      if (await isComplete()) return true;
    }
    return false;
  }
}
