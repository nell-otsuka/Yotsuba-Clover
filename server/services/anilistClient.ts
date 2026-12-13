import { AniListEntry, AniListStatus, planAniListUpdate } from './anilistProgress.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

export interface AniListViewer {
  id: number;
  name: string;
}

export interface AniListScrobbleResult {
  mediaId: number;
  title: string;
  /** The entry as it is on AniList after this call. */
  progress: number;
  status: AniListStatus;
  /** False when the entry was already at or past this episode and was left untouched. */
  changed: boolean;
}

export class AniListClient {
  private async gql<T>(
    token: string,
    query: string,
    variables: Record<string, unknown> = {}
  ): Promise<T> {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    const json = (await res.json()) as {
      data?: T;
      errors?: { message?: string }[];
    };
    if (!res.ok || json.errors?.length) {
      throw new Error(json.errors?.[0]?.message || `AniList API error (${res.status})`);
    }
    if (!json.data) throw new Error('Empty AniList response');
    return json.data;
  }

  async getViewer(token: string): Promise<AniListViewer> {
    const data = await this.gql<{ Viewer: AniListViewer }>(
      token,
      `query { Viewer { id name } }`
    );
    return data.Viewer;
  }

  async scrobbleAnime(
    token: string,
    opts: { title: string; episodeNumber: number; isMovie?: boolean }
  ): Promise<AniListScrobbleResult> {
    const searchData = await this.gql<{
      Page: {
        media: {
          id: number;
          episodes: number | null;
          title: { romaji?: string; english?: string };
        }[];
      };
    }>(
      token,
      `query ($search: String) {
        Page(perPage: 5) {
          media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
            id
            episodes
            title { romaji english }
          }
        }
      }`,
      { search: opts.title }
    );

    const match = searchData.Page.media[0];
    if (!match) {
      throw new Error(`No AniList match found for "${opts.title}"`);
    }

    // Read the user's entry first. If it cannot be read, nothing is written.
    const entryData = await this.gql<{ Media: { mediaListEntry: AniListEntry | null } | null }>(
      token,
      `query ($mediaId: Int) {
        Media(id: $mediaId, type: ANIME) {
          mediaListEntry { status progress }
        }
      }`,
      { mediaId: match.id }
    );
    if (!entryData.Media) throw new Error('Could not read the AniList entry');
    const entry = entryData.Media.mediaListEntry;

    const update = planAniListUpdate(entry, {
      episode: opts.episodeNumber,
      totalEpisodes: match.episodes,
      isMovie: Boolean(opts.isMovie),
    });
    const title = match.title.english || match.title.romaji || opts.title;
    if (!update) {
      return {
        mediaId: match.id,
        title,
        progress: entry?.progress ?? 0,
        status: entry?.status ?? 'PLANNING',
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
      { mediaId: match.id, ...update }
    );

    return {
      mediaId: match.id,
      title,
      progress: saved.SaveMediaListEntry.progress,
      status: saved.SaveMediaListEntry.status,
      changed: true,
    };
  }
}
