import type { ListEntry } from './anilistLibraryMatch.js';
import { AniListMedia, normalizeTitle } from './anilistMatcher.js';
import type { AniListStatus } from './anilistProgress.js';
import { AniListApiError } from './anilistRequest.js';

const LIST_CHUNK = 500;
export const MAX_LIST_CHUNKS = 40;

const MEDIA_FIELDS = `id format episodes seasonYear
  startDate { year month day } endDate { year month day }
  title { romaji english native } synonyms coverImage { medium }`;

const LIST_ENTRY_FIELDS = `mediaId status progress updatedAt
  completedAt { year month day }
  media {
    id format episodes seasonYear startDate { year month day }
    title { romaji english native } synonyms coverImage { medium }
    relations { edges { relationType(version: 2) node { id type } } }
  }`;

export const VIEWER_QUERY = `query { Viewer { id name } }`;

export const LIST_QUERY = `query ($userId: Int, $chunk: Int) {
  MediaListCollection(userId: $userId, type: ANIME, chunk: $chunk, perChunk: ${LIST_CHUNK}) {
    hasNextChunk
    lists {
      entries { ${LIST_ENTRY_FIELDS} }
    }
  }
}`;

export const SEARCH_QUERY = `query ($search: String) {
  Page(perPage: 20) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) { ${MEDIA_FIELDS} }
  }
}`;

export const MEDIA_QUERY = `query ($ids: [Int]) {
  Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${MEDIA_FIELDS} } }
}`;

export const ENTRY_STATE_QUERY = `query ($mediaId: Int) {
  Media(id: $mediaId, type: ANIME) {
    ${MEDIA_FIELDS}
    mediaListEntry { status progress repeat score }
  }
  Viewer { mediaListOptions { scoreFormat } }
}`;

export const SEQUEL_QUERY = `query ($mediaId: Int) {
  Media(id: $mediaId, type: ANIME) {
    relations { edges { relationType(version: 2) node { id format } } }
  }
}`;

export const REMOVE_QUERY = `query ($mediaId: Int) {
  Media(id: $mediaId, type: ANIME) { mediaListEntry { id } }
}`;

export const REMOVE_MUTATION = `mutation ($id: Int) {
  DeleteMediaListEntry(id: $id) { deleted }
}`;

export const SAVE_ENTRY_MUTATION = `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus, $repeat: Int, $score: Float) {
  SaveMediaListEntry(
    mediaId: $mediaId, progress: $progress, status: $status, repeat: $repeat, score: $score
  ) { repeat score ${LIST_ENTRY_FIELDS} }
}`;

export interface RawDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

export interface RawMedia {
  id: number;
  format: string | null;
  episodes: number | null;
  seasonYear: number | null;
  startDate: Partial<RawDate> | null;
  endDate?: RawDate | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[] | null;
  coverImage: { medium: string | null } | null;
}

export interface RawListEntry {
  mediaId: number;
  status: AniListStatus;
  progress: number | null;
  /** Seconds since 1970. */
  updatedAt: number | null;
  completedAt: RawDate | null;
  media: RawMedia & {
    startDate: RawDate | null;
    relations: { edges: { relationType: string; node: { id: number; type: string } }[] };
  };
}

/** `2021-01-08`, or undefined when the day is not known. */
function toDay(date?: Partial<RawDate> | null): string | undefined {
  if (!date?.year || !date.month || !date.day) return undefined;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.year}-${two(date.month)}-${two(date.day)}`;
}

export function mediaTitle(media: AniListMedia): string {
  return media.title.english || media.title.romaji || media.title.native || `AniList ${media.id}`;
}

export function toMedia(raw: RawMedia): AniListMedia {
  return {
    id: raw.id,
    format: raw.format,
    episodes: raw.episodes,
    year: raw.startDate?.year ?? raw.seasonYear ?? null,
    startDate: toDay(raw.startDate),
    endDate: toDay(raw.endDate),
    title: raw.title,
    synonyms: raw.synonyms,
    cover: raw.coverImage?.medium ?? null,
  };
}

export function toListEntry(raw: RawListEntry): ListEntry {
  const media = toMedia(raw.media);
  const finished = toDay(raw.completedAt);
  return {
    id: raw.mediaId,
    status: raw.status,
    progress: raw.progress ?? 0,
    // Without any date, it was some time ago
    seenAt: finished
      ? `${finished}T12:00:00.000Z`
      : new Date((raw.updatedAt || 946_684_800) * 1000).toISOString(),
    title: mediaTitle(media),
    cover: media.cover ?? null,
    names: [media.title.romaji, media.title.english, media.title.native, ...(media.synonyms || [])]
      .filter((name): name is string => Boolean(name))
      .map(normalizeTitle)
      .filter(Boolean),
    format: media.format,
    episodes: media.episodes,
    year: media.year,
    startDate: media.startDate,
    neighbours: raw.media.relations.edges
      .filter((e) => e.node.type === 'ANIME' && ['PREQUEL', 'SEQUEL'].includes(e.relationType))
      .map((e) => e.node.id),
  };
}

interface AniListEnvelope<T> {
  data?: T;
  errors?: { message?: string; status?: number }[];
}

export async function parseAniListResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  let json: AniListEnvelope<T> | null = null;
  try {
    json = rawText ? (JSON.parse(rawText) as AniListEnvelope<T>) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new AniListApiError(
      json?.errors?.[0]?.message || `AniList API error (${res.status})`,
      res.status
    );
  }
  if (!json) {
    throw new AniListApiError('AniList sent an answer that cannot be read');
  }
  if (json.errors?.length) {
    throw new AniListApiError(
      json.errors[0]?.message || 'AniList API error',
      json.errors[0]?.status
    );
  }
  if (!json.data) throw new AniListApiError('AniList sent an empty answer');
  return json.data;
}
