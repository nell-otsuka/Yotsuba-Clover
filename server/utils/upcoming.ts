const DAY_MS = 86_400_000;
const SOON_MS = 21 * DAY_MS;

/** What one title releases in the next three weeks, or else only its next release. */
export function pickUpcoming<T extends { airDate: string }>(
  releases: T[],
  nowMs = Date.now()
): T[] {
  return [...releases]
    .sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate))
    .filter((release, index) => index === 0 || Date.parse(release.airDate) - nowMs <= SOON_MS);
}

/** "S2·E1 - Name", without the name while there is no real one yet. */
export function describeEpisode(season: number, number: number, title = ''): string {
  const isNamed = title.trim() && !/^(tba|tbd|episode \d+)$/i.test(title.trim());
  return `S${season}·E${number}${isNamed ? ` - ${title.trim()}` : ''}`;
}
