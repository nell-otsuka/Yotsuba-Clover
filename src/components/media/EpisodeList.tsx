import { useEffect, useMemo, useRef, useState } from 'react';
import type { MarkChoice } from '../../api/libraryApi';
import { useFeatures } from '../../hooks/useFeatures';
import type { EpisodeItem, MediaItem } from '../../types';
import {
  describeEpisodeDownload,
  isInShownSeason,
  listSeasonDownloads,
} from '../../utils/downloads';
import { episodeTitle, isEpisodeQuery, shownNumber } from '../../utils/format';
import {
  findNextInOrder,
  findNextInSeason,
  listAnnounced,
  orderByRelease,
} from '../../utils/seasons';
import type { SeasonGroup } from '../../utils/seasons';
import { ScrollRow } from '../ui/ScrollRow';
import { localTodayIso } from './episodeDisplayState';
import { EpisodeDownloadLines, EpisodeListControls } from './EpisodeListHeader';
import { EpisodeItemCard } from './EpisodeListParts';

interface EpisodeListProps {
  item: MediaItem;
  /** Episodes, unless it says so. */
  heading?: string;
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
  /** What is in the player, and how far it is right now, so the bar moves with it. */
  playing?: { season: number; episode?: number; pct?: number };
  /** Marks by hand what was seen. */
  onMark?: (choice: MarkChoice) => void;
  todayIso?: string;
}

const keyOf = (episode: EpisodeItem) =>
  episode.unlisted ? `al-${episode.place ?? episode.number}` : `${episode.season ?? 1}-${episode.number}`;

function findStartEpisode(
  item: MediaItem,
  shownEpisodes: EpisodeItem[],
  group: SeasonGroup | undefined,
  options: { isCards: boolean; isAll: boolean; playingSeason?: number; playingEpisode?: number }
): EpisodeItem | undefined {
  const findShown = (season = 1, episode?: number) =>
    shownEpisodes.find((ep) => (ep.season ?? 1) === season && ep.number === episode);
  if (!options.isCards) return findShown(options.playingSeason, options.playingEpisode);
  return (
    findShown(item.resumeSeason, item.resumeEpisode) ??
    (options.isAll
      ? findNextInOrder(shownEpisodes)
      : (shownEpisodes.find((ep) => ep.downloaded && !ep.watched) ??
        (group && findNextInSeason(group))))
  );
}

function filterShownEpisodes(
  shownEpisodes: EpisodeItem[],
  query: string,
  joined: MediaItem['joined'],
  isAll: boolean,
  isCards: boolean
): EpisodeItem[] {
  if (!query) return shownEpisodes;
  return shownEpisodes.filter((ep) => {
    const number =
      ep.place !== undefined && ep.displaySeason === undefined
        ? ep.place
        : shownNumber({ joined }, ep.number, ep.season);
    return (
      episodeTitle({ joined }, ep).toLowerCase().includes(query) ||
      String(number).includes(query) ||
      (isAll && isEpisodeQuery(query, number, ep.season)) ||
      (isCards && ep.overview.toLowerCase().includes(query))
    );
  });
}

function scrollEpisodeIntoView(startEl: HTMLDivElement | null, isCards: boolean) {
  const list = startEl?.parentElement;
  const first = list?.firstElementChild;
  if (!startEl || !list || !(first instanceof HTMLElement)) return;
  if (isCards) {
    // Part of the episode before it stays in view, clear of the faded edge
    const peek = window.matchMedia('(pointer: fine)').matches ? 64 : 0;
    list.scrollLeft = startEl.offsetLeft - first.offsetLeft - peek;
  } else {
    list.scrollTop =
      startEl.offsetTop - first.offsetTop - (list.clientHeight - startEl.offsetHeight) / 2;
  }
}

