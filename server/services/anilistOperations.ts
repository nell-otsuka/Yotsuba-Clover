import { readCardKey } from './anilistCards.js';
import type { AniListClient } from './anilistClient.js';
import { listParts, offsetOf } from './anilistEntryOps.js';
import type { AniListEntryDeps } from './anilistEntryOps.js';
import { findStart } from './anilistFinder.js';
import type { AniListFinder } from './anilistFinder.js';
import type { AniListMedia } from './anilistMatcher.js';
import { findSavedPart, isSpecialsKey, listSavedParts, partKey } from './anilistParts.js';
import type { SavedPart } from './anilistParts.js';
import { planAniListUpdate } from './anilistProgress.js';
import type { AniListEntry } from './anilistProgress.js';
import { pickSpecial, savedFrom, startOf } from './anilistQuery.js';
import type { KeyedMatchQuery, MatchResponse, MatchState } from './anilistQuery.js';
import { joinEntries } from './anilistSeason.js';
import type { SeasonPart } from './anilistSeason.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { SavedAniListMatch } from '../types.js';

/** More parts than any season has. */
const MAX_PARTS = 6;

export interface AniListOpsDeps extends AniListEntryDeps {
  finder: AniListFinder;
}

/** The last saved entry of the season before. */
function findPrevious(
  profiles: UserProfileStore,
  userId: string,
  { key, legacyKey, season }: KeyedMatchQuery
) {
  const before = (own?: string) => own?.replace(/:\d+$/, `:${season - 1}`);
  const parts = listSavedParts(profiles.getAniListMatches(userId), before(key)!, before(legacyKey));
  return parts.at(-1)?.match.mediaId ?? undefined;
}

async function findSpecial(anilist: AniListClient, token: string, query: KeyedMatchQuery) {
  let candidates = await anilist.searchAnime(token, query.title);
  let picked = pickSpecial(query, candidates);
  if (!picked.media) {
    candidates = await anilist.searchAnime(token, `${query.title} OVA`);
    picked = pickSpecial(query, candidates);
  }
  return { ...picked, candidates, parts: undefined };
}

/** A season in several parts as the one entry it is here. */
function joinSeason(
  query: KeyedMatchQuery,
  saved: SavedPart[],
  states: { media: AniListMedia; entry: AniListEntry | null }[]
) {
  const parts = saved.map((part, i): SeasonPart => {
    const { media, entry } = states[i];
    return { mediaId: media.id, offset: offsetOf(part, saved), episodes: media.episodes, entry };
  });
  const last = parts.at(-1)!;
  const lastNumber = Math.max(0, ...query.episodes.map(({ number }) => number));
  const total = last.episodes ? last.offset + last.episodes : lastNumber - saved[0].startsAt + 1;
  return {
    partKey: query.key,
    media: { ...states[0].media, episodes: total > last.offset ? total : null },
    entry: joinEntries(parts),
  };
}

/** Saves the entries that go on after the one the user chose, as far as that is sure. */
async function saveFollowing(
  deps: Pick<AniListOpsDeps, 'anilist' | 'profiles'>,
  userId: string,
  token: string,
  query: KeyedMatchQuery,
  first: AniListMedia,
  startsAt: number
): Promise<void> {
  const lastNumber = Math.max(0, ...query.episodes.map(({ number }) => number));
  let media = first;
  let start = startsAt;
  for (let i = 0; i < MAX_PARTS && media.episodes; i += 1) {
    start += media.episodes;
    if (start > lastNumber) return;
    const sequel = await deps.anilist.getSequel(token, media.id);
    if (!sequel || findStart(sequel.media, query.episodes) !== start) return;
    media = sequel.media;
    deps.profiles.setAniListMatch(
      userId,
      partKey(query.key, start),
      savedFrom(media, query, false, start)
    );
  }
}

