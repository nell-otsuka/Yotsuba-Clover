import { mapLimit } from '../utils/mapLimit.js';
import type { AnimeIds } from './animeIds.js';
import type { ArrTitles } from './downloads/arrTitles.js';
import type { SeerrClient } from './seerrClient.js';

const AT_ONCE = 4;

interface OwnNumbers {
  tmdbId?: number;
  tvdbId?: number;
}

/**
 * Which number a series has on the other site. The app goes by TMDB and Sonarr by TheTVDB. Seerr
 * knows both, and where there is no Seerr, the ID list does for anime.
 */
export class SeriesNumbers {
  constructor(
    private readonly seerr: Pick<SeerrClient, 'isOn' | 'getTvdbId' | 'findTmdbId'>,
    private readonly ids: Pick<AnimeIds, 'load' | 'findTvdb' | 'findTmdb'>
  ) {}

  async findTvdb(tmdbId: number): Promise<number | undefined> {
    if (this.seerr.isOn) return (await this.seerr.getTvdbId(tmdbId).catch(() => null)) ?? undefined;
    await this.ids.load();
    return this.ids.findTvdb(`tv:${tmdbId}`);
  }

  /** For one that is not in Sonarr yet, which can still look it up where there is no Seerr. */
  async findTmdb(tvdbId: number, titles: Pick<ArrTitles, 'sources' | 'request'>): Promise<number | undefined> {
    if (this.seerr.isOn) return this.seerr.findTmdbId(tvdbId);
    if (!titles.sources.includes('sonarr')) return undefined;
    const [found] = await titles.request<OwnNumbers[]>('sonarr', `series/lookup?term=tvdb:${tvdbId}`);
    return found?.tmdbId || undefined;
  }

  /** Sonarr does not know every series on TMDB, and older versions know none. */
  async fill<Series extends OwnNumbers>(list: Series[]): Promise<Series[]> {
    const missing = new Set(list.flatMap(({ tmdbId, tvdbId }) => (!tmdbId && tvdbId ? [tvdbId] : [])));
    if (missing.size === 0) return list;
    if (!this.seerr.isOn) await this.ids.load();
    const found = new Map<number, number>();
    await mapLimit([...missing], AT_ONCE, async (tvdbId) => {
      const tmdbId = this.seerr.isOn
        ? await this.seerr.findTmdbId(tvdbId).catch(() => undefined)
        : this.ids.findTmdb(tvdbId);
      if (tmdbId) found.set(tvdbId, tmdbId);
    });
    return list.map((own) => (own.tmdbId ? own : { ...own, tmdbId: found.get(own.tvdbId ?? 0) }));
  }
}
