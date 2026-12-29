import type { RewatchStore } from '../store/rewatchStore.js';
import type { MatchedTitle } from './anilistHistory.js';
import { type LibraryEpisode, type MatchedPart, partOf } from './anilistLibraryMatch.js';
import type { JellyfinItemDto } from './jellyfinClient.js';
import { addSeasonToRewatch, beginRewatchInStore, readRewatchedCard } from './rewatchBegin.js';
import { keyOf, type RewatchUser } from './rewatchSync.js';

interface FollowEntryOptions {
  store: RewatchStore;
  userId: string;
  key: string;
  mediaId: number;
  seen: LibraryEpisode[];
  isRewatching: boolean;
  at: string;
}

function applyFollowedEntry(opts: FollowEntryOptions): void {
  const { store, userId, key, mediaId, seen, isRewatching, at } = opts;
  const { running, entries } = store.get(userId);
  const news = seen.filter((ep) => {
    const own = running[key].episodes[keyOf(ep.season, ep.number)];
    return !own?.isDone && !own?.isUnseen;
  });
  const known = entries[mediaId];
  if (news.length === 0 && known && Boolean(known.isStarted) === isRewatching) return;
  store.update(userId, (all) => {
    for (const ep of news) {
      all.running[key].episodes[keyOf(ep.season, ep.number)] = { at, isDone: true };
    }
    all.entries[mediaId] = {
      ...known,
      title: key,
      progress: known?.progress ?? 0,
      isStarted: isRewatching,
      isFinished: !isRewatching,
    };
  });
}

interface FollowPartContext {
  store: RewatchStore;
  user: RewatchUser;
  matchedTitle: MatchedTitle;
  seenByHand: number[];
  endWhenDone: (user: RewatchUser, key: string, items: JellyfinItemDto[]) => void;
}

/** The rewatch an entry belongs to, and what is watched again of it. */
function readFollowed(part: MatchedPart, { title, match }: MatchedTitle) {
  const card = part.card ? readRewatchedCard({ title, match }, part.card) : null;
  const own = title.episodes.filter((ep) => {
    const found = partOf(match.parts, ep);
    return part.card ? found?.card === part.card : found === part;
  });
  const isDone = (ep: LibraryEpisode, progress: number) =>
    ep.lastNumber < (partOf(match.parts, ep)?.startsAt ?? 1) + progress;
  return { key: card?.key ?? title.key, card: card ?? undefined, own, isDone };
}

type ListEntry = NonNullable<MatchedPart['entry']>;

/** Whether what the list says about an entry changes a rewatch. */
function isFollowed(entry: ListEntry, { store, user: { userId }, seenByHand }: FollowPartContext) {
  const { id, status } = entry;
  const known = store.get(userId).entries[id];
  if (known?.isWaiting) return false;
  const isRewatching = status === 'REPEATING';
  if (!isRewatching && !known?.isStarted && !seenByHand.includes(id)) return false;
  if (known?.isOver) {
    if (!isRewatching) store.update(userId, (all) => void delete all.entries[id]);
    return false;
  }
  return status !== 'PAUSED' && status !== 'DROPPED';
}

function followPart(part: MatchedPart, ctx: FollowPartContext): void {
  if (!part.entry || !isFollowed(part.entry, ctx)) return;
  const { store, user, matchedTitle, endWhenDone } = ctx;
  const { userId } = user;
  const { title, items } = matchedTitle;
  const { id, status, progress, seenAt } = part.entry;
  const isRewatching = status === 'REPEATING';
  const { key, card, own, isDone } = readFollowed(part, matchedTitle);
  const seen = isRewatching ? own.filter((ep) => isDone(ep, progress)) : own;
  const all = [...items.values()];
  const running = store.get(userId).running[key];
  if (!running || (!card && !running.seasons.includes(part.season))) {
    if (!isRewatching || seen.length === own.length) return;
    const seasons = card ? [...new Set(own.map((ep) => ep.season))] : [part.season];
    if (running) addSeasonToRewatch(store, userId, key, part.season, all);
    else beginRewatchInStore({ store, userId, title, items: all, seasons, sortedAt: seenAt, card });
  }
  applyFollowedEntry({ store, userId, key, mediaId: id, seen, isRewatching, at: seenAt });
  endWhenDone(user, key, all);
}

/** Starts, continues and ends rewatches like the user did on AniList. */
export function followListMatches(
  store: RewatchStore,
  user: RewatchUser,
  matched: MatchedTitle[],
  seenByHand: number[],
  endWhenDone: (user: RewatchUser, key: string, items: JellyfinItemDto[]) => void
): void {
  for (const matchedTitle of matched) {
    const isLater = (part: MatchedPart) =>
      Number(seenByHand.length > 0 && part.entry?.status !== 'REPEATING');
    // The card of an entry can be in several places, but is followed once
    const parts = matchedTitle.match.parts.filter(
      ({ card }, i, all) => !card || all.findIndex((part) => part.card === card) === i
    );
    const ordered = parts.sort((a, b) => isLater(a) - isLater(b));
    const ctx: FollowPartContext = { store, user, matchedTitle, seenByHand, endWhenDone };
    for (const part of ordered) followPart(part, ctx);
  }
}
