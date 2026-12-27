import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, Download as DownloadIcon } from 'lucide-react';
import { fetchReleaseContents } from '../../hooks/useReleaseSearch';
import type { Download, EpisodeItem, MediaItem, ReleaseContents } from '../../types';
import {
  describeEpisodes,
  formatGB,
  formatNumbers,
  isEpisodeDownloading,
} from '../../utils/downloads';
import { episodeTitle, shownNumber } from '../../utils/format';
import { estimateGB, isTooBig, ReleaseChoice, ReleasePick } from '../../utils/releaseChoices';
import { describeQuality, getInstalledSizeGB } from '../../utils/releases';
import { CLOSE_BUTTON_CLASS, SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';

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

/** One file, which can hold more than one episode. */
interface Row {
  key: string;
  numbers: number[];
  sizeGB: number;
  release: ReleasePick['release'];
}

/** What the chosen releases hold, when each one is known without opening it. */
function listKnownRows({ picks }: ReleaseChoice): Row[] | null {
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

  const rows: Row[] =
    known ??
    contents?.files.map((f) => ({
      key: f.episodes.join('-'),
      numbers: f.episodes,
      sizeGB: f.sizeGB,
      release,
    })) ??
    [];
  const episodeOf = (number: number): EpisodeItem | undefined =>
    item.episodes?.find((e) => (e.season ?? 1) === season && e.number === number);
  const isComing = (row: Row) => row.numbers.some((n) => isEpisodeDownloading(running, n));
  const isInstalled = (row: Row) => row.numbers.every((n) => episodeOf(n)?.downloaded);
  const open = rows.filter((row) => !isComing(row));
  // Null stands for the whole season, and then all of them are ticked
  const isEverything = choice.picks.some((p) => !p.episodes);
  const [isTouched, setIsTouched] = useState(false);
  const isTicked = (row: Row) =>
    !isComing(row) && (isEverything && !isTouched ? true : row.numbers.some((n) => ticked.has(n)));
  const chosen = rows.filter(isTicked);
  const tick = (next: Row[]) => {
    setIsTouched(true);
    setTicked(new Set(next.flatMap((row) => row.numbers)));
  };
  const toggle = (row: Row) =>
    tick(isTicked(row) ? chosen.filter((r) => r !== row) : [...chosen, row]);

  const needsGB = chosen.reduce((sum, row) => sum + row.sizeGB, 0);
  const numbers = chosen.flatMap((row) => row.numbers);
  const oldGB = getInstalledSizeGB(item, season, numbers) ?? 0;
  const tooBig = isTooBig(needsGB, freeGB === null ? null : freeGB + oldGB);
  const isReplacing = chosen.some((row) => row.numbers.some((n) => episodeOf(n)?.downloaded));
  // "From Episode 5" when exactly everything from one on is ticked
  const from = open.findIndex(isTicked);
  const isFrom = from >= 0 && open.every((row, i) => isTicked(row) === i >= from);
  const showNumbers = (own: number[]) =>
    formatNumbers(own.map((n) => shownNumber(item, n, season)));
  const what = season === 0 ? 'Special' : 'Episode';

  const pick = () => {
    const releases = [...new Set(chosen.map((row) => row.release))];
    onPick(
      releases.map((r) => ({
        release: r,
        episodes: chosen.filter((row) => row.release === r).flatMap((row) => row.numbers),
      }))
    );
  };

  return (
    <>
      <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
        <button type="button" onClick={onBack} aria-label="Back" className={CLOSE_BUTTON_CLASS}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-white">
            Pick {season === 0 ? 'Specials' : 'Episodes'}
          </h3>
          <MetaLine tight className="h-4 text-xs text-zinc-400">
            {[
              describeQuality(release),
              release.source,
              release.group,
              known && `${choice.picks.length} Releases`,
            ].filter(Boolean)}
          </MetaLine>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="grid grid-cols-3 gap-2 border-b border-white/[0.08] px-4 py-3 sm:flex sm:px-5">
          <button
            type="button"
            onClick={() => tick(open)}
            disabled={chosen.length === open.length}
            className={`${SMALL_BUTTON_CLASS} max-sm:h-10!`}
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => tick([])}
            disabled={chosen.length === 0}
            className={`${SMALL_BUTTON_CLASS} max-sm:h-10!`}
          >
            Select None
          </button>
          <div className="min-w-0 sm:ml-auto">
            <SelectMenu
              ariaLabel="Start From"
              fullWidth
              value={isFrom ? open[from].key : ''}
              valueLabel="Start From"
              options={open.map((row) => ({
                value: row.key,
                label: `From ${what} ${showNumbers(row.numbers)}`,
              }))}
              onChange={(key) => tick(open.slice(open.findIndex((row) => row.key === key)))}
            />
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] px-2 py-2 sm:px-3">
        {error ? (
          <p
            role="alert"
            className="mx-2 my-1 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {error}
          </p>
        ) : isOpening ? (
          <div role="status" aria-label="Opening the release" className="animate-pulse">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex h-12 items-center gap-3 px-2">
                <div className="h-5 w-5 rounded-md bg-white/10" />
                <div className="h-2.5 w-1/2 rounded bg-white/10" />
                <div className="ml-auto h-2.5 w-12 rounded bg-white/10" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-300">
            {season === 0
              ? 'It is not clear which files are specials'
              : `Nothing of Season ${season} is in this release`}
          </p>
        ) : (
          <ul aria-label={season === 0 ? 'Specials' : 'Episodes'}>
            {rows.map((row) => {
              const coming = isComing(row);
              const on = isTicked(row);
              const title = row.numbers
                .flatMap((n) => episodeOf(n) ?? [])
                .map((e) => episodeTitle(item, e))
                .join(', ');
              return (
                <li key={row.key}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={coming}
                    onClick={() => toggle(row)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors enabled:hover:bg-white/[0.05]"
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        on
                          ? 'bg-accent text-accent-fg border-transparent'
                          : 'border-white/25 bg-white/[0.03]'
                      } ${coming ? 'opacity-30' : ''}`}
                    >
                      {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </span>
                    <span className="min-w-6 shrink-0 text-right text-xs tabular-nums text-zinc-400">
                      {showNumbers(row.numbers)}
                    </span>
                    <span
                      className={`min-w-0 flex-1 truncate text-sm ${on ? 'text-white' : 'text-zinc-400'}`}
                    >
                      {title || `${what} ${showNumbers(row.numbers)}`}
                    </span>
                    {(coming || isInstalled(row)) && (
                      <span
                        className={`shrink-0 text-[11px] font-medium ${coming ? 'text-zinc-400' : 'text-emerald-300'}`}
                      >
                        {coming ? 'Downloading' : 'Installed'}
                      </span>
                    )}
                    <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-300">
                      {formatGB(row.sizeGB)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {contents && contents.unknown.length > 0 && (
          <section className="mt-3 px-2 pb-2">
            <h4 className="text-xs font-semibold text-zinc-300">Not Included</h4>
            <p className="mt-0.5 text-xs text-zinc-500">
              It is not clear which {what.toLowerCase()}s these are.
            </p>
            <ul className="mt-2 flex flex-col gap-1.5 font-mono text-[11px] text-zinc-500">
              {contents.unknown.map(({ name, sizeGB }, i) => (
                <li key={i} className="flex gap-3">
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="shrink-0 tabular-nums">{formatGB(sizeGB)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="flex items-center gap-3 border-t border-white/[0.08] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div role="status" className="min-w-0 flex-1 tabular-nums">
          <div className="truncate text-sm font-semibold text-white">
            {isOpening
              ? 'Opening the release'
              : chosen.length === 0
                ? 'Nothing selected'
                : describeEpisodes(numbers, season, item.joined)}
          </div>
          <div className={`text-xs ${tooBig ? 'text-amber-300' : 'text-zinc-400'}`}>
            {rows.length > 0 && `${known ? '~' : ''}${formatGB(needsGB)}`}
            {tooBig && ', not enough space'}
          </div>
        </div>
        <button
          type="button"
          onClick={pick}
          disabled={chosen.length === 0 || tooBig}
          className="bg-accent text-accent-fg inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-colors disabled:opacity-40"
        >
          {isReplacing ? (
            <ArrowLeftRight className="h-4 w-4" />
          ) : (
            <DownloadIcon className="h-4 w-4" />
          )}
          {isReplacing ? 'Replace' : 'Download'}
        </button>
      </footer>
    </>
  );
}
