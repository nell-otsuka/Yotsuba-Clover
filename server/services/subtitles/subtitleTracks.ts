import type { EpisodeNumber } from '../bazarrClient.js';
import type { JellyfinClient, JellyfinItemDto, JellyfinMediaStreamDto } from '../jellyfinClient.js';
import { formatSubtitleLabel } from './trackLabel.js';
import {
  normalizeSubtitleCodec,
  subtitleTrackKey,
  subtitleTrackSignature,
} from '../../store/subtitleVisibilityStore.js';
import type { SubtitleVisibilityStore } from '../../store/subtitleVisibilityStore.js';
import { normalizeSubtitleLanguage } from '../../utils/languages.js';

export type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';

const FORMATS: MediaFormat[] = ['anime-series', 'anime-movie', 'movie', 'tv'];

export interface GroupedSeriesSubtitleTrack {
  signature: string;
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  forced: boolean;
  hi: boolean;
  episodeCount: number;
  hiddenCount: number;
  variantLabels: string[];
}

export interface BatchVisibilityMatch {
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  forced?: boolean;
  hi?: boolean;
}

interface GroupBucket {
  signature: string;
  label: string;
  variants: Set<string>;
  language: string;
  codec: string;
  isExternal: boolean;
  forced: boolean;
  hi: boolean;
  episodeIds: Set<string>;
  hiddenEpisodeIds: Set<string>;
}

export function parseFormat(raw: unknown): MediaFormat | null {
  return typeof raw === 'string' && FORMATS.includes(raw as MediaFormat)
    ? (raw as MediaFormat)
    : null;
}

function isBlank(raw: unknown): boolean {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

export function parseEpisode(seasonRaw: unknown, episodeRaw: unknown): EpisodeNumber | undefined {
  if (isBlank(seasonRaw) || isBlank(episodeRaw)) return undefined;
  const season = Number(seasonRaw);
  const episode = Number(episodeRaw);
  if (Number.isInteger(season) && season >= 0 && Number.isInteger(episode) && episode >= 0) {
    return { season, episode };
  }
  return undefined;
}

export function parseSeasonFilter(raw: unknown): { value: number | null; valid: boolean } {
  if (raw === undefined || raw === null || raw === '') return { value: null, valid: true };
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0) return { value: n, valid: true };
  return { value: null, valid: false };
}

const EPISODE_RANGES = /^\d{1,4}:\d{1,4}-\d{1,4}(?:,\d{1,4}:\d{1,4}-\d{1,4})*$/;

/** Reads `1:2-13,3:1-1`. Undefined when it is left out, null when it makes no sense. */
export function parseEpisodeKeys(raw: unknown): Set<string> | undefined | null {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !EPISODE_RANGES.test(raw)) return null;
  const keys = new Set<string>();
  for (const range of raw.split(',')) {
    const [season, from, to] = range.split(/[:-]/).map(Number);
    for (let number = from; number <= to; number += 1) keys.add(`${season}:${number}`);
  }
  return keys;
}

export function externalSubtitleKeys(item: JellyfinItemDto | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const s of item?.MediaSources?.[0]?.MediaStreams || []) {
    if (s.Type === 'Subtitle' && s.IsExternal) keys.add(subtitleTrackKey(s));
  }
  return keys;
}

export function candidateKey(provider: string, releaseInfo: string): string {
  return `${provider}|${releaseInfo}`;
}

function streamLabel(stream: JellyfinMediaStreamDto): string {
  return stream.DisplayTitle || stream.Title || (stream.Language || 'Unknown').toUpperCase();
}

function streamSignature(stream: JellyfinMediaStreamDto): string {
  return subtitleTrackSignature({
    label: streamLabel(stream),
    language: stream.Language || 'und',
    codec: stream.Codec || 'srt',
    isExternal: Boolean(stream.IsExternal),
    forced: Boolean(stream.IsForced),
    hi: Boolean(stream.IsHearingImpaired),
  });
}

function episodeSubtitleSignatures(
  ep: JellyfinItemDto
): { stream: JellyfinMediaStreamDto; signature: string }[] {
  const streams = ep.MediaSources?.[0]?.MediaStreams || [];
  const counts = new Map<string, number>();
  const out: { stream: JellyfinMediaStreamDto; signature: string }[] = [];
  for (const stream of streams) {
    if (stream.Type !== 'Subtitle') continue;
    const base = streamSignature(stream);
    const occurrence = (counts.get(base) || 0) + 1;
    counts.set(base, occurrence);
    out.push({ stream, signature: occurrence === 1 ? base : `${base}#${occurrence}` });
  }
  return out;
}

function createGroupBucket(stream: JellyfinMediaStreamDto, signature: string): GroupBucket {
  return {
    signature,
    label: formatSubtitleLabel(stream).label,
    variants: new Set(),
    language: normalizeSubtitleLanguage(stream.Language || 'und'),
    codec: normalizeSubtitleCodec(stream.Codec || 'srt'),
    isExternal: Boolean(stream.IsExternal),
    forced: Boolean(stream.IsForced),
    hi: Boolean(stream.IsHearingImpaired),
    episodeIds: new Set(),
    hiddenEpisodeIds: new Set(),
  };
}

