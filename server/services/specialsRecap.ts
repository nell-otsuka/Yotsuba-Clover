import type { ClassifiableEpisode } from './specialsClassifier.js';

interface DatedRegularEpisode {
  number: number;
  ms: number;
}

export interface RegularSeasonInfo {
  season: number;
  maxEpisode: number;
  datedEpisodes: DatedRegularEpisode[];
  firstMs?: number;
  lastMs?: number;
  firstYear?: number;
  lastYear?: number;
}

interface RecapPlacement {
  displaySeason: number;
  afterEpisode: number;
}

const DAY_MS = 86_400_000;
const SEASON_END_GRACE_MS = 14 * DAY_MS;
const RECAP_HALF_NUMBER_RE = /\b(\d+)\.5\b/;

export function parseIsoDayMs(raw?: string): number | null {
  const day = raw?.trim().slice(0, 10) ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

function parseIsoYear(raw?: string): number | null {
  const match = /^(\d{4})\b/.exec(raw?.trim() ?? '');
  return match ? Number(match[1]) : null;
}

export function buildRegularSeasonMap(
  episodes: ClassifiableEpisode[]
): Map<number, RegularSeasonInfo> {
  const bySeason = new Map<number, RegularSeasonInfo>();
  for (const ep of episodes) {
    const season = ep.season ?? 1;
    if (season <= 0) continue;
    const epNum = ep.number ?? 0;
    let info = bySeason.get(season);
    if (!info) {
      info = { season, maxEpisode: epNum, datedEpisodes: [] };
      bySeason.set(season, info);
    } else if (epNum > info.maxEpisode) {
      info.maxEpisode = epNum;
    }
    const ms = parseIsoDayMs(ep.airDate);
    if (ms !== null) {
      info.datedEpisodes.push({ number: epNum, ms });
    }
  }

  for (const info of bySeason.values()) {
    info.datedEpisodes.sort((a, b) => a.ms - b.ms || a.number - b.number);
    if (info.datedEpisodes.length > 0) {
      info.firstMs = info.datedEpisodes[0].ms;
      info.lastMs = info.datedEpisodes[info.datedEpisodes.length - 1].ms;
      info.firstYear = new Date(info.firstMs).getUTCFullYear();
      info.lastYear = new Date(info.lastMs).getUTCFullYear();
    }
  }
  return bySeason;
}

function placeByAiringHints(
  ep: ClassifiableEpisode,
  seasonMap: Map<number, RegularSeasonInfo>
): RecapPlacement | undefined {
  const { airsBeforeSeason: beforeSeason, airsBeforeEpisode: beforeEpisode, airsAfterSeason: afterSeason } = ep;
  if (beforeSeason && beforeSeason > 0 && beforeEpisode && beforeEpisode > 0) {
    return { displaySeason: beforeSeason, afterEpisode: Math.max(0, beforeEpisode - 1) };
  }
  if (afterSeason && afterSeason > 0) {
    const target = seasonMap.get(afterSeason);
    if (target) return { displaySeason: afterSeason, afterEpisode: target.maxEpisode };
  }
  return undefined;
}

function latestEpisodeOnOrBefore(datedEpisodes: DatedRegularEpisode[], recapMs: number): number {
  let afterEpisode = 0;
  for (const regEp of datedEpisodes) {
    if (regEp.ms <= recapMs && regEp.number > afterEpisode) {
      afterEpisode = regEp.number;
    }
  }
  return afterEpisode;
}

function placeByAirDate(
  ep: ClassifiableEpisode,
  seasonMap: Map<number, RegularSeasonInfo>
): RecapPlacement | undefined {
  const recapMs = parseIsoDayMs(ep.airDate);
  if (recapMs === null) return undefined;

  const datedSeasons = [...seasonMap.values()]
    .filter(
      (s): s is RegularSeasonInfo & { firstMs: number; lastMs: number } =>
        s.firstMs !== undefined && s.lastMs !== undefined
    )
    .sort((a, b) => a.firstMs - b.firstMs || a.season - b.season);

  for (let i = 0; i < datedSeasons.length; i += 1) {
    const current = datedSeasons[i];
    const nextStartMs = datedSeasons[i + 1]?.firstMs ?? Infinity;
    const withinWindow =
      recapMs >= current.firstMs &&
      recapMs <= current.lastMs + SEASON_END_GRACE_MS &&
      recapMs < nextStartMs;
    if (withinWindow) {
      return {
        displaySeason: current.season,
        afterEpisode: latestEpisodeOnOrBefore(current.datedEpisodes, recapMs),
      };
    }
  }
  return undefined;
}

function matchesRecapYear(info: RegularSeasonInfo, recapYear: number): boolean {
  return (
    info.firstYear !== undefined &&
    info.lastYear !== undefined &&
    info.firstYear <= recapYear &&
    recapYear <= info.lastYear
  );
}

function placeByFractionalNumber(
  ep: ClassifiableEpisode,
  seasonMap: Map<number, RegularSeasonInfo>
): RecapPlacement | undefined {
  const fracMatch = RECAP_HALF_NUMBER_RE.exec(ep.title);
  if (!fracMatch) return undefined;
  const afterEpisode = Number(fracMatch[1]);
  const regularSeasons = [...seasonMap.values()];
  if (regularSeasons.length === 1) {
    return { displaySeason: regularSeasons[0].season, afterEpisode };
  }
  const recapYear = parseIsoYear(ep.airDate);
  if (recapYear === null) return undefined;

  const yearMatches = regularSeasons.filter((s) => matchesRecapYear(s, recapYear));
  if (yearMatches.length === 1) {
    return { displaySeason: yearMatches[0].season, afterEpisode };
  }
  const sized = yearMatches.filter((s) => s.maxEpisode >= afterEpisode);
  return sized.length === 1 ? { displaySeason: sized[0].season, afterEpisode } : undefined;
}

/** Places a Season 0 recap inside a regular season using airing hints, airDate, or fractional numbering. */
export function placeRecapInSeason(
  ep: ClassifiableEpisode,
  seasonMap: Map<number, RegularSeasonInfo>
): RecapPlacement | undefined {
  return (
    placeByAiringHints(ep, seasonMap) ??
    placeByAirDate(ep, seasonMap) ??
    placeByFractionalNumber(ep, seasonMap)
  );
}
