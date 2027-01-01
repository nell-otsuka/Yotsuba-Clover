import { ArrowLeft, ArrowLeftRight, Check, Download as DownloadIcon } from 'lucide-react';
import type { JoinedSeasons, ReleaseContents } from '../../types';
import { describeEpisodes, formatGB } from '../../utils/downloads';
import type { ReleaseChoice, ReleasePick } from '../../utils/releaseChoices';
import { describeQuality } from '../../utils/releases';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';

const TOOLBAR_BUTTON_CLASS =
  'glass-pill inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium text-zinc-200 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-9';

export interface ChooserRow {
  key: string;
  numbers: number[];
  sizeGB: number;
  release: ReleasePick['release'];
}

export function EpisodeChooserHeader({
  season,
  isSpecials = season === 0,
  choice,
  hasMultipleReleases,
  onBack,
}: {
  season: number;
  isSpecials?: boolean;
  choice: ReleaseChoice;
  hasMultipleReleases: boolean;
  onBack: () => void;
}) {
  const [{ release }] = choice.picks;
  return (
    <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
      <button type="button" onClick={onBack} aria-label="Back" className={CLOSE_BUTTON_CLASS}>
        <ArrowLeft className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-white">
          Pick {isSpecials ? 'Specials' : 'Episodes'}
        </h3>
        <MetaLine tight className="h-4 text-xs text-zinc-400">
          {[
            describeQuality(release),
            release.source,
            release.group,
            hasMultipleReleases && `${choice.picks.length} Releases`,
          ].filter(Boolean)}
        </MetaLine>
      </div>
    </div>
  );
}

export function EpisodeChooserToolbar({
  openRows,
  chosenCount,
  isFrom,
  fromIndex,
  what,
  showNumbers,
  onSelectAll,
  onSelectNone,
  onStartFrom,
}: {
  openRows: ChooserRow[];
  chosenCount: number;
  isFrom: boolean;
  fromIndex: number;
  what: string;
  showNumbers: (own: number[]) => string;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onStartFrom: (key: string) => void;
}) {
  return (
    <div className="grid grid-cols-3 items-center gap-2 border-b border-white/[0.08] px-4 py-3 sm:flex sm:px-5">
      <button
        type="button"
        onClick={onSelectAll}
        disabled={chosenCount === openRows.length}
        className={TOOLBAR_BUTTON_CLASS}
      >
        Select All
      </button>
      <button
        type="button"
        onClick={onSelectNone}
        disabled={chosenCount === 0}
        className={TOOLBAR_BUTTON_CLASS}
      >
        Select None
      </button>
      <div className="min-w-0 sm:ml-auto">
        <SelectMenu
          ariaLabel="Start From"
          fullWidth
          floating
          value={isFrom ? openRows[fromIndex].key : ''}
          valueLabel="Start From"
          options={openRows.map((row) => ({
            value: row.key,
            label: `From ${what} ${showNumbers(row.numbers)}`,
          }))}
          onChange={onStartFrom}
        />
      </div>
    </div>
  );
}

export function EpisodeChooserSkeleton() {
  return (
    <div role="status" aria-label="Opening the release" className="animate-pulse">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-3 px-2">
          <div className="h-5 w-5 rounded-md bg-white/10" />
          <div className="h-2.5 w-1/2 rounded bg-white/10" />
          <div className="ml-auto h-2.5 w-12 rounded bg-white/10" />
        </div>
      ))}
    </div>
  );
}

export function EpisodeChooserRow({
  sizeGB,
  numberLabel,
  title,
  what,
  coming,
  installed,
  checked,
  onToggle,
}: {
  sizeGB: number;
  numberLabel: string;
  title: string;
  what: string;
  coming: boolean;
  installed: boolean;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={coming}
        onClick={onToggle}
        className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors enabled:hover:bg-white/[0.05]"
      >
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
            checked
              ? 'bg-accent text-accent-fg border-transparent'
              : 'border-white/25 bg-white/[0.03]'
          } ${coming ? 'opacity-30' : ''}`}
        >
          {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </span>
        <span className="min-w-6 shrink-0 text-right text-xs tabular-nums text-zinc-400">
          {numberLabel}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-sm ${checked ? 'text-white' : 'text-zinc-400'}`}
        >
          {title || `${what} ${numberLabel}`}
        </span>
        {(coming || installed) && (
          <span
            className={`shrink-0 text-[11px] font-medium ${coming ? 'text-zinc-400' : 'text-emerald-300'}`}
          >
            {coming ? 'Downloading' : 'Installed'}
          </span>
        )}
        <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-300">
          {formatGB(sizeGB)}
        </span>
      </button>
    </li>
  );
}

export function UnknownFilesSection({
  unknown,
  what,
}: {
  unknown: ReleaseContents['unknown'];
  what: string;
}) {
  if (unknown.length === 0) return null;
  return (
    <section className="mt-3 px-2 pb-2">
      <h4 className="text-xs font-semibold text-zinc-300">Not Included</h4>
      <p className="mt-0.5 text-xs text-zinc-500">
        It is not clear which {what.toLowerCase()}s these are.
      </p>
      <ul className="mt-2 flex flex-col gap-1.5 font-mono text-[11px] text-zinc-500">
        {unknown.map(({ name, sizeGB }, i) => (
          <li key={i} className="flex gap-3">
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="shrink-0 tabular-nums">{formatGB(sizeGB)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EpisodeChooserFooter({
  isOpening,
  hasRows,
  chosenCount,
  numbers,
  season,
  joined,
  isKnown,
  needsGB,
  tooBig,
  isReplacing,
  onPick,
}: {
  isOpening: boolean;
  hasRows: boolean;
  chosenCount: number;
  numbers: number[];
  season: number;
  joined?: JoinedSeasons;
  isKnown: boolean;
  needsGB: number;
  tooBig: boolean;
  isReplacing: boolean;
  onPick: () => void;
}) {
  const statusText = isOpening
    ? 'Opening the release'
    : chosenCount === 0
      ? 'Nothing selected'
      : describeEpisodes(numbers, season, joined);

  return (
    <footer className="flex items-center gap-3 border-t border-white/[0.08] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
      <div role="status" className="min-w-0 flex-1 tabular-nums">
        <div className="truncate text-sm font-semibold text-white">{statusText}</div>
        <div className={`text-xs ${tooBig ? 'text-amber-300' : 'text-zinc-400'}`}>
          {hasRows && `${isKnown ? '~' : ''}${formatGB(needsGB)}`}
          {tooBig && ', not enough space'}
        </div>
      </div>
      <button
        type="button"
        onClick={onPick}
        disabled={chosenCount === 0 || tooBig}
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
  );
}
