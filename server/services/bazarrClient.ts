import { DEFAULT_LANGUAGE, getLanguage, isLanguage } from '../utils/languages.js';
import { arrRequest, ArrSource, fetchFrom } from './arrRequest.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import type { Timing } from './subtitles/subtitleFit.js';
import { mapLimit } from '../utils/mapLimit.js';
import { Live, readLive } from '../utils/live.js';

interface BazarrVideo {
  sonarrEpisodeId?: number;
  season?: number;
  episode?: number;
  radarrId?: number;
  sonarrSeriesId?: number;
  /** Embedded subtitles have no path. */
  subtitles?: {
    code2?: string;
    name?: string;
    forced?: boolean;
    hi?: boolean;
    path?: string | null;
    file_size?: number;
  }[];
}

/** A subtitle file beside a video. */
export interface SubtitleFile {
  source: ArrSource;
  /** Id of the series or movie. */
  arrId: number;
  /** Id of the episode or movie. */
  videoId: number;
  code2: string;
  hi: boolean;
  forced: boolean;
  path: string;
  size: number;
}

export interface BazarrProviderStatus {
  name: string;
  status: string;
  retry: string;
  healthy: boolean;
}

export interface BazarrVideoSubtitle {
  code2: string;
  name: string;
  forced: boolean;
  hi: boolean;
  path: string | null;
  embedded: boolean;
}

export interface ManualSubtitleCandidate {
  id: string;
  provider: string;
  subtitle: string;
  releaseInfo: string;
  score: number;
  language: string;
  hi: boolean;
  forced: boolean;
  uploader: string;
}

interface RawBazarrCandidate {
  provider?: string;
  subtitle?: string;
  release_info?: string[] | string;
  score?: number;
  orig_score?: number;
  language?: string;
  hearing_impaired?: string | boolean;
  forced?: string | boolean;
  uploader?: string;
}

interface BazarrHistoryEvent {
  action?: number;
  provider?: string | null;
  subs_id?: string | null;
  subtitles_path?: string | null;
  language?: { code2?: string; forced?: boolean } | null;
}

function findMatchingDownloadEvent(
  events: BazarrHistoryEvent[],
  subtitlePath: string,
  isWanted: (language: BazarrHistoryEvent['language']) => boolean
): BazarrHistoryEvent | undefined {
  const candidates = events.filter(
    (e) =>
      e.action !== 0 &&
      Boolean(e.provider) &&
      Boolean(e.subs_id) &&
      isWanted(e.language)
  );
  return (
    candidates.find((e) => e.subtitles_path && e.subtitles_path === subtitlePath) ?? candidates[0]
  );
}

/** Bazarr's name for OpenSubtitles.com. */
const OPENSUBTITLES = 'opensubtitlescom';

