const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

export interface AniListViewer {
  id: number;
  name: string;
}

export interface AniListScrobbleResult {
  mediaId: number;
  title: string;
  progress: number;
  status: 'CURRENT' | 'COMPLETED';
}

export function computeAniListStatus(
  progress: number,
  totalEpisodes?: number | null,
  isMovie?: boolean
): 'CURRENT' | 'COMPLETED' {
  if (isMovie) return 'COMPLETED';
  if (totalEpisodes && totalEpisodes > 0 && progress >= totalEpisodes) return 'COMPLETED';
  return 'CURRENT';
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

    const progress = opts.isMovie ? 1 : Math.max(1, Math.floor(opts.episodeNumber));
    const status = computeAniListStatus(progress, match.episodes, opts.isMovie);

    await this.gql(
      token,
      `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
        SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
          id
          progress
          status
        }
      }`,
      { mediaId: match.id, progress, status }
    );

    return {
      mediaId: match.id,
      title: match.title.english || match.title.romaji || opts.title,
      progress,
      status,
    };
  }
}