function EpisodeCardsSection({
  heading,
  hasMenu,
  isAll,
  group,
  controls,
  shownSeason,
  list,
  empty,
}: {
  heading: string;
  hasMenu: boolean;
  isAll: boolean;
  group: SeasonGroup;
  controls: React.ReactNode;
  shownSeason: number | 'all' | undefined;
  list: React.ReactNode[];
  empty: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          {heading}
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
          label={heading}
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

export function EpisodeList({
  item,
  heading = 'Episodes',
  seasonGroups,
  activeSeason,
  layout,
  onSelectSeason,
  onSelectEpisode,
  onPickRelease,
  playing,
  onMark,
  todayIso,
}: EpisodeListProps) {
  const language = useFeatures().subtitleLanguage.name;
  const titleKey = `${item.id}:${item.format}:${item.tmdbId}`;
  const [filterState, setFilterState] = useState<{ titleKey: string; query: string }>({
    titleKey,
    query: '',
  });
  const rawQuery = filterState.titleKey === titleKey ? filterState.query : '';
  const query = rawQuery.trim().toLowerCase();
  const startRef = useRef<HTMLDivElement>(null);

  const { season: playingSeason, episode: playingEpisode, pct: playingPct } = playing ?? {};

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

  const episodes = useMemo(
    () => filterShownEpisodes(shownEpisodes, query, item.joined, isAll, isCards),
    [shownEpisodes, query, isCards, isAll, item.joined]
  );

  const start = findStartEpisode(item, shownEpisodes, group, {
    isCards,
    isAll,
    playingSeason,
    playingEpisode,
  });
  const startKey = start && keyOf(start);

  useEffect(() => {
    scrollEpisodeIntoView(startRef.current, isCards);
  }, [titleKey, shownSeason, startKey, isCards, query]);

  if (!group) return null;

  const today = todayIso ?? localTodayIso();
  const announced = listAnnounced(item);
  const running = listSeasonDownloads(item.downloads, 'all').filter(
    (d) => isAll || isInShownSeason(item, d, group.seasonNum)
  );
  const hasOverviews = isCards && shownEpisodes.some((ep) => ep.overview.trim());

  const controls = (
    <EpisodeListControls
      hasMenu={hasMenu}
      seasonGroups={seasonGroups}
      shownSeason={shownSeason}
      activeGroup={group}
      isAll={isAll}
      isCards={isCards}
      query={rawQuery}
      onSelectSeason={onSelectSeason}
      onQueryChange={(nextQuery) => setFilterState({ titleKey, query: nextQuery })}
    />
  );

  const list = episodes.map((ep) => {
    const airDate = ep.airDate ? ep.airDate.slice(0, 10) : '';
    const isUpcoming = !ep.downloaded && (airDate > today || announced.has(ep));
    const coming = ep.unlisted ? [] : listSeasonDownloads(running, ep.season ?? 1);
    const download = ep.downloaded ? null : describeEpisodeDownload(coming, ep.number);
    return (
      <EpisodeItemCard
        key={keyOf(ep)}
        item={item}
        ep={ep}
        earlierEpisodes={shownEpisodes.slice(0, shownEpisodes.indexOf(ep))}
        isCards={isCards}
        hasOverviews={hasOverviews}
        isUpcoming={isUpcoming}
        download={download}
        playback={{ season: playingSeason, episode: playingEpisode, pct: playingPct }}
        startRef={keyOf(ep) === startKey ? startRef : undefined}
        onSelectEpisode={onSelectEpisode}
        onPickRelease={onPickRelease}
        onMark={onMark}
      />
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
          <EpisodeDownloadLines item={item} running={running} language={language} />
        </div>
        <div key={shownSeason} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">
          {list.length > 0 ? list : empty}
        </div>
      </div>
    );
  }

  return (
    <EpisodeCardsSection
      heading={heading}
      hasMenu={hasMenu}
      isAll={isAll}
      group={group}
      controls={controls}
      shownSeason={shownSeason}
      list={list}
      empty={empty}
    />
  );
}
