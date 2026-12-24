import { AniListMedia } from './anilistMatcher.js';
import { AniListEntry, AniListStatus, planAniListUpdate } from './anilistProgress.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

export interface AniListViewer {
  id: number;
  name: string;
}

/** The user's entry for one title, with what AniList knows about that title. */
export interface AniListEntryState {
  media: AniListMedia;
  /** Null when the title is not on the user's list. */
  entry: AniListEntry | null;
}

export class AniListApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'AniListApiError';
  }
}

export interface AniListScrobbleResult {
  mediaId: number;
  title: string;
  /** The entry as it is on AniList after this call. */
  progress: number;
  status: AniListStatus | null;
  /** False when the entry was already at or past this episode and was left untouched. */
  changed: boolean;
}

const MEDIA_FIELDS = `id format episodes seasonYear startDate { year }
  title { romaji english native } synonyms coverImage { medium }`;

interface RawMedia {
  id: number;
  format: string | null;
  episodes: number | null;
  seasonYear: number | null;
  startDate: { year: number | null } | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[] | null;
  coverImage: { medium: string | null } | null;
}

function toMedia(raw: RawMedia): AniListMedia {
  return {
    id: raw.id,
    format: raw.format,
    episodes: raw.episodes,
    year: raw.startDate?.year ?? raw.seasonYear ?? null,
    title: raw.title,
    synonyms: raw.synonyms,
    cover: raw.coverImage?.medium ?? null,
  };
}

export function mediaTitle(media: AniListMedia): string {
  return media.title.english || media.title.romaji || media.title.native || `AniList ${media.id}`;
}

export class AniListClient {
  private async gql<T>(
    token: string,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<T> {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });
    const rawText = await res.text();
    let json: {
      data?: T;
      errors?: { message?: string; status?: number }[];
    } | null = null;
    try {
      json = rawText
        ? (JSON.parse(rawText) as {
            data?: T;
            errors?: { message?: string; status?: number }[];
          })
        : null;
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
      throw new Error('Invalid JSON response from AniList');
    }
    if (json.errors?.length) {
      throw new AniListApiError(
        json.errors[0]?.message || 'AniList API error',
        json.errors[0]?.status
      );
    }
    if (!json.data) throw new Error('Empty AniList response');
    return json.data;
  }

  async getViewer(token: string): Promise<AniListViewer> {
    const data = await this.gql<{ Viewer: AniListViewer }>(token, `query { Viewer { id name } }`);
    return data.Viewer;
  }

  async searchAnime(token: string, search: string): Promise<AniListMedia[]> {
    const data = await this.gql<{ Page: { media: RawMedia[] } }>(
      token,
      `query ($search: String) {
        Page(perPage: 20) {
          media(search: $search, type: ANIME, sort: SEARCH_MATCH) { ${MEDIA_FIELDS} }
        }
      }`,
      { search },
    );
    return data.Page.media.map(toMedia);
  }

  /** Reads one title and the user's entry for it. Throws when it cannot be read. */
  async getEntryState(token: string, mediaId: number): Promise<AniListEntryState> {
    const data = await this.gql<{
      Media: (RawMedia & { mediaListEntry: AniListEntry | null }) | null;
    }>(
      token,
      `query ($mediaId: Int) {
        Media(id: $mediaId, type: ANIME) {
          ${MEDIA_FIELDS}
          mediaListEntry { status progress }
        }
      }`,
      { mediaId },
    );
    if (!data.Media) throw new Error('Could not read the AniList entry');
    return { media: toMedia(data.Media), entry: data.Media.mediaListEntry };
  }

  /** The entry that continues a series, when AniList knows it. */
  async getSequel(token: string, mediaId: number): Promise<AniListEntryState | null> {
    const data = await this.gql<{
      Media: {
        relations: { edges: { relationType: string; node: { id: number; format: string } }[] };
      } | null;
    }>(
      token,
      `query ($mediaId: Int) {
        Media(id: $mediaId, type: ANIME) {
          relations { edges { relationType(version: 2) node { id format } } }
        }
      }`,
      { mediaId },
    );
    const sequel = data.Media?.relations.edges.find(
      (e) => e.relationType === 'SEQUEL' && ['TV', 'TV_SHORT', 'ONA'].includes(e.node.format),
    );
    return sequel ? this.getEntryState(token, sequel.node.id) : null;
  }

  /**
   * Saves a watched episode to the user's entry for a title already matched to it. The entry is
   * read first and only moved forward; nothing is written if it cannot be read.
   */
  async saveWatched(
    token: string,
    mediaId: number,
    watched: { episode: number; isMovie: boolean },
  ): Promise<AniListScrobbleResult> {
    const { media, entry } = await this.getEntryState(token, mediaId);
    const update = planAniListUpdate(entry, {
      episode: watched.episode,
      totalEpisodes: media.episodes,
      isMovie: watched.isMovie,
    });
    const title = mediaTitle(media);
    if (!update) {
      return {
        mediaId,
        title,
        progress: entry?.progress ?? 0,
        status: entry?.status ?? null,
        changed: false,
      };
    }

    const saved = await this.gql<{ SaveMediaListEntry: AniListEntry }>(
      token,
      `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
        SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
          status
          progress
        }
      }`,
      { mediaId, ...update },
    );
    return {
      mediaId,
      title,
      progress: saved.SaveMediaListEntry.progress,
      status: saved.SaveMediaListEntry.status,
      changed: true,
    };
  }
}
