import type { ListEntry } from './anilistLibraryMatch.js';
import type { AniListMedia } from './anilistMatcher.js';
import {
  AniListEdit,
  AniListEntry,
  AniListScoreFormat,
  AniListStatus,
  AniListUpdate,
  planAniListEdit,
  planAniListUpdate,
} from './anilistProgress.js';
import {
  ENTRY_STATE_QUERY,
  LIST_QUERY,
  MAX_LIST_CHUNKS,
  MEDIA_QUERY,
  mediaTitle,
  parseAniListResponse,
  RawListEntry,
  RawMedia,
  REMOVE_MUTATION,
  REMOVE_QUERY,
  SAVE_ENTRY_MUTATION,
  SEARCH_QUERY,
  SEQUEL_QUERY,
  toListEntry,
  toMedia,
  VIEWER_QUERY,
} from './anilistQueries.js';
import { AniListApiError, fetchAniList } from './anilistRequest.js';

export { mediaTitle };

export interface AniListViewer {
  id: number;
  name: string;
}

/** The user's entry for one title, with what AniList knows about that title. */
export interface AniListEntryState {
  media: AniListMedia;
  /** Null when the title is not on the user's list. */
  entry: AniListEntry | null;
  scoreFormat?: AniListScoreFormat;
}

/** Answers come in bursts of the same titles, and how long they are hardly ever changes. */
const EPISODES_FRESH_MS = 10 * 60_000;

export interface AniListScrobbleResult {
  mediaId: number;
  title: string;
  /** The entry as it is on AniList after this call. */
  progress: number;
  status: AniListStatus | null;
  repeat?: number;
  score?: number;
  /** The entry for the copy of the list. Only when it was changed. */
  listed?: ListEntry;
  /** False when the entry was already at or past this episode and was left untouched. */
  changed: boolean;
}

export class AniListClient {
  private readonly episodes = new Map<number, { count: number | null; at: number }>();

  private async gql<T>(
    token: string,
    query: string,
    variables: Record<string, unknown> = {},
    { timeoutMs = 15_000, isPatient = false } = {}
  ): Promise<T> {
    const res = await fetchAniList({ query, variables, timeoutMs, token, isPatient });
    return parseAniListResponse<T>(res);
  }

  async getViewer(token: string): Promise<AniListViewer> {
    const data = await this.gql<{ Viewer: AniListViewer }>(token, VIEWER_QUERY);
    return data.Viewer;
  }

  /** The whole anime list of a user. Throws when any part of it cannot be read. */
  async getList(token: string): Promise<ListEntry[]> {
    const { id } = await this.getViewer(token);
    // An entry is there once for its status and once for every custom list it is on
    const entries = new Map<number, ListEntry>();
    for (let chunk = 1; chunk <= MAX_LIST_CHUNKS; chunk += 1) {
      const data = await this.gql<{
        MediaListCollection: { hasNextChunk: boolean; lists: { entries: RawListEntry[] }[] };
      }>(token, LIST_QUERY, { userId: id, chunk }, { timeoutMs: 30_000 });
      for (const raw of data.MediaListCollection.lists.flatMap((list) => list.entries)) {
        entries.set(raw.mediaId, toListEntry(raw));
      }
      if (!data.MediaListCollection.hasNextChunk) break;
    }
    return [...entries.values()];
  }

  async searchAnime(token: string, search: string): Promise<AniListMedia[]> {
    const data = await this.gql<{ Page: { media: RawMedia[] } }>(token, SEARCH_QUERY, { search });
    return data.Page.media.map(toMedia);
  }

  /** Reads several titles at once, at most 50. */
  async getMedia(token: string, ids: number[]): Promise<AniListMedia[]> {
    const data = await this.gql<{ Page: { media: RawMedia[] } }>(token, MEDIA_QUERY, { ids });
    return data.Page.media.map(toMedia);
  }

  /** Reads one title and the user's entry for it. Throws when it cannot be read. */
  async getEntryState(
    token: string,
    mediaId: number,
    isPatient = false
  ): Promise<AniListEntryState> {
    const data = await this.gql<{
      Media: (RawMedia & { mediaListEntry: AniListEntry | null }) | null;
      Viewer?: { mediaListOptions: { scoreFormat: AniListScoreFormat } | null } | null;
    }>(token, ENTRY_STATE_QUERY, { mediaId }, { isPatient });
    if (!data.Media) throw new AniListApiError('Could not read the AniList entry');
    if (this.episodes.size > 500) this.episodes.clear();
    this.episodes.set(mediaId, { count: data.Media.episodes, at: Date.now() });
    return {
      media: toMedia(data.Media),
      entry: data.Media.mediaListEntry,
      scoreFormat: data.Viewer?.mediaListOptions?.scoreFormat,
    };
  }

