import type { AnimeReport } from '../../api/animeApi';
import type { GeneralSettings } from '../../api/settingsApi';

export interface MoveSummary {
  headline: string;
  /** Only what does not fit. */
  problems: { title: string; help: string; lines: string[] }[];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const nameEpisodes = (title: string, episodes: { season: number; number: number }[]) =>
  `${title}: ${episodes
    .map(({ season, number }) => (season === 0 ? `Special ${number}` : `S${season} E${number}`))
    .join(', ')}`;

/** What an admin reads before anime follows AniList. */
export function summarizeMove(
  { series, movies }: AnimeReport,
  setting: keyof Pick<GeneralSettings, 'animeSeries' | 'animeMovies'>
): MoveSummary {
  if (setting === 'animeMovies') {
    const lines = movies.filter(({ entry }) => entry === null).map(({ title }) => title);
    return {
      headline: `${count(movies.length - lines.length, 'movie gets', 'movies get')} the details of AniList.`,
      problems: [
        { title: 'Not Found on AniList', help: 'These stay the way they are.', lines },
      ].filter((problem) => problem.lines.length > 0),
    };
  }
  const linked = series.filter(({ entries }) => entries.length > 0);
  const cards = linked.reduce((sum, { entries }) => sum + entries.length, 0);
  const listOf = (key: 'unplaced' | 'doubled') =>
    linked.filter((one) => one[key].length > 0).map((one) => nameEpisodes(one.title, one[key]));
  return {
    headline: `${count(linked.length, 'series becomes', 'series become')} ${count(cards, 'card', 'cards')}.`,
    problems: [
      {
        title: 'Not Found on AniList',
        help: 'These stay one card for the whole series.',
        lines: series.filter(({ entries }) => entries.length === 0).map(({ title }) => title),
      },
      {
        title: 'Episodes Without a Card',
        help: 'These are shown on a card for the rest of the series.',
        lines: listOf('unplaced'),
      },
      {
        title: 'Episodes on Two Cards',
        help: 'AniList has them twice. They are shown on the first card.',
        lines: listOf('doubled'),
      },
    ].filter(({ lines }) => lines.length > 0),
  };
}
