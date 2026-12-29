const DAY_MS = 86_400_000;
const SOON_MS = 21 * DAY_MS;

interface Release {
  airDate: string;
  label?: string;
  subtitle?: string;
}

const isSpecial = (release: Release) => /^S0 /.test(release.label ?? release.subtitle ?? '');

/**
 * What one title releases in the next three weeks, or else only its next release. Specials count
 * on their own, so one of them never hides the start of a season.
 */
export function pickUpcoming<T extends Release>(releases: T[], nowMs = Date.now()): T[] {
  const sorted = [...releases].sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate));
  const next = [sorted.find(isSpecial), sorted.find((release) => !isSpecial(release))];
  return sorted.filter(
    (release) => next.includes(release) || Date.parse(release.airDate) - nowMs <= SOON_MS
  );
}

/** "S2 E1 Name", without the name while there is no real one yet. */
export function describeEpisode(season: number, number: number, title = ''): string {
  const isNamed = title.trim() && !/^(tba|tbd|episode \d+)$/i.test(title.trim());
  return `S${season} E${number}${isNamed ? ` ${title.trim()}` : ''}`;
}