  /** The entry that continues a series, when AniList knows it. */
  async getSequel(token: string, mediaId: number): Promise<AniListEntryState | null> {
    const data = await this.gql<{
      Media: {
        relations: { edges: { relationType: string; node: { id: number; format: string } }[] };
      } | null;
    }>(token, SEQUEL_QUERY, { mediaId });
    const sequel = data.Media?.relations.edges.find(
      (e) => e.relationType === 'SEQUEL' && ['TV', 'TV_SHORT', 'ONA'].includes(e.node.format)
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
    watched: { episode: number; isMovie: boolean }
  ): Promise<AniListScrobbleResult> {
    return this.change(token, mediaId, (entry, media) =>
      planAniListUpdate(entry, { ...watched, totalEpisodes: media.episodes })
    );
  }

  /**
   * Saves how far a rewatch is. `onCount` gets the number of rewatches before anything is written.
   * When AniList already says something newer, that stays.
   */
  async saveRewatch(
    token: string,
    mediaId: number,
    rewatch: {
      progress: number;
      isMovie: boolean;
      isStarted?: boolean;
      isStopped?: boolean;
      repeat?: number;
    },
    onCount: (repeat: number) => void
  ): Promise<AniListScrobbleResult> {
    return this.change(token, mediaId, (entry, media) => {
      const repeat = entry?.repeat ?? 0;
      if (rewatch.isStopped) {
        if (entry?.status !== 'REPEATING') return null;
        return { status: 'COMPLETED', progress: media.episodes ?? entry.progress };
      }
      // Counted already, only the answer was lost. Otherwise the user raised the number on AniList
      const isCounted = rewatch.repeat !== undefined && repeat > rewatch.repeat;
      if (isCounted && entry?.status === 'COMPLETED') return null;
      onCount(repeat);
      return planAniListUpdate(entry, {
        episode: rewatch.progress,
        totalEpisodes: media.episodes,
        isMovie: rewatch.isMovie && rewatch.progress > 0,
        isRewatch: !rewatch.isStarted,
      });
    });
  }

  /** Saves what the user set by hand. Only asks once for a title that was just looked at. */
  async saveEdit(
    token: string,
    mediaId: number,
    edit: AniListEdit
  ): Promise<AniListScrobbleResult> {
    const known = this.episodes.get(mediaId);
    const isKnown = known && Date.now() - known.at < EPISODES_FRESH_MS;
    const episodes = isKnown
      ? known.count
      : (await this.getEntryState(token, mediaId, true)).media.episodes;
    return this.write(token, mediaId, planAniListEdit(edit, episodes));
  }

  /** Takes a title off the user's list. */
  async removeEntry(token: string, mediaId: number): Promise<void> {
    const data = await this.gql<{ Media: { mediaListEntry: { id: number } | null } | null }>(
      token,
      REMOVE_QUERY,
      { mediaId },
      { isPatient: true }
    );
    if (!data.Media) throw new AniListApiError('Could not read the AniList entry');
    if (!data.Media.mediaListEntry) return;
    await this.gql(
      token,
      REMOVE_MUTATION,
      { id: data.Media.mediaListEntry.id },
      { isPatient: true }
    );
  }

  /** Reads an entry, and writes what `plan` wants to change. */
  private async change(
    token: string,
    mediaId: number,
    plan: (entry: AniListEntry | null, media: AniListMedia) => AniListUpdate | null
  ): Promise<AniListScrobbleResult> {
    const { media, entry } = await this.getEntryState(token, mediaId, true);
    const update = plan(entry, media);
    if (!update) {
      return {
        mediaId,
        title: mediaTitle(media),
        progress: entry?.progress ?? 0,
        status: entry?.status ?? null,
        changed: false,
      };
    }
    return this.write(token, mediaId, update);
  }

  private async write(
    token: string,
    mediaId: number,
    update: AniListUpdate
  ): Promise<AniListScrobbleResult> {
    const { SaveMediaListEntry: saved } = await this.gql<{
      SaveMediaListEntry: AniListEntry & RawListEntry;
    }>(token, SAVE_ENTRY_MUTATION, { mediaId, ...update }, { isPatient: true });
    return {
      mediaId,
      title: mediaTitle(toMedia(saved.media)),
      progress: saved.progress,
      status: saved.status,
      repeat: saved.repeat,
      score: saved.score,
      listed: toListEntry(saved),
      changed: true,
    };
  }
}
