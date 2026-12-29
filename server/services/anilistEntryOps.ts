import { matchOfCard, readCardKey } from './anilistCards.js';
import type { AniListClient } from './anilistClient.js';
import type { AniListHistory } from './anilistHistory.js';
import { isSpecialsKey, listSavedParts, findSavedPart } from './anilistParts.js';
import type { SavedPart } from './anilistParts.js';
import type { AniListEdit } from './anilistProgress.js';
import { MATCH_KEY, readLegacyKey } from './anilistQuery.js';
import { joinEntries, splitEdit } from './anilistSeason.js';
import type { SeasonPart } from './anilistSeason.js';
import type { Rewatches } from './rewatches.js';
import { saveSeen } from './watchMarks.js';
import type { WatchedSaves } from './watchedSaves.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { SessionRecord } from '../types.js';

export interface AniListEntryDeps {
  anilist: AniListClient;
  profiles: UserProfileStore;
  history: AniListHistory;
  rewatches: Rewatches;
  saves: Pick<WatchedSaves, 'save' | 'forget' | 'sendNow'>;
}

export interface ManualEntryEditInput {
  mediaId: number;
  edit: AniListEdit;
  itemId?: string;
  body: Record<string, unknown>;
}

export function offsetOf(part: SavedPart, parts: SavedPart[]): number {
  return part.startsAt - parts[0].startsAt;
}

/** The entries of a season that AniList has in several parts. Otherwise there is nothing to join. */
export function listParts(
  profiles: UserProfileStore,
  userId: string,
  key: string,
  legacyKey: string | undefined
): SavedPart[] {
  if (isSpecialsKey(key)) return [];
  const parts = listSavedParts(profiles.getAniListMatches(userId), key, legacyKey);
  return parts.length > 1 && parts.every(({ match }) => match.mediaId) ? parts : [];
}

/** Checks the token with AniList, then saves it for the user. */
export async function connectAniList(
  deps: AniListEntryDeps,
  userId: string,
  token: string,
  name?: string
): Promise<string> {
  const username = name ?? (await deps.anilist.getViewer(token)).name;
  if (deps.profiles.getPrefs(userId).anilistUsername !== username) {
    deps.history.forgetList(userId);
    deps.rewatches.forgetEntries(userId);
  }
  deps.profiles.updatePrefs(userId, {
    anilistConnected: true,
    anilistUsername: username,
    anilistToken: token,
  });
  deps.saves.sendNow();
  return username;
}

export function disconnectAniList(
  deps: Pick<AniListEntryDeps, 'profiles' | 'history' | 'rewatches'>,
  userId: string
): void {
  deps.profiles.updatePrefs(userId, {
    anilistConnected: false,
    anilistUsername: undefined,
    anilistToken: undefined,
    anilistHistory: undefined,
  });
  deps.history.forgetList(userId);
  deps.rewatches.forgetEntries(userId);
}

/** Whether a title of the user has this entry, so that it can be changed. */
export function isOwnEntry(
  profiles: UserProfileStore,
  userId: string,
  mediaId: number,
  key: unknown
): boolean {
  const matches = profiles.getAniListMatches(userId);
  const card = typeof key === 'string' && readCardKey(key);
  if (card) return matchOfCard(matches, card).mediaId === mediaId;
  return Object.values(matches).some((match) => match.mediaId === mediaId);
}

/** The parts of the season that an entry stands for, or only the entry itself. */
function readSeasonParts(
  profiles: UserProfileStore,
  userId: string,
  mediaId: number,
  from: Record<string, unknown>
): SavedPart[] {
  const { key, legacyKey } = from;
  if (typeof key !== 'string' || !MATCH_KEY.test(key)) return [];
  const parts = listParts(profiles, userId, key, readLegacyKey(key, legacyKey));
  return parts.some(({ match }) => match.mediaId === mediaId) ? parts : [];
}

export async function saveManualEntryEdit(
  deps: AniListEntryDeps,
  session: SessionRecord,
  token: string,
  input: ManualEntryEditInput
) {
  const { mediaId, edit, itemId, body } = input;
  const save = async (id: number, next: AniListEdit) => {
    const saved = await deps.anilist.saveEdit(token, id, next);
    deps.saves.forget(session.userId, id);
    deps.history.noteSaved(session.userId, id, saved);
    return saved;
  };
  const season = readSeasonParts(deps.profiles, session.userId, mediaId, body);
  if (season.length === 0) {
    const { status, progress, repeat, score } = await deps.rewatches.change(
      session,
      [mediaId],
      itemId,
      () => save(mediaId, edit)
    );
    return { status, progress, repeat, score };
  }
  const parts = await Promise.all(
    season.map(async (part): Promise<SeasonPart> => {
      const { media, entry } = await deps.anilist.getEntryState(token, part.match.mediaId!, true);
      return { mediaId: media.id, offset: offsetOf(part, season), episodes: media.episodes, entry };
    })
  );
  const { edits, seen } = splitEdit(edit, parts);
  await deps.rewatches.change(
    session,
    parts.map((part) => part.mediaId),
    itemId,
    async () => {
      for (const part of parts) {
        const next = edits.get(part.mediaId);
        if (!next) continue;
        const { status, progress, repeat, score } = await save(part.mediaId, next);
        part.entry = status && { status, progress, repeat, score };
      }
      return { status: edit.status };
    },
    seen
  );
  return joinEntries(parts);
}

export async function removeManualEntry(
  deps: AniListEntryDeps,
  session: SessionRecord,
  token: string,
  mediaId: number,
  query: Record<string, unknown>
): Promise<void> {
  const season = readSeasonParts(deps.profiles, session.userId, mediaId, query);
  const ids = season.length > 0 ? season.map(({ match }) => match.mediaId!) : [mediaId];
  await deps.rewatches.change(session, ids, undefined, async () => {
    for (const id of ids) {
      await deps.anilist.removeEntry(token, id);
      deps.saves.forget(session.userId, id);
      deps.history.noteRemoved(session.userId, id);
    }
    return { status: null };
  });
}

export async function scrobbleWatchedEpisode(
  deps: AniListEntryDeps,
  userId: string,
  input: { key: string; legacyKey?: string; episodeNumber: number; isMovie: boolean }
) {
  const part = findSavedPart(
    deps.profiles.getAniListMatches(userId),
    input.key,
    input.legacyKey,
    input.episodeNumber
  );
  const mediaId = part?.match.mediaId;
  if (!part || !mediaId) return null;

  const season = listParts(deps.profiles, userId, input.key, input.legacyKey);
  let result = await saveSeen(
    deps,
    userId,
    input.key,
    { ...part, match: { ...part.match, mediaId } },
    input.episodeNumber,
    input.isMovie
  );
  if (season.length > 0) {
    const [{ match }] = season;
    result = {
      ...result,
      title: match.title ?? result.title,
      progress: result.progress + offsetOf(part, season),
    };
  }
  const { listed: _, ...answer } = result;
  return answer;
}
