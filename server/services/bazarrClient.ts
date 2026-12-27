import { DEFAULT_LANGUAGE, getLanguage, isLanguage } from '../utils/languages.js';
import { arrRequest, fetchFrom } from './arrRequest.js';
import type { ArrSource } from './arrRequest.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import type { Timing } from './subtitles/subtitleFit.js';
import { mapLimit } from '../utils/mapLimit.js';
import { Live, readLive } from '../utils/live.js';
import {
  buildBlacklistQuery,
  buildOpenSubtitlesFields,
  buildOpenSubtitlesState,
  buildRetimeActions,
  buildSubtitleFileParams,
  extractSubtitleFiles,
  findMatchingDownloadEvent,
  hasAllWantedSubtitles,
  mapManualCandidates,
  mapProviderStatuses,
  mapVideoSubtitles,
} from './subtitles/bazarrHelpers.js';
import type {
  BazarrHistoryEvent,
  BazarrProviderStatus,
  BazarrSettings,
  BazarrVideo,
  BazarrVideoSubtitle,
  EpisodeNumber,
  ManualSubtitleCandidate,
  OpenSubtitlesState,
  RawBazarrCandidate,
  SubtitleFile,
} from './subtitles/bazarrHelpers.js';

export type {
  BazarrProviderStatus, BazarrVideoSubtitle, EpisodeNumber,
  ManualSubtitleCandidate, OpenSubtitlesState, SubtitleFile,
};

const UNKNOWN_EPISODE = 'Bazarr does not know this episode yet. Try again later.';

export class BazarrClient {
  constructor(
    private readonly address: Live<string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly getLanguageCode: () => string = () => DEFAULT_LANGUAGE
  ) {}

  private get baseUrl(): string {
    return readLive(this.address);
  }

  /** Full subtitles in the chosen language, not only signs or foreign lines. */
  private isWanted(subtitle?: { code2?: string; forced?: boolean } | null): boolean {
    return !subtitle?.forced && isLanguage(subtitle?.code2, this.getLanguageCode());
  }

  private historyPathFor(source: ArrSource, videoId: number): string {
    return source === 'sonarr'
      ? `episodes/history?episodeid=${videoId}`
      : `movies/history?radarrid=${videoId}`;
  }

  private findWantedPath(video?: BazarrVideo): string | undefined {
    return video?.subtitles?.find((s) => this.isWanted(s) && s.path)?.path ?? undefined;
  }

  /** True once every episode, or the movie, has full subtitles in the chosen language. */
  async hasSubtitles(source: ArrSource, arrId: number, episodeIds: number[]): Promise<boolean> {
    if (source === 'sonarr' && episodeIds.length === 0) return false;
    const path = source === 'sonarr' ? 'episodes?seriesid%5B%5D=' : 'movies?radarrid%5B%5D=';
    const { data } = await this.request<{ data: BazarrVideo[] }>(`${path}${arrId}`);
    return hasAllWantedSubtitles(source, data, episodeIds, (s) => this.isWanted(s));
  }

  async searchMissing(source: ArrSource, arrId: number): Promise<void> {
    const path = source === 'sonarr' ? `series?seriesid=${arrId}` : `movies?radarrid=${arrId}`;
    await this.request(`${path}&action=search-missing`, 'PATCH');
  }

  private async verifyReplacedSubtitle(
    source: ArrSource,
    arrId: number,
    episode: EpisodeNumber | undefined,
    historyPath: string,
    previousPath: string,
    previousDownload: { provider: string; subs_id: string }
  ): Promise<boolean> {
    const after = await this.findVideo(source, arrId, episode);
    const afterPath = this.findWantedPath(after);
    if (!afterPath) return false;
    if (afterPath !== previousPath) return true;
    const { data: afterEvents } = await this.request<{ data: BazarrHistoryEvent[] }>(historyPath);
    const afterDownload = findMatchingDownloadEvent(afterEvents || [], afterPath, (l) =>
      this.isWanted(l)
    );
    if (!afterDownload?.provider || !afterDownload.subs_id) return false;
    return (
      afterDownload.provider !== previousDownload.provider ||
      afterDownload.subs_id !== previousDownload.subs_id
    );
  }