function compareGroupedTracks(a: GroupedSeriesSubtitleTrack, b: GroupedSeriesSubtitleTrack): number {
  if (b.episodeCount !== a.episodeCount) return b.episodeCount - a.episodeCount;
  if (a.language !== b.language) return a.language.localeCompare(b.language);
  if (a.label !== b.label) return a.label.localeCompare(b.label);
  if (Number(a.isExternal) !== Number(b.isExternal)) {
    return Number(a.isExternal) - Number(b.isExternal);
  }
  return a.signature.localeCompare(b.signature);
}

export function groupSeriesSubtitleTracks(
  episodes: JellyfinItemDto[],
  subtitleVisibility: SubtitleVisibilityStore
): GroupedSeriesSubtitleTrack[] {
  const buckets = new Map<string, GroupBucket>();
  for (const ep of episodes) {
    for (const { stream, signature } of episodeSubtitleSignatures(ep)) {
      const bucket = buckets.get(signature) ?? createGroupBucket(stream, signature);
      buckets.set(signature, bucket);
      bucket.variants.add(streamLabel(stream));
      bucket.episodeIds.add(ep.Id);
      if (subtitleVisibility.isHidden(ep.Id, subtitleTrackKey(stream))) {
        bucket.hiddenEpisodeIds.add(ep.Id);
      }
    }
  }
  return Array.from(buckets.values())
    .map((bucket) => ({
      signature: bucket.signature,
      label: bucket.label,
      language: bucket.language,
      codec: bucket.codec,
      isExternal: bucket.isExternal,
      forced: bucket.forced,
      hi: bucket.hi,
      episodeCount: bucket.episodeIds.size,
      hiddenCount: bucket.hiddenEpisodeIds.size,
      variantLabels:
        bucket.variants.size > 1
          ? Array.from(bucket.variants).sort((a, b) => a.localeCompare(b))
          : [],
    }))
    .sort(compareGroupedTracks);
}

/** What is changed of a series: all of it, one season, or exactly these episodes. */
export interface SeriesPart {
  season: number | null;
  /** As `<season>:<number>`. */
  episodes?: Set<string>;
}

async function fetchScopedEpisodes(
  jellyfin: JellyfinClient,
  session: { userId: string; jellyfinToken: string },
  seriesJellyfinId: string,
  { season, episodes: only }: SeriesPart
): Promise<JellyfinItemDto[]> {
  const episodes = await jellyfin.getSeriesEpisodes(
    session.userId,
    session.jellyfinToken,
    seriesJellyfinId
  );
  const isIn = (ep: JellyfinItemDto) => {
    const own = ep.ParentIndexNumber ?? 1;
    return (season === null || own === season) && (!only || only.has(`${own}:${ep.IndexNumber}`));
  };
  return episodes.filter(isIn);
}

export async function loadSeriesSubtitleState(
  deps: { jellyfin: JellyfinClient; subtitleVisibility: SubtitleVisibilityStore },
  session: { userId: string; jellyfinToken: string },
  seriesJellyfinId: string,
  part: SeriesPart
) {
  const scoped = await fetchScopedEpisodes(deps.jellyfin, session, seriesJellyfinId, part);
  return { totalEpisodes: scoped.length, tracks: groupSeriesSubtitleTracks(scoped, deps.subtitleVisibility) };
}

export async function applySeriesVisibilityBatch(
  deps: { jellyfin: JellyfinClient; subtitleVisibility: SubtitleVisibilityStore },
  session: { userId: string; jellyfinToken: string },
  input: SeriesPart & {
    seriesJellyfinId: string;
    signature?: string;
    match?: BatchVisibilityMatch;
    hidden: boolean;
  }
) {
  const scoped = await fetchScopedEpisodes(deps.jellyfin, session, input.seriesJellyfinId, input);
  const targetSig =
    input.signature ||
    subtitleTrackSignature({
      label: input.match!.label,
      language: input.match!.language,
      codec: input.match!.codec,
      isExternal: input.match!.isExternal,
      forced: Boolean(input.match!.forced),
      hi: Boolean(input.match!.hi),
    });

  const updates: { itemId: string; trackKey: string }[] = [];
  let matchedEpisodes = 0;
  for (const ep of scoped) {
    let epMatched = false;
    for (const { stream, signature } of episodeSubtitleSignatures(ep)) {
      if (signature === targetSig) {
        updates.push({ itemId: ep.Id, trackKey: subtitleTrackKey(stream) });
        epMatched = true;
      }
    }
    if (epMatched) matchedEpisodes += 1;
  }
  deps.subtitleVisibility.setHiddenBatch(updates, input.hidden);
  return { matchedEpisodes, totalEpisodes: scoped.length };
}
