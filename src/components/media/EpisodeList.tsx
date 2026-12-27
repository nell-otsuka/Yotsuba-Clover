import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Search, X } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import { CardMenu } from '../ui/CardMenu';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../ui/CardCover';
import { MetaLine } from '../ui/MetaLine';
import { ScrollRow } from '../ui/ScrollRow';
import { SelectMenu } from '../ui/SelectMenu';
import { useFeatures } from '../../hooks/useFeatures';
import type { EpisodeItem, MediaItem } from '../../types';
import {
  describeStep,
  formatEpisodes,
  getProgress,
  describeEpisodeDownload,
  isInShownSeason,
  listSeasonDownloads,
} from '../../utils/downloads';
import {
  episodeTitle,
  formatDurationMinutes,
  formatEpisodeLabel,
  formatReleaseDate,
  formatSeason,
  isEpisodeQuery,
  shownNumber,
} from '../../utils/format';
import {
  describeInstalled,
  findNextInOrder,
  findNextInSeason,
  listAnnounced,
  orderByRelease,
  SeasonGroup,
} from '../../utils/seasons';
import { listEpisodeMarks } from './markActions';
import { getEpisodeDisplayState, localTodayIso } from './episodeDisplayState';

interface EpisodeListProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  /** Or everything in the order it came out. */
  activeSeason: number | 'all';
  /** Cards side by side on the title page, rows under each other next to the player. */
  layout: 'cards' | 'rows';
  /** Shows the season menu. */
  onSelectSeason?: (season: number | 'all') => void;
  onSelectEpisode: (ep: EpisodeItem, seasonNum: number) => void;
  /** Opens Pick Release for an episode that is out but not installed. Missing for viewers. */
  onPickRelease?: (seasonNum: number, epNumber: number) => void;
  playingSeason?: number;
  playingEpisode?: number;
  /** How far the video is right now, so the bar moves with it. */
  playingPct?: number;
  /** Marks by hand what was seen. */
  onMark?: (choice: MarkChoice) => void;
  todayIso?: string;
}

const keyOf = (episode: EpisodeItem) => `${episode.season ?? 1}-${episode.number}`;