  /**
   * Blacklists the subtitle Bazarr downloaded, so the same file is never picked again,
   * and lets Bazarr search for another one. True when Bazarr found a new subtitle.
   */
  async replaceSubtitle(source: ArrSource, arrId: number, episode?: EpisodeNumber): Promise<boolean> {
    const video = await this.findVideo(source, arrId, episode);
    const subtitle = video?.subtitles?.find((s) => this.isWanted(s) && s.path);
    if (!video || !subtitle?.path) {
      throw new Error(`There is no downloaded ${getLanguage(this.getLanguageCode()).name} subtitle`);
    }
    const videoId = source === 'sonarr' ? video.sonarrEpisodeId! : arrId;
    const historyPath = this.historyPathFor(source, videoId);
    const { data: events } = await this.request<{ data: BazarrHistoryEvent[] }>(historyPath);
    const download = findMatchingDownloadEvent(events || [], subtitle.path, (l) => this.isWanted(l));
    if (!download?.provider || !download.subs_id) {
      throw new Error('This subtitle was not downloaded by Bazarr');
    }
    const query = buildBlacklistQuery({
      source, arrId, videoId,
      provider: download.provider, subsId: download.subs_id,
      language: subtitle.code2 ?? this.getLanguageCode(), subtitlePath: subtitle.path,
    });
    await this.request(query, 'POST', 180_000);
    return this.verifyReplacedSubtitle(source, arrId, episode, historyPath, subtitle.path, {
      provider: download.provider, subs_id: download.subs_id,
    });
  }

  /** Every subtitle file beside a movie or episode. */
  async listSubtitleFiles(): Promise<SubtitleFile[]> {
    const { data: series = [] } = await this.request<{ data?: { sonarrSeriesId: number }[] }>(
      'series?start=0&length=-1'
    );
    const movies = await this.request<{ data?: BazarrVideo[] }>('movies?start=0&length=-1');
    const episodes: BazarrVideo[] = [];
    await mapLimit(series, 4, async (s) => {
      const { data = [] } = await this.request<{ data?: BazarrVideo[] }>(
        `episodes?seriesid%5B%5D=${s.sonarrSeriesId}`
      );
      episodes.push(...data);
    });
    return [...extractSubtitleFiles('radarr', movies.data || []), ...extractSubtitleFiles('sonarr', episodes)];
  }

  /** Changes the speed and start of a subtitle file. Only SRT files can be changed. */
  async retimeSubtitle(file: SubtitleFile, timing: Timing): Promise<void> {
    for (const action of buildRetimeActions(timing)) {
      const params = new URLSearchParams({
        action,
        language: file.code2,
        path: file.path,
        type: file.source === 'radarr' ? 'movie' : 'episode',
        id: String(file.videoId),
        hi: file.hi ? 'True' : 'False',
        forced: file.forced ? 'True' : 'False',
      });
      await this.request(`subtitles?${params}`, 'PATCH', 60_000);
    }
  }

  private async history(file: Pick<SubtitleFile, 'source' | 'videoId'>): Promise<BazarrHistoryEvent[]> {
    const { data } = await this.request<{ data?: BazarrHistoryEvent[] }>(
      this.historyPathFor(file.source, file.videoId)
    );
    return data || [];
  }

