import type { ArrSource } from '../arrRequest.js';
import type { Timing } from './subtitleFit.js';

export interface BazarrVideo {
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

export interface RawBazarrCandidate {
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

export interface BazarrHistoryEvent {
  action?: number;
  provider?: string | null;
  subs_id?: string | null;
  subtitles_path?: string | null;
  language?: { code2?: string; forced?: boolean } | null;
}

export interface OpenSubtitlesState {
  /** The saved username, when an account is set and turned on. */
  username: string | null;
  /** Bazarr's last sign-in to it failed. */
  loginFailed: boolean;
}

export interface BazarrSettings {
  general?: { enabled_providers?: string[] };
  opensubtitlescom?: { username?: string };
}

export interface EpisodeNumber {
  season: number;
  episode: number;
}

export function findMatchingDownloadEvent(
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

export function buildBlacklistQuery(opts: {
  source: ArrSource;
  arrId: number;
  videoId: number;
  provider: string;
  subsId: string;
  language: string;
  subtitlePath: string;
}): string {
  const params = new URLSearchParams({
    provider: opts.provider,
    subs_id: opts.subsId,
    language: opts.language,
    subtitles_path: opts.subtitlePath,
    ...(opts.source === 'sonarr'
      ? { seriesid: String(opts.arrId), episodeid: String(opts.videoId) }
      : { radarrid: String(opts.arrId) }),
  });
  const kind = opts.source === 'sonarr' ? 'episodes' : 'movies';
  return `${kind}/blacklist?${params}`;
}

export function extractSubtitleFiles(source: ArrSource, videos: BazarrVideo[]): SubtitleFile[] {
  return videos.flatMap((v) => {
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
}

export function mapProviderStatuses(
  settings: BazarrSettings,
  providers: { name?: string; status?: string; retry?: string }[]
): BazarrProviderStatus[] {
  const enabled = settings.general?.enabled_providers || [];
  const byName = new Map(
    providers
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

export function mapVideoSubtitles(
  subtitles: BazarrVideo['subtitles'] = []
): BazarrVideoSubtitle[] {
  return subtitles.map((s) => ({
    code2: (s.code2 || '').toLowerCase(),
    name: s.name || s.code2?.toUpperCase() || 'Unknown',
    forced: Boolean(s.forced),
    hi: Boolean(s.hi),
    path: s.path || null,
    embedded: !s.path,
  }));
}

function parseBoolFlag(value: string | boolean | undefined): boolean {
  return value === true || String(value).toLowerCase() === 'true';
}

export function mapManualCandidates(data: RawBazarrCandidate[]): ManualSubtitleCandidate[] {
  return data
    .filter((c) => Boolean(c.provider && c.subtitle))
    .map((c, idx) => {
      const rawRelease = Array.isArray(c.release_info)
        ? c.release_info.filter(Boolean).join(' · ')
        : typeof c.release_info === 'string'
          ? c.release_info
          : '';
      return {
        id: `${c.provider}-${idx}-${(c.subtitle || '').slice(0, 16)}`,
        provider: c.provider!,
        subtitle: c.subtitle!,
        releaseInfo: rawRelease || c.provider!,
        score: typeof c.score === 'number' ? Math.round(c.score) : 0,
        language: (c.language || '').toLowerCase(),
        hi: parseBoolFlag(c.hearing_impaired),
        forced: parseBoolFlag(c.forced),
        uploader: (c.uploader || '').trim(),
      };
    })
    .sort((a, b) => b.score - a.score);
}

const OPENSUBTITLES = 'opensubtitlescom';

/** One field per site; an empty value tells Bazarr the list is empty. */
function providerFields(providers: string[]): [string, string][] {
  const values = providers.length > 0 ? providers : [''];
  return values.map((p) => ['settings-general-enabled_providers', p]);
}

export function hasAllWantedSubtitles(
  source: ArrSource,
  data: BazarrVideo[],
  episodeIds: number[],
  isWanted: (subtitle?: { code2?: string; forced?: boolean } | null) => boolean
): boolean {
  const videos =
    source === 'sonarr' ? data.filter((v) => episodeIds.includes(v.sonarrEpisodeId ?? -1)) : data;
  const isComplete = source === 'radarr' ? videos.length > 0 : videos.length === episodeIds.length;
  return isComplete && videos.every((v) => v.subtitles?.some((s) => isWanted(s)));
}

export function buildRetimeActions(timing: Timing): string[] {
  const changes: string[] = [];
  if (timing.fromFps !== timing.toFps) {
    changes.push(`change_FPS(from=${timing.fromFps},to=${timing.toFps})`);
  }
  const shiftMs = Math.round(timing.shiftSec * 1000);
  if (shiftMs !== 0) changes.push(`shift_offset(ms=${shiftMs})`);
  return changes;
}

export function buildSubtitleFileParams(file: SubtitleFile): Record<string, string> {
  return {
    language: file.code2,
    forced: String(file.forced),
    hi: String(file.hi),
    ...(file.source === 'sonarr'
      ? { seriesid: String(file.arrId), episodeid: String(file.videoId) }
      : { radarrid: String(file.arrId) }),
  };
}

export function buildOpenSubtitlesState(
  settings: BazarrSettings,
  providers: { name?: string; status?: string }[]
): OpenSubtitlesState {
  const username = settings.opensubtitlescom?.username?.trim() || '';
  const isOn = (settings.general?.enabled_providers || []).includes(OPENSUBTITLES);
  const status = providers.find((p) => p.name === OPENSUBTITLES)?.status;
  return {
    username: isOn && username ? username : null,
    loginFailed: isOn && status === 'AuthenticationError',
  };
}

export function buildOpenSubtitlesFields(
  providers: string[],
  username: string,
  password: string,
  enable: boolean
): [string, string][] {
  const next = providers.filter((p) => p !== OPENSUBTITLES);
  if (enable) next.push(OPENSUBTITLES);
  return [
    ['settings-opensubtitlescom-username', username],
    ['settings-opensubtitlescom-password', password],
    ...providerFields(next),
  ];
}