export function EpisodeList({
  item,
  seasonGroups,
  activeSeason,
  layout,
  onSelectSeason,
  onSelectEpisode,
  onPickRelease,
  playingSeason,
  playingEpisode,
  playingPct,
  onMark,
  todayIso,
}: EpisodeListProps) {
  const language = useFeatures().subtitleLanguage.name;
  const titleKey = `${item.id}:${item.format}:${item.tmdbId}`;
  const [filterState, setFilterState] = useState<{ titleKey: string; query: string }>({
    titleKey,
    query: '',
  });
  const query = filterState.titleKey === titleKey ? filterState.query.trim().toLowerCase() : '';
  const startRef = useRef<HTMLDivElement>(null);

  const isCards = layout === 'cards';
  const isMultiSeason = seasonGroups.length > 1;
  const hasMenu = isMultiSeason && Boolean(onSelectSeason);
  const group = seasonGroups.find((g) => g.seasonNum === activeSeason) || seasonGroups[0];
  const isAll = activeSeason === 'all' && isMultiSeason;
  const shownSeason = isAll ? 'all' : group?.seasonNum;
  const shownEpisodes = useMemo(
    () => (isAll ? orderByRelease(seasonGroups.flatMap((g) => g.episodes)) : group?.episodes) ?? [],
    [isAll, seasonGroups, group]
  );

  const episodes = useMemo(() => {
    if (!query) return shownEpisodes;
    return shownEpisodes.filter((ep) => {
      const number = shownNumber({ joined: item.joined }, ep.number, ep.season);
      return (
        episodeTitle({ joined: item.joined }, ep).toLowerCase().includes(query) ||
        String(number).includes(query) ||
        (isAll && isEpisodeQuery(query, number, ep.season)) ||
        (isCards && ep.overview.toLowerCase().includes(query))
      );
    });
  }, [shownEpisodes, query, isCards, isAll, item.joined]);

  // The list opens at the episode that is playing, or the one to watch next
  const findShown = (season = 1, episode?: number) =>
    shownEpisodes.find((ep) => (ep.season ?? 1) === season && ep.number === episode);
  const start = isCards
    ? (findShown(item.resumeSeason, item.resumeEpisode) ??
      (isAll
        ? findNextInOrder(shownEpisodes)
        : (shownEpisodes.find((ep) => ep.downloaded && !ep.watched) ??
          (group && findNextInSeason(group)))))
    : findShown(playingSeason, playingEpisode);
  const startKey = start && keyOf(start);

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
  }, [titleKey, shownSeason, startKey, isCards, query]);

  if (!group) return null;

  const today = todayIso ?? localTodayIso();
  const announced = listAnnounced(item);
  const running = listSeasonDownloads(item.downloads, 'all').filter(
    (d) => isAll || isInShownSeason(item, d, group.seasonNum)
  );
  const hasOverviews = isCards && shownEpisodes.some((ep) => ep.overview.trim());

  const controls = (
    <>
      {onSelectSeason && hasMenu && (
        <div className="min-w-0 flex-1 [&_button]:w-full [&_button]:justify-between">
          <SelectMenu
            ariaLabel="Season"
            align="left"
            value={String(shownSeason)}
            valueLabel={isAll ? undefined : formatSeason(group.seasonNum)}
            options={[
              ...seasonGroups.map((g) => ({
                value: String(g.seasonNum),
                label: `${formatSeason(g.seasonNum)}${describeInstalled(g)}`,
              })),
              { value: 'all', label: 'All' },
            ]}
            onChange={(value) => onSelectSeason(value === 'all' ? value : Number(value))}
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
          placeholder="Filter..."
          className="h-8 w-full rounded-xl border border-white/10 bg-surface-field pl-9 pr-7 text-xs text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-white/25 pointer-coarse:h-10"
        />
        {filterState.titleKey === titleKey && filterState.query && (
          <button
            type="button"
            onClick={() => setFilterState({ titleKey, query: '' })}
            aria-label="Clear filter"
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </>
  );

  const downloadLines = running.map((download) => (
    <p key={download.id} className="text-xs tabular-nums text-zinc-300">
      {running.length > 1 &&
        download.episodes.length > 0 &&
        `${formatEpisodes(
          download.episodes.map((e) => shownNumber(item, e.number, download.season ?? 1)),
          typeof download.season === 'number' ? download.season : null
        )}: `}
      {describeStep(download, language)}
      {getProgress(download) !== undefined && ` ${getProgress(download)}%`}
    </p>
  ));

  const list = episodes.map((ep) => {
    const season = ep.season ?? 1;
    const display = getEpisodeDisplayState(ep, { playingSeason, playingEpisode });
    const isPlaying = display.state === 'playing';
    const isStarted = display.state === 'in-progress';
    const isWatched = display.state === 'watched';
    const airDate = ep.airDate ? ep.airDate.slice(0, 10) : '';
    const isUpcoming = !ep.downloaded && (airDate > today || announced.has(ep));
    const coming = listSeasonDownloads(running, season);
    const download = ep.downloaded ? null : describeEpisodeDownload(coming, ep.number);
    const canPick =
      Boolean(onPickRelease) && !ep.downloaded && !isUpcoming && !download;
    const code = formatEpisodeLabel(item, ep, !isCards);
    const isRecap = ep.specialKind === 'recap';

    const earlier = shownEpisodes.slice(0, shownEpisodes.indexOf(ep));
    const menu = isCards && onMark && ep.downloaded ? listEpisodeMarks(ep, earlier, onMark) : [];

    // One word on where the episode stands, always first in the line of details
    const status = isPlaying ? (
      <span className="font-medium text-accent">Now Playing</span>
    ) : download ? (
      <span className="font-medium tabular-nums text-zinc-200">{download}</span>
    ) : isUpcoming ? (
      <span>{airDate ? `Airs ${formatReleaseDate(ep.airDate, ep.airDate)}` : 'Not Released'}</span>
    ) : canPick ? (
      <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
        <Download className="h-3 w-3" />
        Pick Release
      </span>
    ) : !ep.downloaded ? (
      <span>Not Installed</span>
    ) : isStarted ? (
      <span className="font-medium text-zinc-200">
        {ep.durationMin > 0
          ? `${formatDurationMinutes(Math.max(1, Math.round(ep.durationMin * (1 - display.progressPct / 100))))} left`
          : `${Math.round(display.progressPct)}% watched`}
      </span>
    ) : null;

    const text = (
      <>
        <span
          className={`flex min-w-0 items-center gap-1.5 ${
            menu.length > 0 ? 'pr-7 pointer-coarse:pr-9' : ''
          }`}
        >
          <span
            className={`min-w-0 text-[13px] font-medium transition-colors group-hover:text-white ${
              isCards ? 'truncate' : 'line-clamp-2 leading-snug'
            } ${isPlaying ? 'text-white' : isWatched ? 'text-zinc-400' : 'text-zinc-100'}`}
          >
            {episodeTitle(item, ep)}
          </span>
          {isRecap && (
            <span className="inline-flex shrink-0 items-center rounded-md border border-amber-400/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-300">
              Recap
            </span>
          )}
        </span>
        {/* One line everywhere. Details that do not fit are left out. */}
        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
          {status}
          {ep.durationMin > 0 && !isStarted && <span>{formatDurationMinutes(ep.durationMin)}</span>}
          {isCards && airDate && !isUpcoming && (
            <span>{formatReleaseDate(ep.airDate, ep.airDate)}</span>
          )}
        </MetaLine>
      </>
    );

    const cover = (
      <CardCover
        src={ep.still || item.backdrop || item.poster}
        className="aspect-video"
        progressPct={isPlaying ? (playingPct ?? display.progressPct) : display.progressPct}
        actions={
          (canPick || (ep.downloaded && !isPlaying)) && (
            <span
              className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS} ${isCards ? '' : 'scale-75 hover:scale-[0.82]'}`}
            >
              {canPick ? <Download className="h-5 w-5" /> : <PlayIcon />}
            </span>
          )
        }
      >
        {(isWatched || canPick) && (
          <span className="absolute inset-0 bg-black/50 transition-opacity duration-300 group-hover:opacity-0" />
        )}
        <span
          className={`absolute flex items-center gap-1 rounded-md bg-black/80 font-semibold tabular-nums text-white ${
            isCards
              ? 'left-2 top-2 px-1.5 py-0.5 text-[10px]'
              : 'left-1 top-1 px-1 py-0.5 text-[9px]'
          }`}
        >
          {code}
          {ep.watched && <Check aria-label="Watched" className="h-3 w-3" strokeWidth={3} />}
        </span>
      </CardCover>
    );

    const card = (
      <button
        type="button"
        disabled={!ep.downloaded && !canPick}
        aria-current={isPlaying ? 'true' : undefined}
        onClick={() => (ep.downloaded ? onSelectEpisode(ep, season) : onPickRelease?.(season, ep.number))}
        className={`block w-full rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none ${
          ep.downloaded || canPick ? '' : 'opacity-60'
        } ${
          isCards
            ? ''
            : `flex items-center gap-3 p-2 transition-colors ${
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

    return (
      <div
        key={keyOf(ep)}
        ref={keyOf(ep) === startKey ? startRef : undefined}
        className={`group relative shrink-0 ${isCards ? 'w-[248px] sm:w-[300px]' : ''}`}
      >
        {card}
        <CardMenu ariaLabel={`More actions for ${episodeTitle(item, ep)}`} actions={menu} />
      </div>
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
          key={shownSeason}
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
          {!hasMenu && !isAll && (
            <span className="ml-2 font-sans text-xs font-medium tracking-normal tabular-nums text-zinc-500">
              {group.partial ? `${group.downloadedCount} / ${group.total} Installed` : group.total}
            </span>
          )}
        </h2>
        <div
          className={`flex min-w-0 flex-1 items-center gap-2 sm:justify-end ${
            hasMenu ? 'max-sm:basis-full' : ''
          }`}
        >
          {controls}
        </div>
      </div>
      {list.length > 0 ? (
        <ScrollRow
          key={shownSeason}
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