const UNKNOWN_EPISODE = 'Bazarr does not know this episode yet. Try again later.';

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

  /** True once every episode, or the movie, has full subtitles in the chosen language. */
  async hasSubtitles(
    source: ArrSource,
    arrId: number,
    episodeIds: number[]
  ): Promise<boolean> {
    if (source === 'sonarr' && episodeIds.length === 0) return false;
    const path = source === 'sonarr' ? 'episodes?seriesid%5B%5D=' : 'movies?radarrid%5B%5D=';
    const { data } = await this.request<{ data: BazarrVideo[] }>(`${path}${arrId}`);
    const videos =
      source === 'sonarr' ? data.filter((v) => episodeIds.includes(v.sonarrEpisodeId ?? -1)) : data;
    const isComplete = source === 'radarr' ? videos.length > 0 : videos.length === episodeIds.length;
    return isComplete && videos.every((v) => v.subtitles?.some((s) => this.isWanted(s)));
  }

  async searchMissing(source: ArrSource, arrId: number): Promise<void> {
    const path = source === 'sonarr' ? `series?seriesid=${arrId}` : `movies?radarrid=${arrId}`;
    await this.request(`${path}&action=search-missing`, 'PATCH');
  }

  /**
   * Blacklists the subtitle Bazarr downloaded, so the same file is never picked again,
   * and lets Bazarr search for another one. True when Bazarr found a new subtitle.
   */
  async replaceSubtitle(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<boolean> {
    const video = await this.findVideo(source, arrId, episode);
    const subtitle = video?.subtitles?.find((s) => this.isWanted(s) && s.path);
    if (!video || !subtitle?.path) throw new Error(`There is no downloaded ${getLanguage(this.getLanguageCode()).name} subtitle`);

    const historyPath =
      source === 'sonarr'
        ? `episodes/history?episodeid=${video.sonarrEpisodeId}`
        : `movies/history?radarrid=${arrId}`;
    const { data: events } = await this.request<{ data: BazarrHistoryEvent[] }>(historyPath);
    // Match exact disk path when present in history; otherwise take the newest download
    const download = findMatchingDownloadEvent(events || [], subtitle.path, (l) => this.isWanted(l));
    if (!download?.provider || !download.subs_id) {
      throw new Error('This subtitle was not downloaded by Bazarr');
    }

    const params = new URLSearchParams({
      provider: download.provider,
      subs_id: download.subs_id,
      language: subtitle.code2 ?? this.getLanguageCode(),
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
    const afterSub = after?.subtitles?.find((s) => this.isWanted(s) && s.path);
    if (!afterSub?.path) return false;
    if (afterSub.path !== subtitle.path) return true;

    // Same file path on disk: verify history shows a different subtitle download
    const { data: afterEvents } = await this.request<{ data: BazarrHistoryEvent[] }>(historyPath);
    const afterDownload = findMatchingDownloadEvent(afterEvents || [], afterSub.path, (l) => this.isWanted(l));
    if (!afterDownload?.provider || !afterDownload.subs_id) return false;
    return (
      afterDownload.provider !== download.provider || afterDownload.subs_id !== download.subs_id
    );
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
    const read = (source: ArrSource, videos: BazarrVideo[]) =>
      videos.flatMap((v) => {
        const arrId = source === 'radarr' ? v.radarrId : v.sonarrSeriesId;
        const videoId = source === 'radarr' ? v.radarrId : v.sonarrEpisodeId;
        if (!arrId || !videoId) return [];
        return (v.subtitles || []).flatMap((s) =>
          s.path
            ? [
                {
                  source,
                  arrId,
                  videoId,
                  code2: (s.code2 || '').toLowerCase(),
                  hi: Boolean(s.hi),
                  forced: Boolean(s.forced),
                  path: s.path,
                  size: s.file_size || 0,
                },
              ]
            : []
        );
      });
    return [...read('radarr', movies.data || []), ...read('sonarr', episodes)];
  }

  /** Changes the speed and start of a subtitle file. Only SRT files can be changed. */
  async retimeSubtitle(file: SubtitleFile, timing: Timing): Promise<void> {
    const changes: string[] = [];
    if (timing.fromFps !== timing.toFps) {
      changes.push(`change_FPS(from=${timing.fromFps},to=${timing.toFps})`);
    }
    const shiftMs = Math.round(timing.shiftSec * 1000);
    if (shiftMs !== 0) changes.push(`shift_offset(ms=${shiftMs})`);
    for (const action of changes) {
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
      file.source === 'sonarr'
        ? `episodes/history?episodeid=${file.videoId}`
        : `movies/history?radarrid=${file.videoId}`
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

  /**
   * Deletes a downloaded subtitle for good and lets Bazarr look for another one. False when the
   * file was not downloaded by Bazarr, which then stays untouched.
   */
  async rejectSubtitle(file: SubtitleFile): Promise<boolean> {
    const download = (await this.history(file)).find(
      (e) => e.action !== 0 && e.provider && e.subs_id && e.subtitles_path === file.path
    );
    if (!download?.provider || !download.subs_id) return false;
    const params = new URLSearchParams({
      provider: download.provider,
      subs_id: download.subs_id,
      language: file.code2,
      subtitles_path: file.path,
      ...(file.source === 'sonarr'
        ? { seriesid: String(file.arrId), episodeid: String(file.videoId) }
        : { radarrid: String(file.arrId) }),
    });
    const kind = file.source === 'sonarr' ? 'episodes' : 'movies';
    await this.request(`${kind}/blacklist?${params}`, 'POST', 180_000);
    return true;
  }

  private subtitleFileParams(file: SubtitleFile): Record<string, string> {
    return {
      language: file.code2,
      forced: String(file.forced),
      hi: String(file.hi),
      ...(file.source === 'sonarr'
        ? { seriesid: String(file.arrId), episodeid: String(file.videoId) }
        : { radarrid: String(file.arrId) }),
    };
  }

  async deleteSubtitleFile(file: SubtitleFile): Promise<void> {
    const params = new URLSearchParams({ ...this.subtitleFileParams(file), path: file.path });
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
    const res = await fetchFrom(
      'Bazarr',
      `${this.baseUrl}/api/${kind}/subtitles?${new URLSearchParams(this.subtitleFileParams(file))}`,
      { method: 'POST', headers: { 'X-Api-Key': bazarr }, body, signal: AbortSignal.timeout(60_000) }
    );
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

  /** Returns enabled Bazarr providers and their live health/throttling status. */
  async getProviders(): Promise<BazarrProviderStatus[]> {
    const [settings, provRes] = await Promise.all([
      this.request<BazarrSettings>('system/settings'),
      this.request<{ data?: { name?: string; status?: string; retry?: string }[] }>('providers'),
    ]);
    const enabled = settings.general?.enabled_providers || [];
    const byName = new Map(
      (provRes.data || [])
        .filter((p): p is { name: string; status?: string; retry?: string } => Boolean(p.name))
        .map((p) => [p.name, p])
    );
    const names = enabled.length > 0 ? enabled : Array.from(byName.keys());
    return names.map((name) => {
      const entry = byName.get(name);
      const status = entry?.status || 'Good';
      const retry = entry?.retry && entry.retry !== '-' ? entry.retry : '';
      return {
        name,
        status,
        retry,
        healthy: status.toLowerCase() === 'good',
      };
    });
  }

  /** Lists subtitles Bazarr knows for a movie or episode (embedded + external files on disk). */
  async getVideoSubtitles(
    source: ArrSource,
    arrId: number,
    episode?: EpisodeNumber
  ): Promise<{ episodeId?: number; subtitles: BazarrVideoSubtitle[] }> {
    const video = await this.findVideo(source, arrId, episode);
    if (!video) return { subtitles: [] };
    const subtitles: BazarrVideoSubtitle[] = (video.subtitles || []).map((s) => ({
      code2: (s.code2 || '').toLowerCase(),
      name: s.name || s.code2?.toUpperCase() || 'Unknown',
      forced: Boolean(s.forced),
      hi: Boolean(s.hi),
      path: s.path || null,
      embedded: !s.path,
    }));
    return { episodeId: video.sonarrEpisodeId, subtitles };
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
    return data
      .filter((c) => Boolean(c.provider && c.subtitle))
      .map((c, idx) => {
        const rawRelease = Array.isArray(c.release_info)
          ? c.release_info.filter(Boolean).join(' · ')
          : typeof c.release_info === 'string'
            ? c.release_info
            : '';
        const hi = c.hearing_impaired === true || String(c.hearing_impaired).toLowerCase() === 'true';
        const forced = c.forced === true || String(c.forced).toLowerCase() === 'true';
        return {
          id: `${c.provider}-${idx}-${(c.subtitle || '').slice(0, 16)}`,
          provider: c.provider!,
          subtitle: c.subtitle!,
          releaseInfo: rawRelease || c.provider!,
          score: typeof c.score === 'number' ? Math.round(c.score) : 0,
          language: (c.language || '').toLowerCase(),
          hi,
          forced,
          uploader: (c.uploader || '').trim(),
        };
      })
      .sort((a, b) => b.score - a.score);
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
    let endpoint: string;
    if (source === 'sonarr') {
      const video = await this.findVideo(source, arrId, episode);
      if (!video?.sonarrEpisodeId) throw new Error(UNKNOWN_EPISODE);
      params.set('seriesid', String(arrId));
      params.set('episodeid', String(video.sonarrEpisodeId));
      endpoint = `providers/episodes?${params.toString()}`;
    } else {
      params.set('radarrid', String(arrId));
      endpoint = `providers/movies?${params.toString()}`;
    }
    await this.request(endpoint, 'POST', 240_000);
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
    let endpoint: string;
    if (source === 'sonarr') {
      const video = await this.findVideo(source, arrId, episode);
      if (!video?.sonarrEpisodeId) throw new Error(UNKNOWN_EPISODE);
      params.set('seriesid', String(arrId));
      params.set('episodeid', String(video.sonarrEpisodeId));
      endpoint = `episodes/subtitles?${params.toString()}`;
    } else {
      params.set('radarrid', String(arrId));
      endpoint = `movies/subtitles?${params.toString()}`;
    }
    await this.request(endpoint, 'DELETE', 30_000);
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
    await this.resetProviderThrottle();
  }

  /** Clears the account and turns OpenSubtitles.com off. */
  async removeOpenSubtitles(): Promise<void> {
    const providers = await this.enabledProviders();
    await this.saveSettings([
      ['settings-opensubtitlescom-username', ''],
      ['settings-opensubtitlescom-password', ''],
      ...providerFields(providers.filter((p) => p !== OPENSUBTITLES)),
    ]);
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

/** One field per site; an empty value tells Bazarr the list is empty. */
function providerFields(providers: string[]): [string, string][] {
  const values = providers.length > 0 ? providers : [''];
  return values.map((p) => ['settings-general-enabled_providers', p]);
}
