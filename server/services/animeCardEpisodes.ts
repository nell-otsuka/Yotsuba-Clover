import type { AnimeFacts } from '../store/animeFactsStore.js';
import type { CardEpisode } from './animeDivider.js';
import type { ListedPlace, ListSite } from './animeList.js';

const lengthOf = ([from, to]: [number, number | null]) => (to ?? Infinity) - from + 1;

/** The YYYY-MM-DD air date AniList knows for an episode of an entry, or empty. */
export function anilistAirDate(facts: AnimeFacts, own: number): string {
  const scheduled = facts.airings?.find((airing) => airing.episode === own)?.at.slice(0, 10);
  if (scheduled) return scheduled;
  if (own === 1 && facts.startDate.length === 10) return facts.startDate;
  if (facts.episodes && own === facts.episodes && facts.endDate.length === 10) return facts.endDate;
  if (facts.startDate.length === 10 && facts.startDate === facts.endDate) return facts.startDate;
  return '';
}

/**
 * Ensures an AniList entry card contains every episode AniList counts (`1..facts.episodes`), or up
 * to the highest listed or scheduled episode when AniList has no total yet.
 */
export function fillCardEpisodes<File, Known>(
  episodes: CardEpisode<File, Known>[],
  facts: AnimeFacts,
  indexEndOf: (file: File) => number | undefined
): CardEpisode<File, Known>[] {
  if (facts.format === 'MOVIE') return episodes;
  const covered = new Set<number>();
  for (const ep of episodes) {
    const fileMore = ep.file ? Math.max(0, (indexEndOf(ep.file) ?? 0) - ep.number) : 0;
    const end = Math.max(ep.lastOwn ?? ep.own, ep.own + fileMore);
    for (let own = ep.own; own <= end; own += 1) covered.add(own);
  }
  const listedMax = covered.size > 0 ? Math.max(...covered) : 0;
  const airingMax = Math.max(0, ...(facts.airings ?? []).map((airing) => airing.episode));
  const target = facts.episodes && facts.episodes > 0 ? facts.episodes : Math.max(listedMax, airingMax);
  if (target <= 0) return episodes;
  const missing: CardEpisode<File, Known>[] = [];
  for (let own = 1; own <= target; own += 1) {
    if (!covered.has(own)) missing.push({ season: -1, number: own, own, unlisted: true });
  }
  if (missing.length === 0) return episodes;
  return [...episodes, ...missing].sort(
    (a, b) => a.own - b.own || Number(Boolean(a.unlisted)) - Number(Boolean(b.unlisted)) || a.number - b.number
  );
}

type PlaceSpan = ListedPlace['spans'][number];
type ExpandedPlace = { season: number; number: number; own: number };

function expandSpan(
  placeSeason: number,
  span: PlaceSpan,
  seenOwn: Set<number>,
  limit?: number
): ExpandedPlace[] {
  const [entryStart, entryEnd] = span.entry;
  const ownLen = lengthOf(span.entry);
  const thereLen = span.season.reduce((sum, range) => sum + lengthOf(range), 0);
  const maxOwn = entryEnd === null ? (limit ?? entryStart) : Math.min(entryEnd, limit ?? entryEnd);
  const isFinitePair = Number.isFinite(ownLen) && Number.isFinite(thereLen);
  const perEpisode = isFinitePair && ownLen > thereLen ? ownLen / thereLen : 1;
  const perEntry = isFinitePair && thereLen > ownLen ? thereLen / ownLen : 1;
  const out: ExpandedPlace[] = [];
  let at = 0;
  for (const [from, to] of span.season) {
    const end = to ?? from + Math.max(0, maxOwn - entryStart - at);
    for (let num = from; num <= end; num += 1) {
      const own = entryStart + Math.floor(at / perEntry) * perEpisode;
      at += 1;
      if (own > maxOwn) break;
      if (seenOwn.has(own)) continue;
      seenOwn.add(own);
      out.push({ season: placeSeason, number: num, own });
    }
  }
  return out;
}

/** Expands known site places into concrete `(season, number, own)` entries, capped cleanly. */
export function expandPlaceSpans(
  places: ListedPlace[],
  show: { site: ListSite; id: number },
  limit?: number
): ExpandedPlace[] {
  const ordered = places
    .filter((place) => place.site === show.site && place.show === show.id)
    .sort((a, b) => Number(a.season === 0) - Number(b.season === 0));
  const seenOwn = new Set<number>();
  return ordered.flatMap((place) =>
    place.spans.flatMap((span) => expandSpan(place.season, span, seenOwn, limit))
  );
}