  /** The file of the newest download for a movie or episode. */
  async findNewestDownload(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<SubtitleFile | undefined> {
    const video = await this.findVideo(source, arrId, episode);
    const videoId = source === 'radarr' ? arrId : video?.sonarrEpisodeId;
    if (!videoId) return undefined;
    const newest = (await this.history({ source, videoId })).find(
      (e) => e.provider && e.subs_id && e.subtitles_path
    );
    const files = await this.listSubtitleFiles();
    return files.find(
      (f) => f.source === source && f.videoId === videoId && f.path === newest?.subtitles_path
    );
  }

  /** Deletes a downloaded subtitle for good and lets Bazarr look for another one. */
  async rejectSubtitle(file: SubtitleFile): Promise<boolean> {
    const download = (await this.history(file)).find(
      (e) => e.action !== 0 && e.provider && e.subs_id && e.subtitles_path === file.path
    );
    if (!download?.provider || !download.subs_id) return false;
    const query = buildBlacklistQuery({
      source: file.source, arrId: file.arrId, videoId: file.videoId,
      provider: download.provider, subsId: download.subs_id,
      language: file.code2, subtitlePath: file.path,
    });
    await this.request(query, 'POST', 180_000);
    return true;
  }

  async deleteSubtitleFile(file: SubtitleFile): Promise<void> {
    const params = new URLSearchParams({ ...buildSubtitleFileParams(file), path: file.path });
    const kind = file.source === 'sonarr' ? 'episodes' : 'movies';
    await this.request(`${kind}/subtitles?${params}`, 'DELETE', 30_000);
  }

  /** Writes a subtitle back beside its video, in place of the one that is there. */
  async restoreSubtitleFile(file: SubtitleFile, text: string): Promise<void> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr is not connected');
    const kind = file.source === 'sonarr' ? 'episodes' : 'movies';
    const body = new FormData();
    body.set('file', new Blob([text]), file.path.split('/').pop() || 'subtitle.srt');
    const params = new URLSearchParams(buildSubtitleFileParams(file));
    const res = await fetchFrom('Bazarr', `${this.baseUrl}/api/${kind}/subtitles?${params}`, {
      method: 'POST', headers: { 'X-Api-Key': bazarr }, body, signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error('Bazarr could not add this subtitle. Try another one.');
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

  private async applyTargetParams(
    source: ArrSource,
    arrId: number,
    episode: EpisodeNumber | undefined,
    params: URLSearchParams
  ): Promise<'episodes' | 'movies'> {
    if (source === 'sonarr') {
      const video = await this.findVideo(source, arrId, episode);
      if (!video?.sonarrEpisodeId) throw new Error(UNKNOWN_EPISODE);
      params.set('seriesid', String(arrId));
      params.set('episodeid', String(video.sonarrEpisodeId));
      return 'episodes';
    }
    params.set('radarrid', String(arrId));
    return 'movies';
  }

  /** Returns enabled Bazarr providers and their live health/throttling status. */
  async getProviders(): Promise<BazarrProviderStatus[]> {
    const [settings, provRes] = await Promise.all([
      this.request<BazarrSettings>('system/settings'),
      this.request<{ data?: { name?: string; status?: string; retry?: string }[] }>('providers'),
    ]);
    return mapProviderStatuses(settings, provRes.data || []);
  }

  /** Lists subtitles Bazarr knows for a movie or episode (embedded + external files on disk). */
  async getVideoSubtitles(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<{ episodeId?: number; subtitles: BazarrVideoSubtitle[] }> {
    const video = await this.findVideo(source, arrId, episode);
    if (!video) return { subtitles: [] };
    return { episodeId: video.sonarrEpisodeId, subtitles: mapVideoSubtitles(video.subtitles) };
  }

  /** Searches Bazarr providers manually for matching subtitles on a movie or episode. */
  async searchManualSubtitles(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<ManualSubtitleCandidate[]> {
    let queryPath: string;
    if (source === 'sonarr') {
      const video = await this.findVideo(source, arrId, episode);
      if (!video?.sonarrEpisodeId) throw new Error(UNKNOWN_EPISODE);
      queryPath = `providers/episodes?episodeid=${video.sonarrEpisodeId}`;
    } else {
      queryPath = `providers/movies?radarrid=${arrId}`;
    }
    const { data = [] } = await this.request<{ data?: RawBazarrCandidate[] }>(queryPath, 'GET', 60_000);
    return mapManualCandidates(data);
  }

  /** Downloads a specific subtitle candidate picked by the admin. */
  async downloadManualSubtitle(
    source: ArrSource,
    arrId: number,
    episode: EpisodeNumber | undefined,
    candidate: { provider: string; subtitle: string; hi: boolean; forced: boolean }
  ): Promise<void> {
    const params = new URLSearchParams({
      hi: candidate.hi ? 'True' : 'False',
      forced: candidate.forced ? 'True' : 'False',
      original_format: 'True',
      provider: candidate.provider,
      subtitle: candidate.subtitle,
    });
    const kind = await this.applyTargetParams(source, arrId, episode, params);
    await this.request(`providers/${kind}?${params.toString()}`, 'POST', 240_000);
  }

  /** Deletes a downloaded external subtitle file from disk via Bazarr. */
  async deleteExternalSubtitle(
    source: ArrSource,
    arrId: number,
    episode: EpisodeNumber | undefined,
    sub: { language: string; forced: boolean; hi: boolean; path: string }
  ): Promise<void> {
    const params = new URLSearchParams({
      language: sub.language,
      forced: sub.forced ? 'true' : 'false',
      hi: sub.hi ? 'true' : 'false',
      path: sub.path,
    });
    const kind = await this.applyTargetParams(source, arrId, episode, params);
    await this.request(`${kind}/subtitles?${params.toString()}`, 'DELETE', 30_000);
  }

  async getOpenSubtitles(): Promise<OpenSubtitlesState> {
    const [settings, throttled] = await Promise.all([
      this.request<BazarrSettings>('system/settings'),
      this.request<{ data?: { name?: string; status?: string }[] }>('providers'),
    ]);
    return buildOpenSubtitlesState(settings, throttled.data || []);
  }

  /** Saves the account and turns OpenSubtitles.com on, keeping the other sites. */
  async saveOpenSubtitles(username: string, password: string): Promise<void> {
    const providers = await this.enabledProviders();
    await this.saveSettings(buildOpenSubtitlesFields(providers, username, password, true));
    await this.resetProviderThrottle();
  }

  /** Clears the account and turns OpenSubtitles.com off. */
  async removeOpenSubtitles(): Promise<void> {
    const providers = await this.enabledProviders();
    await this.saveSettings(buildOpenSubtitlesFields(providers, '', '', false));
    await this.resetProviderThrottle();
  }

  private async resetProviderThrottle(): Promise<void> {
    await this.request('providers?action=reset', 'POST', 10_000).catch(() => undefined);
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
