import { useEffect, useState } from 'react';
import { fetchReleaseContents } from '../../hooks/useReleaseSearch';
import type { Download, EpisodeItem, MediaItem, ReleaseContents } from '../../types';
import { formatNumbers, isEpisodeDownloading } from '../../utils/downloads';
import { episodeTitle, isSpecialSeason, shownNumber } from '../../utils/format';
import { estimateGB, isTooBig } from '../../utils/releaseChoices';
import type { ReleaseChoice, ReleasePick } from '../../utils/releaseChoices';
import { getInstalledSizeGB } from '../../utils/releases';
import {
  EpisodeChooserFooter,
  EpisodeChooserHeader,
  EpisodeChooserRow,
  EpisodeChooserSkeleton,
  EpisodeChooserToolbar,
  UnknownFilesSection,
} from './EpisodeChooserParts';
import type { ChooserRow } from './EpisodeChooserParts';

interface EpisodeChooserProps {
  item: MediaItem;
  season: number;
  choice: ReleaseChoice;
  /** What is downloading of this season. */
  running: Download[];
  freeGB: number | null;
  onBack: () => void;
  onPick: (picks: ReleasePick[]) => void;
}

/** What the chosen releases hold, when each one is known without opening it. */
function listKnownRows({ picks }: ReleaseChoice): ChooserRow[] | null {
  if (picks.length === 1) return null;
  return picks
    .flatMap(({ release, episodes }) =>
      (episodes ?? []).map((number) => ({
        key: `${release.id}:${number}`,
        numbers: [number],
        sizeGB: estimateGB(release, [number]),
        release,
      }))
    )
    .sort((a, b) => a.numbers[0] - b.numbers[0]);
}

function resolveRows(
  known: ChooserRow[] | null,
  contents: ReleaseContents | null,
  release: ReleasePick['release']
): ChooserRow[] {
  if (known) return known;
  return (
    contents?.files.map((f) => ({
      key: f.episodes.join('-'),
      numbers: f.episodes,
      sizeGB: f.sizeGB,
      release,
    })) ?? []
  );
}

function emptyChooserMessage(isSpecials: boolean, isJoined: boolean, season: number): string {
  if (isSpecials) return 'It is not clear which files are specials';
  if (isJoined) return 'None of these episodes are in this release';
  return `Nothing of Season ${season} is in this release`;
}

function buildPicks(chosen: ChooserRow[]): ReleasePick[] {
  const releases = [...new Set(chosen.map((row) => row.release))];
  return releases.map((release) => ({
    release,
    episodes: chosen.filter((row) => row.release === release).flatMap((row) => row.numbers),
  }));
}

/** Shows the episodes of a release, to download only some of them. */
export function EpisodeChooser({
  item,
  season,
  choice,
  running,
  freeGB,
  onBack,
  onPick,
}: EpisodeChooserProps) {
  const [{ release }] = choice.picks;
  const known = listKnownRows(choice);
  const [contents, setContents] = useState<ReleaseContents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isTouched, setIsTouched] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(
    () => new Set(choice.picks.flatMap((p) => p.episodes ?? []))
  );
  const isOpening = !known && !contents && !error;
  const needsOpening = !known;

  useEffect(() => {
    if (!needsOpening) return;
    const controller = new AbortController();
    fetchReleaseContents(item, season, release.id, controller.signal)
      .then(setContents)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'The release could not be opened');
      });
    return () => controller.abort();
  }, [needsOpening, item, season, release.id]);

  const rows = resolveRows(known, contents, release);
  const episodeOf = (number: number): EpisodeItem | undefined =>
    item.episodes?.find((e) => (e.season ?? 1) === season && e.number === number);
  const isComing = (row: ChooserRow) => row.numbers.some((n) => isEpisodeDownloading(running, n));
  const isInstalled = (row: ChooserRow) => row.numbers.every((n) => Boolean(episodeOf(n)?.downloaded));
  const open = rows.filter((row) => !isComing(row));
  const isEverything = choice.picks.some((p) => !p.episodes);
  const isTicked = (row: ChooserRow) =>
    !isComing(row) && (isEverything && !isTouched ? true : row.numbers.some((n) => ticked.has(n)));
  const chosen = rows.filter(isTicked);
  const tick = (next: ChooserRow[]) => {
    setIsTouched(true);
    setTicked(new Set(next.flatMap((row) => row.numbers)));
  };
  const toggle = (row: ChooserRow) =>
    tick(isTicked(row) ? chosen.filter((r) => r !== row) : [...chosen, row]);

  const needsGB = chosen.reduce((sum, row) => sum + row.sizeGB, 0);
  const numbers = chosen.flatMap((row) => row.numbers);
  const oldGB = getInstalledSizeGB(item, season, numbers) ?? 0;
  const tooBig = isTooBig(needsGB, freeGB === null ? null : freeGB + oldGB);
  const isReplacing = chosen.some((row) => row.numbers.some((n) => episodeOf(n)?.downloaded));
  const from = open.findIndex(isTicked);
  const isFrom = from >= 0 && open.every((row, i) => isTicked(row) === i >= from);
  const showNumbers = (own: number[]) =>
    formatNumbers(own.map((n) => shownNumber(item, n, season)));
  const isSpecials = isSpecialSeason(item, season);
  const what = isSpecials ? 'Special' : 'Episode';

  const pick = () => onPick(buildPicks(chosen));

  return (
    <>
      <EpisodeChooserHeader
        season={season}
        isSpecials={isSpecials}
        choice={choice}
        hasMultipleReleases={Boolean(known)}
        onBack={onBack}
      />

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
        {rows.length > 0 && (
          <EpisodeChooserToolbar
            openRows={open}
            chosenCount={chosen.length}
            isFrom={isFrom}
            fromIndex={from}
            what={what}
            showNumbers={showNumbers}
            onSelectAll={() => tick(open)}
            onSelectNone={() => tick([])}
            onStartFrom={(key) => tick(open.slice(open.findIndex((row) => row.key === key)))}
          />
        )}

        <div className="px-2 py-2 sm:px-3">
          {error ? (
            <p
              role="alert"
              className="mx-2 my-1 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {error}
            </p>
          ) : isOpening ? (
            <EpisodeChooserSkeleton />
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-zinc-300">
              {emptyChooserMessage(isSpecials, Boolean(item.joined?.[season]), season)}
            </p>
          ) : (
            <ul aria-label={isSpecials ? 'Specials' : 'Episodes'}>
              {rows.map((row) => (
                <EpisodeChooserRow
                  key={row.key}
                  sizeGB={row.sizeGB}
                  numberLabel={showNumbers(row.numbers)}
                  title={row.numbers
                    .flatMap((n) => episodeOf(n) ?? [])
                    .map((e) => episodeTitle(item, e))
                    .join(', ')}
                  what={what}
                  coming={isComing(row)}
                  installed={isInstalled(row)}
                  checked={isTicked(row)}
                  onToggle={() => toggle(row)}
                />
              ))}
            </ul>
          )}
          {contents && <UnknownFilesSection unknown={contents.unknown} what={what} />}
        </div>
      </div>

      <EpisodeChooserFooter
        isOpening={isOpening}
        hasRows={rows.length > 0}
        chosenCount={chosen.length}
        numbers={numbers}
        season={season}
        joined={item.joined}
        isKnown={Boolean(known)}
        needsGB={needsGB}
        tooBig={tooBig}
        isReplacing={isReplacing}
        onPick={pick}
      />
    </>
  );
}