async function readMatchFromCopy(
  deps: AniListOpsDeps,
  userId: string,
  query: KeyedMatchQuery,
  part: SavedPart,
  key: string
): Promise<MatchResponse | null> {
  const list = await deps.history.readList(userId);
  const read = ({ match }: SavedPart) => {
    const entry = list.find(({ id }) => id === match.mediaId);
    return {
      media: {
        id: match.mediaId!,
        format: match.format ?? entry?.format ?? null,
        episodes: entry?.episodes ?? null,
        year: match.year ?? entry?.year ?? null,
        title: { english: match.title ?? entry?.title ?? query.title },
        cover: match.cover ?? entry?.cover ?? null,
      },
      entry: entry ? { status: entry.status, progress: entry.progress } : null,
    };
  };
  const { media, entry } = read(part);
  if (!query.isMovie && media.episodes && query.episode >= part.startsAt + media.episodes) {
    return null;
  }
  const parts = listParts(deps.profiles, userId, query.key, query.legacyKey);
  return {
    state: part.match.confirmed ? 'confirmed' : 'auto',
    partKey: key,
    media,
    entry,
    ...(parts.length > 0 ? joinSeason(query, parts, parts.map(read)) : {}),
  };
}

async function findInitialMatch(
  deps: AniListOpsDeps,
  userId: string,
  token: string,
  query: KeyedMatchQuery,
  firstKey: string
) {
  const isSpecial = isSpecialsKey(query.key);
  const picked = isSpecial
    ? await findSpecial(deps.anilist, token, query)
    : await deps.finder.find(token, { ...query, previousId: findPrevious(deps.profiles, userId, query) });
  let key = firstKey;
  let savedStart: number | undefined;
  const state: MatchState = picked.media ? (picked.sure ? 'auto' : 'unsure') : 'none';
  if (picked.sure && picked.media) {
    const found = picked.parts ?? [{ media: picked.media, startsAt: startOf(picked.media, query) }];
    found.forEach((own, i) => {
      const ownKey = i === 0 ? firstKey : partKey(query.key, own.startsAt);
      deps.profiles.setAniListMatch(userId, ownKey, savedFrom(own.media, query, false, own.startsAt));
      if (own.media.id === picked.media!.id) [key, savedStart] = [ownKey, own.startsAt];
    });
  }
  return { mediaId: picked.media?.id ?? null, key, savedStart, state, candidates: picked.candidates };
}

async function followSequelChain(
  deps: AniListOpsDeps,
  userId: string,
  token: string,
  query: KeyedMatchQuery,
  initial: { media: AniListMedia; entry: AniListEntry | null; startsAt: number; key: string; state: MatchState }
) {
  let { media, entry, startsAt, key, state } = initial;
  const isSaved = state === 'auto' || state === 'confirmed';
  const isAlone = query.isMovie || isSpecialsKey(query.key) || Boolean(readCardKey(query.key));
  for (let i = 0; isSaved && !isAlone && i < MAX_PARTS; i += 1) {
    if (!media.episodes || query.episode < startsAt + media.episodes) break;
    startsAt += media.episodes;
    key = partKey(query.key, startsAt);
    const sequel = await deps.anilist.getSequel(token, media.id);
    const isLater = query.year && sequel?.media.year && sequel.media.year > query.year + 1;
    if (!sequel || isLater) return { missing: true as const, key };
    ({ media, entry } = sequel);
    state = findStart(media, query.episodes) === startsAt ? 'auto' : 'unsure';
    if (state === 'unsure') break;
    deps.profiles.setAniListMatch(userId, key, savedFrom(media, query, false, startsAt));
  }
  return { missing: false as const, media, entry, startsAt, key, state };
}

async function attachJoinedSeason(
  deps: AniListOpsDeps,
  userId: string,
  token: string,
  query: KeyedMatchQuery,
  answer: MatchResponse
): Promise<MatchResponse> {
  if (!answer.media || answer.state === 'unsure') return answer;
  const parts = listParts(deps.profiles, userId, query.key, query.legacyKey);
  const current = parts.find(({ match }) => match.mediaId === answer.media!.id);
  if (!current) return answer;
  const states = await Promise.all(
    parts.map(({ match }) =>
      match.mediaId === answer.media!.id
        ? { media: answer.media!, entry: answer.entry ?? null }
        : deps.anilist.getEntryState(token, match.mediaId!)
    )
  );
  const joined = { ...answer, ...joinSeason(query, parts, states) };
  if (answer.plan?.progress) {
    // The end of a part is not the end of the season
    const isEnd = current === parts.at(-1);
    joined.plan = {
      ...answer.plan,
      progress: answer.plan.progress + offsetOf(current, parts),
      ...(answer.plan.status === 'COMPLETED' && !isEnd ? { status: undefined } : {}),
    };
  }
  return joined;
}

