import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Search } from 'lucide-react';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../ui/CardCover';
import { MetaLine } from '../ui/MetaLine';
import { ScrollRow } from '../ui/ScrollRow';
import { SelectMenu } from '../ui/SelectMenu';
import { EpisodeItem, MediaItem } from '../../types';
import {
  describeStep,
  formatEpisodes,
  getProgress,
  isEpisodeDownloading,
  listSeasonDownloads,
} from '../../utils/downloads';
import { formatDurationMinutes, formatEpisodeCode, formatReleaseDate } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';
import { getEpisodeDisplayState, localTodayIso } from './episodeDisplayState';

interface EpisodeListProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  activeSeason: number;
  /** Cards side by side on the title page, rows under each other next to the player. */
  layout: 'cards' | 'rows';
  onSelectSeason: (seasonNum: number) => void;
  onSelectEpisode: (ep: EpisodeItem, seasonNum: number) => void;
  isEpisodeInteractive?: (ep: EpisodeItem, isDownloading: boolean) => boolean;
  playingSeason?: number;
  playingEpisode?: number;
  headerActions?: ReactNode;
  todayIso?: string;
}

export function EpisodeList({
  item,
  seasonGroups,
  activeSeason,
  layout,
  onSelectSeason,
  onSelectEpisode,
  isEpisodeInteractive,
  playingSeason,
  playingEpisode,
  headerActions,
  todayIso,
}: EpisodeListProps) {
  const titleKey = `${item.id}:${item.format}:${item.tmdbId}`;
  const [filterState, setFilterState] = useState<{ titleKey: string; query: string }>({
    titleKey,
    query: '',
  });
  const query = filterState.titleKey === titleKey ? filterState.query.trim().toLowerCase() : '';
  const startRef = useRef<HTMLButtonElement>(null);

  const isCards = layout === 'cards';
  const isMultiSeason = seasonGroups.length > 1;
  const group = seasonGroups.find((g) => g.seasonNum === activeSeason) || seasonGroups[0];

  const episodes = useMemo(() => {
    const all = group?.episodes || [];
    if (!query) return all;
    return all.filter(
      (ep) =>
        ep.title.toLowerCase().includes(query) ||
        String(ep.number).includes(query) ||
        (isCards && ep.overview.toLowerCase().includes(query))
    );
  }, [group, query, isCards]);

  // The list opens at the episode that is playing, or the one to watch next
  const startEpisode = isCards
    ? item.resumeEpisode !== undefined && (item.resumeSeason ?? 1) === group?.seasonNum
      ? item.resumeEpisode
      : group?.episodes.find((ep) => ep.downloaded && !ep.watched)?.number
    : playingSeason === group?.seasonNum
      ? playingEpisode
      : undefined;

  useEffect(() => {
    const start = startRef.current;
    const list = start?.parentElement;
    const first = list?.firstElementChild;
    if (!start || !list || !(first instanceof HTMLElement)) return;
    if (isCards) {
      // Part of the episode before it stays in view, clear of the faded edge
      const peek = window.matchMedia('(pointer: fine)').matches ? 64 : 0;
      list.scrollLeft = start.offsetLeft - first.offsetLeft - peek;
    } else {
      list.scrollTop =
        start.offsetTop - first.offsetTop - (list.clientHeight - start.offsetHeight) / 2;
    }
  }, [titleKey, group?.seasonNum, startEpisode, isCards, query]);

  if (!group) return null;

  const today = todayIso ?? localTodayIso();
  const running = listSeasonDownloads(item.downloads, group.seasonNum);
  const hasOverviews = isCards && group.episodes.some((ep) => ep.overview.trim());

  const controls = (
    <>
      {isMultiSeason && (
        <div
          className={isCards ? '' : 'min-w-0 flex-1 [&_button]:w-full [&_button]:justify-between'}
        >
          <SelectMenu
            ariaLabel="Season"
            align="left"
            value={String(group.seasonNum)}
            options={seasonGroups.map((g) => ({
              value: String(g.seasonNum),
              label: `Season ${g.seasonNum} · ${g.downloadedCount}/${g.total}`,
            }))}
            onChange={(value) => onSelectSeason(Number(value))}
          />
        </div>
      )}
      <div className={`relative min-w-0 flex-1 ${isCards ? 'sm:w-52 sm:flex-none' : ''}`}>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          aria-label="Filter episodes"
          value={filterState.titleKey === titleKey ? filterState.query : ''}
          onChange={(e) => setFilterState({ titleKey, query: e.target.value })}
          placeholder="Filter episodes..."
          className="h-8 w-full rounded-xl border border-white/10 bg-[#0e0e13] pl-9 pr-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-white/25 pointer-coarse:h-10"
        />
      </div>
      {headerActions}
    </>
  );

  const downloadLines = running.map((download) => (
    <p key={download.id} className="text-xs tabular-nums text-zinc-300">
      {running.length > 1 &&
        download.episodes.length > 0 &&
        `${formatEpisodes(download.episodes.map((e) => e.number))}: `}
      {describeStep(download)}
      {getProgress(download) !== undefined && ` · ${getProgress(download)}%`}
    </p>
  ));

  const list = episodes.map((ep) => {
    const season = ep.season ?? 1;
    const display = getEpisodeDisplayState(ep, { playingSeason, playingEpisode });
    const isPlaying = display.state === 'playing';
    const isResume =
      isCards && item.resumeEpisode === ep.number && (item.resumeSeason ?? 1) === season;
    const airDate = ep.airDate ? ep.airDate.slice(0, 10) : '';
    const isUpcoming = airDate > today;
    const downloadPct = running
      .flatMap((d) => d.episodes)
      .find((e) => e.number === ep.number)?.progressPct;
    const interactive = isEpisodeInteractive
      ? isEpisodeInteractive(ep, isEpisodeDownloading(running, ep.number))
      : ep.downloaded;
    const code = formatEpisodeCode(ep.number, season, isMultiSeason);

    const status = isPlaying ? (
      <span className="font-semibold text-accent">Playing</span>
    ) : isResume ? (
      <span className="font-semibold text-accent">Resume</span>
    ) : !ep.downloaded && downloadPct !== undefined ? (
      <span className="font-semibold tabular-nums text-zinc-200">{downloadPct}%</span>
    ) : !ep.downloaded ? (
      <span className="font-medium text-zinc-400">{isUpcoming ? 'Upcoming' : 'Not Installed'}</span>
    ) : display.state === 'in-progress' ? (
      <span
        title={`${Math.round(display.progressPct)}% watched`}
        className="font-semibold text-accent"
      >
        In Progress
      </span>
    ) : display.state === 'watched' ? (
      <span className="font-medium text-emerald-400/85">Watched</span>
    ) : null;

    const text = (
      <>
        <span
          className={`block text-[13px] font-medium transition-colors group-hover:text-white ${
            isCards ? 'truncate' : 'line-clamp-2 leading-snug'
          } ${isPlaying ? 'text-white' : 'text-zinc-100'}`}
        >
          {ep.title}
        </span>
        {/* One line everywhere, with the status always at its end. Details that do not fit are left out. */}
        <span className="mt-1 flex h-4 items-center justify-between gap-2 overflow-hidden text-[11px] leading-4">
          <MetaLine tight className="h-4 text-zinc-500">
            {isCards && airDate && (
              <span>
                {isUpcoming ? 'Airs ' : ''}
                {formatReleaseDate(ep.airDate, ep.airDate)}
              </span>
            )}
            {ep.durationMin > 0 && <span>{formatDurationMinutes(ep.durationMin)}</span>}
            {isCards && ep.downloaded && ep.subtitles && <span>{ep.subtitles}</span>}
          </MetaLine>
          <span className="flex shrink-0 items-center gap-1">
            {display.showWatchedCheck && (
              <span title="Watched" className="text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
              </span>
            )}
            {status}
          </span>
        </span>
      </>
    );

    const cover = (
      <CardCover
        src={ep.still || item.backdrop || item.poster}
        className="aspect-video"
        progressPct={display.progressPct}
        actions={
          ep.downloaded &&
          !isPlaying && (
            <span
              className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS} ${isCards ? '' : 'scale-75 hover:scale-[0.82]'}`}
            >
              <PlayIcon />
            </span>
          )
        }
      >
        <span
          className={`absolute rounded-md bg-black/80 font-mono font-bold text-white ${
            isCards
              ? 'left-2 top-2 px-1.5 py-0.5 text-[10px]'
              : 'left-1 top-1 px-1 py-0.5 text-[9px]'
          }`}
        >
          {code}
        </span>
      </CardCover>
    );

    return (
      <button
        key={`${season}-${ep.number}`}
        ref={ep.number === startEpisode ? startRef : undefined}
        type="button"
        disabled={!interactive}
        aria-current={isPlaying ? 'true' : undefined}
        onClick={() => onSelectEpisode(ep, season)}
        className={`group shrink-0 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none ${
          ep.downloaded ? '' : 'opacity-60'
        } ${
          isCards
            ? 'w-[248px] sm:w-[300px]'
            : `flex w-full items-center gap-3 p-2 transition-colors ${
                isPlaying ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
              }`
        }`}
      >
        {isCards ? (
          <>
            {cover}
            <span className="mt-2.5 block px-0.5">
              {text}
              {hasOverviews && (
                <span className="mt-1.5 line-clamp-2 h-8 text-[11px] leading-4 text-zinc-400">
                  {ep.overview}
                </span>
              )}
            </span>
          </>
        ) : (
          <>
            <span className="block w-28 shrink-0">{cover}</span>
            <span className="min-w-0 flex-1">{text}</span>
          </>
        )}
      </button>
    );
  });

  const empty = (
    <p className="py-10 text-center text-xs text-zinc-500">No episodes match this filter</p>
  );

  if (!isCards) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-2 border-b border-white/[0.06] p-3">
          <div className="flex items-center gap-2">{controls}</div>
          {downloadLines}
        </div>
        <div
          key={group.seasonNum}
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
        >
          {list.length > 0 ? list : empty}
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          Episodes
          {!isMultiSeason && (
            <span className="ml-2 font-sans text-xs font-medium tracking-normal tabular-nums text-zinc-500">
              {group.downloadedCount}/{group.total}
            </span>
          )}
        </h2>
        <div
          className={`flex min-w-0 flex-1 items-center gap-2 sm:justify-end ${
            isMultiSeason ? 'max-sm:basis-full' : ''
          }`}
        >
          {controls}
        </div>
      </div>
      {downloadLines}
      {list.length > 0 ? (
        <ScrollRow
          key={group.seasonNum}
          label="Episodes"
          className="gap-3 sm:gap-4"
          arrowOffsetClass="top-[84px]"
        >
          {list}
        </ScrollRow>
      ) : (
        empty
      )}
    </section>
  );
}
