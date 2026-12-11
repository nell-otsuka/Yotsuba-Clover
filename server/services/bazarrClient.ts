import { arrRequest, ArrSource } from './arrRequest.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

interface BazarrVideo {
  sonarrEpisodeId?: number;
  subtitles?: { code2?: string; forced?: boolean }[];
}

export class BazarrClient {
  constructor(
    private readonly baseUrl: string,
    private readonly keyLoader: ServiceKeyLoader
  ) {}

  /** True once every episode, or the movie, has full English subtitles. */
  async hasEnglishSubtitles(
    source: ArrSource,
    arrId: number,
    episodeIds: number[]
  ): Promise<boolean> {
    const path = source === 'sonarr' ? 'episodes?seriesid%5B%5D=' : 'movies?radarrid%5B%5D=';
    const { data } = await this.request<{ data: BazarrVideo[] }>(`${path}${arrId}`);
    const videos =
      source === 'sonarr' ? data.filter((v) => episodeIds.includes(v.sonarrEpisodeId ?? -1)) : data;
    const isComplete = source === 'radarr' ? videos.length > 0 : videos.length === episodeIds.length;
    return isComplete && videos.every((v) => v.subtitles?.some((s) => s.code2 === 'en' && !s.forced));
  }

  async searchMissing(source: ArrSource, arrId: number): Promise<void> {
    const path = source === 'sonarr' ? `series?seriesid=${arrId}` : `movies?radarrid=${arrId}`;
    await this.request(`${path}&action=search-missing`, 'PATCH');
  }

  private request<T>(path: string, method = 'GET'): Promise<T> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr is not connected');
    return arrRequest<T>(`${this.baseUrl}/api/${path}`, bazarr, {
      method,
      service: 'Bazarr',
      signal: AbortSignal.timeout(20_000),
    });
  }
}