export async function resolveMatch(
  deps: AniListOpsDeps,
  userId: string,
  token: string,
  query: KeyedMatchQuery,
  fromCopy: boolean
): Promise<MatchResponse> {
  const part = findSavedPart(deps.profiles.getAniListMatches(userId), query.key, query.legacyKey, query.episode);
  const firstKey = isSpecialsKey(query.key) ? partKey(query.key, query.episode) : query.key;
  const key = part?.key ?? firstKey;
  if (part?.match.mediaId === null) return { state: 'ignored', partKey: key };

  // Pages that only show the entry use the copy of the list, since AniList limits requests
  if (part?.match.mediaId && fromCopy) {
    const copied = await readMatchFromCopy(deps, userId, query, part, key);
    if (copied) return copied;
  }

  const found = part
    ? {
        mediaId: part.match.mediaId,
        key,
        savedStart: part.startsAt,
        state: (part.match.confirmed ? 'confirmed' : 'auto') as MatchState,
        candidates: undefined,
      }
    : await findInitialMatch(deps, userId, token, query, firstKey);
  if (found.mediaId === null) {
    return { state: 'none', partKey: found.key, candidates: found.candidates };
  }

  const first = await deps.anilist.getEntryState(token, found.mediaId);
  const resolved = await followSequelChain(deps, userId, token, query, {
    media: first.media,
    entry: first.entry,
    startsAt: found.savedStart ?? startOf(first.media, query),
    key: found.key,
    state: found.state,
  });
  if (resolved.missing) return { state: 'none', partKey: resolved.key };

  const plan = planAniListUpdate(resolved.entry, {
    episode: query.episode - resolved.startsAt + 1,
    totalEpisodes: resolved.media.episodes,
    isMovie: query.isMovie,
    isRewatch: deps.rewatches.isNews(userId, query.key, resolved.media.id),
  });
  const base: MatchResponse = {
    state: resolved.state,
    partKey: resolved.key,
    media: resolved.media,
    entry: resolved.entry,
    plan,
    candidates: found.candidates,
  };
  return { ...(await attachJoinedSeason(deps, userId, token, query, base)), scoreFormat: first.scoreFormat };
}

export async function saveUserMatch(
  deps: AniListOpsDeps,
  userId: string,
  token: string,
  input: { query: KeyedMatchQuery; key: string; isPart: boolean; isSpecial: boolean; mediaId: number | null }
): Promise<void> {
  const { query, key, isPart, isSpecial, mediaId } = input;
  const partStart = isPart && !isSpecial ? Number(key.split('@')[1]) : undefined;
  let match: SavedAniListMatch = {
    mediaId: null,
    localTitle: query.title,
    season: query.season,
    confirmed: true,
    ...(partStart ? { startsAt: partStart } : {}),
  };
  let chosen: AniListMedia | undefined;
  if (mediaId !== null) {
    const { media } = await deps.anilist.getEntryState(token, mediaId);
    match = savedFrom(media, query, true, partStart ?? startOf(media, query));
    chosen = media;
  }
  if (!isPart) {
    // The choice is for the whole season, so the parts of the last one are gone
    const old = listSavedParts(deps.profiles.getAniListMatches(userId), query.key, undefined);
    for (const part of old) deps.profiles.removeAniListMatch(userId, part.key);
  }
  deps.profiles.setAniListMatch(userId, isPart ? key : query.key, match);
  if (chosen && !isPart && !query.isMovie) {
    await saveFollowing(deps, userId, token, query, chosen, match.startsAt ?? 1).catch((err) =>
      // The choice is saved, and the rest is looked for again once it is watched
      console.warn('[anilist] could not look for the rest of the season:', err)
    );
  }
}
