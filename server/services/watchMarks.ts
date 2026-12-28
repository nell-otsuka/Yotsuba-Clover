import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import { AniListHistory, toTitle } from './anilistHistory.js';
import { findSavedPart, SavedPart } from './anilistParts.js';
import type { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import type { Rewatches } from './rewatches.js';

const MARKS_AT_ONCE = 6;
/** The answer does not wait longer than this for AniList. */
const ANILIST_WAIT_MS = 4_000;

interface User {
  userId: string;
  jellyfinToken: string;
}

/** Everything of a title, one of its seasons, or single episodes. */
export interface MarkChoice {
  watched: boolean;
  season?: number;
  episodes?: { season: number; number: number }[];
}

interface WatchMarksDeps {
  jellyfin: Pick<JellyfinClient, 'getItem' | 'getSeriesEpisodes' | 'setPlayed'>;
  profiles: UserProfileStore;
  anilist: Pick<AniListClient, 'saveWatched'>;
  history: AniListHistory;
  rewatches: Rewatches;
}

/** Saves on AniList that an episode was seen, in the rewatch when it belongs to one. */
export async function saveSeen(
  { anilist, history, rewatches }: Pick<WatchMarksDeps, 'anilist' | 'history' | 'rewatches'>,
  user: { userId: string; anilistToken: string },
  seasonKey: string,
  part: SavedPart & { match: { mediaId: number } },
  episodeNumber: number,
  isMovie: boolean
): Promise<AniListScrobbleResult> {
  const { mediaId } = part.match;
  const episode = episodeNumber - part.startsAt + 1;
  const again = await rewatches.saveEpisode(user.userId, seasonKey, mediaId, episode);
  if (again) return again;
  const result = await anilist.saveWatched(user.anilistToken, mediaId, { episode, isMovie });
  history.noteSaved(user.userId, mediaId, result);
  return result;
}

const seasonOf = (item: JellyfinItemDto) => item.ParentIndexNumber ?? 1;
const lastNumberOf = (item: JellyfinItemDto) =>
  Math.max(item.IndexNumber ?? 1, item.IndexNumberEnd ?? 0);

function pickItems(items: JellyfinItemDto[], { season, episodes }: MarkChoice): JellyfinItemDto[] {
  if (episodes) {
    return items.filter((item) =>
      episodes.some(
        (ep) =>
          ep.season === seasonOf(item) &&
          ep.number >= (item.IndexNumber ?? 1) &&
          ep.number <= lastNumberOf(item)
      )
    );
  }
  if (season !== undefined) return items.filter((item) => seasonOf(item) === season);
  // Specials are watched on the side, so a title is watched without them
  const regular = items.filter((item) => seasonOf(item) > 0);
  return regular.length > 0 ? regular : items;
}

/** Marks as watched or not watched by hand, without playing anything. */
export class WatchMarks {
  constructor(private readonly deps: WatchMarksDeps) {}

  /** Answers with null when nothing of it is installed. */
  async mark(
    user: User,
    itemId: string,
    choice: MarkChoice
  ): Promise<{ aniListFailed: boolean } | null> {
    const { userId, jellyfinToken } = user;
    const { jellyfin, rewatches, history } = this.deps;
    const title = await jellyfin.getItem(userId, jellyfinToken, itemId);
    const isMovie = title.Type === 'Movie';
    const all = isMovie
      ? [title]
      : (await jellyfin.getSeriesEpisodes(userId, jellyfinToken, itemId)).filter(
          (item) => item.LocationType !== 'Virtual'
        );
    const chosen = isMovie ? all : pickItems(all, choice);
    if (chosen.length === 0) return null;

    const { watched } = choice;
    const now = new Date().toISOString();
    // A rewatch has its own progress. What was seen before it stays seen
    const again = await rewatches.mark(user, itemId, all, chosen, watched, now);
    const isOpen = ({ UserData }: JellyfinItemDto) =>
      watched ? !UserData?.Played : Boolean(UserData?.Played || UserData?.PlaybackPositionTicks);
    const changed = chosen.filter((item) => isOpen(item) && (watched || !again.has(item.Id)));
    if (!watched) history.keepUnseen(userId, title, all, changed);
    const queue = [...changed];
    const work = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        await jellyfin.setPlayed(userId, jellyfinToken, item.Id, watched ? now : null);
      }
    };
    await Promise.all(Array.from({ length: MARKS_AT_ONCE }, work));
    if (!watched) return { aniListFailed: false };

    const saved = this.saveOnAniList(
      user,
      title,
      all,
      chosen.filter((item) => changed.includes(item) || again.has(item.Id))
    ).then(
      () => false,
      (err) => {
        console.warn('[anilist] could not save what was marked:', err);
        return true;
      }
    );
    const isSlow = new Promise<boolean>((done) => setTimeout(done, ANILIST_WAIT_MS, false).unref());
    return { aniListFailed: await Promise.race([saved, isSlow]) };
  }

  /** The last episode of every entry says how far it is. Never takes progress back. */
  private async saveOnAniList(
    { userId }: User,
    title: JellyfinItemDto,
    all: JellyfinItemDto[],
    seen: JellyfinItemDto[]
  ): Promise<void> {
    const { anilistConnected, anilistToken, anilistAutoSync } = this.deps.profiles.getPrefs(userId);
    if (!anilistConnected || !anilistToken || !anilistAutoSync) return;
    const { key, id, isMovie } = toTitle(title, all);
    const matches = this.deps.profiles.getAniListMatches(userId);
    const last = new Map<number, { seasonKey: string; part: SavedPart; number: number }>();
    for (const item of seen) {
      const season = isMovie ? 1 : seasonOf(item);
      const number = isMovie ? 1 : lastNumberOf(item);
      const seasonKey = `${key}:${season}`;
      const part = findSavedPart(matches, seasonKey, `${id}:${season}`, number);
      const mediaId = part?.match.mediaId;
      if (!part || !mediaId || number < 1) continue;
      if (number > (last.get(mediaId)?.number ?? 0)) last.set(mediaId, { seasonKey, part, number });
    }
    for (const [mediaId, { seasonKey, part, number }] of last) {
      await saveSeen(
        this.deps,
        { userId, anilistToken },
        seasonKey,
        { ...part, match: { ...part.match, mediaId } },
        number,
        isMovie
      );
    }
  }
}
