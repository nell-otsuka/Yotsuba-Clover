import { arrRequest, ArrSource, fetchFrom } from './arrRequest.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

interface BazarrVideo {
  sonarrEpisodeId?: number;
  season?: number;
  episode?: number;
  /** Embedded subtitles have no path. */
  subtitles?: { code2?: string; forced?: boolean; path?: string | null }[];
}

interface BazarrHistoryEvent {
  provider?: string | null;
  subs_id?: string | null;
  language?: { code2?: string; forced?: boolean } | null;
}

/** Bazarr's name for OpenSubtitles.com. */
const OPENSUBTITLES = 'opensubtitlescom';

export interface OpenSubtitlesState {
  /** The saved username, when an account is set and turned on. */
  username: string | null;
  /** Bazarr's last sign-in to it failed. */
  loginFailed: boolean;
}

interface BazarrSettings {
  general?: { enabled_providers?: string[] };
  opensubtitlescom?: { username?: string };
}

export interface EpisodeNumber {
  season: number;
  episode: number;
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

  /**
   * Blacklists the English subtitle Bazarr downloaded, so the same file is never picked again,
   * and lets Bazarr search for another one. True when Bazarr found a new subtitle.
   */
  async replaceEnglish(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<boolean> {
    const video = await this.findVideo(source, arrId, episode);
    const subtitle = video?.subtitles?.find((s) => s.code2 === 'en' && !s.forced && s.path);
    if (!video || !subtitle?.path) throw new Error('There is no downloaded English subtitle');

    const historyPath =
      source === 'sonarr'
        ? `episodes/history?episodeid=${video.sonarrEpisodeId}`
        : `movies/history?radarrid=${arrId}`;
    const { data: events } = await this.request<{ data: BazarrHistoryEvent[] }>(historyPath);
    // The newest download of this subtitle; history paths can differ from the file on disk
    const download = events.find(
      (e) => e.provider && e.subs_id && e.language?.code2 === 'en' && !e.language.forced
    );
    if (!download?.provider || !download.subs_id) {
      throw new Error('This subtitle was not downloaded by Bazarr');
    }

    const params = new URLSearchParams({
      provider: download.provider,
      subs_id: download.subs_id,
      language: 'en',
      subtitles_path: subtitle.path,
    });
    if (source === 'sonarr') {
      params.set('seriesid', String(arrId));
      params.set('episodeid', String(video.sonarrEpisodeId));
    } else {
      params.set('radarrid', String(arrId));
    }
    const blacklist = source === 'sonarr' ? 'episodes/blacklist' : 'movies/blacklist';
    // Bazarr searches for the next subtitle before it answers
    await this.request(`${blacklist}?${params}`, 'POST', 180_000);

    const after = await this.findVideo(source, arrId, episode);
    return Boolean(after?.subtitles?.some((s) => s.code2 === 'en' && !s.forced && s.path));
  }

  private async findVideo(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<BazarrVideo | undefined> {
    if (source === 'radarr') {
      const { data } = await this.request<{ data: BazarrVideo[] }>(`movies?radarrid%5B%5D=${arrId}`);
      return data[0];
    }
    if (!episode) return undefined;
    const { data } = await this.request<{ data: BazarrVideo[] }>(`episodes?seriesid%5B%5D=${arrId}`);
    return data.find((v) => v.season === episode.season && v.episode === episode.episode);
  }

  async getOpenSubtitles(): Promise<OpenSubtitlesState> {
    const [settings, throttled] = await Promise.all([
      this.request<BazarrSettings>('system/settings'),
      this.request<{ data?: { name?: string; status?: string }[] }>('providers'),
    ]);
    const username = settings.opensubtitlescom?.username?.trim() || '';
    const isOn = (settings.general?.enabled_providers || []).includes(OPENSUBTITLES);
    const status = throttled.data?.find((p) => p.name === OPENSUBTITLES)?.status;
    return {
      username: isOn && username ? username : null,
      loginFailed: isOn && status === 'AuthenticationError',
    };
  }

  /** Saves the account and turns OpenSubtitles.com on, keeping the other sites. */
  async saveOpenSubtitles(username: string, password: string): Promise<void> {
    const providers = await this.enabledProviders();
    await this.saveSettings([
      ['settings-opensubtitlescom-username', username],
      ['settings-opensubtitlescom-password', password],
      ...providerFields([...providers.filter((p) => p !== OPENSUBTITLES), OPENSUBTITLES]),
    ]);
  }

  /** Clears the account and turns OpenSubtitles.com off. */
  async removeOpenSubtitles(): Promise<void> {
    const providers = await this.enabledProviders();
    await this.saveSettings([
      ['settings-opensubtitlescom-username', ''],
      ['settings-opensubtitlescom-password', ''],
      ...providerFields(providers.filter((p) => p !== OPENSUBTITLES)),
    ]);
  }

  private async enabledProviders(): Promise<string[]> {
    const settings = await this.request<BazarrSettings>('system/settings');
    return settings.general?.enabled_providers || [];
  }

  /** Bazarr's settings page sends form fields named `settings-<section>-<key>`. */
  private async saveSettings(fields: [string, string][]): Promise<void> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr is not connected');
    const res = await fetchFrom('Bazarr', `${this.baseUrl}/api/system/settings`, {
      method: 'POST',
      headers: { 'X-Api-Key': bazarr },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Bazarr refused the settings (${res.status})`);
  }

  private request<T>(path: string, method = 'GET', timeoutMs = 20_000): Promise<T> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr is not connected');
    return arrRequest<T>(`${this.baseUrl}/api/${path}`, bazarr, {
      method,
      service: 'Bazarr',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
}

/** One field per site; an empty value tells Bazarr the list is empty. */
function providerFields(providers: string[]): [string, string][] {
  const values = providers.length > 0 ? providers : [''];
  return values.map((p) => ['settings-general-enabled_providers', p]);
}
