import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '../types';
import { isMovieFormat } from '../utils/format';
import {
  resolveInitialEpisode,
  resolveInitialSeason,
  resolvePlayableJellyfinId,
} from '../utils/playbackHelpers';
import type { SeasonGroup } from '../utils/seasons';
import {
  getAdjacentEpisodes,
  groupEpisodesBySeason,
  groupForDisplay,
  pickDefaultSeason,
} from '../utils/seasons';
import { useReleaseOrder } from './useReleaseOrder';

interface UseWatchEpisodeStateOptions {
  item: MediaItem;
  initialSeason?: number;
  initialEpisode?: number;
  skipRecaps: boolean;
  /** Another episode was opened from outside the player, for example with Back. */
  onEpisodeLeft: () => void;
}

function findEpisodeDisplaySeason(
  episodes: MediaItem['episodes'],
  season: number,
  episode: number
): number {
  const found = episodes?.find((e) => (e.season ?? 1) === season && e.number === episode);
  return found?.displaySeason ?? season;
}

interface EpisodeNavSyncParams {
  item: MediaItem;
  initialSeason?: number;
  initialEpisode?: number;
  firstDownloadedSeason: number | undefined;
  hasEpisodes: boolean;
  seasonGroups: SeasonGroup[];
  epNum: number;
  playingSeason: number;
  onEpisodeLeft: () => void;
  setPlayingSeason: (s: number) => void;
  setBrowsingSeason: (s: number) => void;
  setEpNum: (e: number) => void;
}

function useEpisodeNavSync(p: EpisodeNavSyncParams) {
  const { item, initialSeason, initialEpisode, firstDownloadedSeason, hasEpisodes, seasonGroups } = p;
  const onEpisodeLeftRef = useRef(p.onEpisodeLeft);
  onEpisodeLeftRef.current = p.onEpisodeLeft;
  const defaultsRef = useRef({
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    firstDownloadedSeason,
    seasonGroups,
  });
  defaultsRef.current = {
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    firstDownloadedSeason,
    seasonGroups,
  };
  const lastNavKeyRef = useRef(`${initialSeason ?? ''}:${initialEpisode ?? ''}`);
  const { setPlayingSeason, setBrowsingSeason, setEpNum } = p;
  const playingRef = useRef({ season: p.playingSeason, episode: p.epNum });
  playingRef.current = { season: p.playingSeason, episode: p.epNum };

  useEffect(() => {
    const navKey = `${initialSeason ?? ''}:${initialEpisode ?? ''}`;
    if (navKey === lastNavKeyRef.current) return;
    lastNavKeyRef.current = navKey;
    const d = defaultsRef.current;
    const nextSeason = resolveInitialSeason({
      initialSeason,
      resumeSeason: d.resumeSeason,
      firstDownloadedSeason: d.firstDownloadedSeason,
    });
    const nextEp = resolveInitialEpisode(d.seasonGroups, nextSeason, {
      initialEpisode,
      resumeEpisode: d.resumeEpisode,
    });
    // One picked in the player was saved already, and the time can still be from the last video
    if (nextSeason === playingRef.current.season && nextEp === playingRef.current.episode) return;
    onEpisodeLeftRef.current();
    const nextEpObj = d.seasonGroups
      .flatMap((g) => g.episodes)
      .find((e) => (e.season ?? 1) === nextSeason && e.number === nextEp);
    setPlayingSeason(nextSeason);
    setBrowsingSeason(nextEpObj?.displaySeason ?? nextSeason);
    setEpNum(nextEp);
  }, [initialSeason, initialEpisode, setPlayingSeason, setBrowsingSeason, setEpNum]);

  // Cold-playing an unwatched series mounts with epNum=0 before loadItemDetail hydrates episodes
  useEffect(() => {
    if (!hasEpisodes || p.epNum > 0 || initialEpisode !== undefined) return;
    if (item.episodes?.some((e) => e.number === p.epNum && (e.season ?? 1) === p.playingSeason)) return;
    const nextSeason = resolveInitialSeason({
      initialSeason,
      resumeSeason: item.resumeSeason,
      firstDownloadedSeason,
    });
    const nextEp = resolveInitialEpisode(seasonGroups, nextSeason, { resumeEpisode: item.resumeEpisode });
    if (nextEp > 0) {
      setPlayingSeason(nextSeason);
      setBrowsingSeason(findEpisodeDisplaySeason(item.episodes, nextSeason, nextEp));
      setEpNum(nextEp);
    }
  }, [hasEpisodes, p.epNum, initialEpisode, initialSeason, item.resumeSeason, item.resumeEpisode, firstDownloadedSeason, seasonGroups, item.episodes, p.playingSeason, setPlayingSeason, setBrowsingSeason, setEpNum]);
}

function useEpisodeAdjacency(
  item: MediaItem,
  hasEpisodes: boolean,
  playingSeason: number,
  epNum: number,
  showsAll: boolean,
  skipRecaps: boolean
) {
  const currentEpisode = useMemo(
    () =>
      hasEpisodes
        ? item.episodes?.find((e) => (e.season ?? 1) === playingSeason && e.number === epNum)
        : undefined,
    [hasEpisodes, item.episodes, playingSeason, epNum]
  );
  const adjacent = useMemo(
    // A rewatch goes through its seasons
    () => getAdjacentEpisodes(item.episodes, playingSeason, epNum, undefined, showsAll && !item.rewatch, skipRecaps),
    [item.episodes, item.rewatch, playingSeason, epNum, showsAll, skipRecaps]
  );
  const rewatched = item.rewatch?.seasons;
  const currentEffectiveSeason = currentEpisode?.displaySeason ?? playingSeason;
  const endsRewatch = Boolean(
    rewatched?.includes(currentEffectiveSeason) &&
      adjacent.next &&
      !rewatched.includes(adjacent.next.displaySeason ?? adjacent.next.season ?? 1)
  );
  return {
    currentEpisode,
    prevEpObj: adjacent.prev,
    nextEpObj: adjacent.next,
    missingEp: adjacent.missing,
    continueEp: adjacent.afterMissing,
    currentEffectiveSeason,
    endsRewatch,
  };
}

export function useWatchEpisodeState(options: UseWatchEpisodeStateOptions) {
  const { item, initialSeason, initialEpisode, skipRecaps, onEpisodeLeft } = options;
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const shownGroups = useMemo(() => groupForDisplay(item), [item]);
  const hasEpisodes = seasonGroups.length > 0;
  // A series knows its episodes only after the media server answered
  const waitingForEpisodes =
    !item.episodes && !item.isDetailLoaded && Boolean(item.jellyfinId) && !isMovieFormat(item.format);
  const firstDownloadedSeason = pickDefaultSeason(seasonGroups);

  const [playingSeason, setPlayingSeason] = useState(() =>
    resolveInitialSeason({ initialSeason, resumeSeason: item.resumeSeason, firstDownloadedSeason })
  );
  const [epNum, setEpNum] = useState(() =>
    resolveInitialEpisode(seasonGroups, playingSeason, { initialEpisode, resumeEpisode: item.resumeEpisode })
  );
  const [browsingSeason, setBrowsingSeason] = useState(() =>
    findEpisodeDisplaySeason(item.episodes, playingSeason, epNum)
  );
  const [keepsReleaseOrder, setInReleaseOrder] = useReleaseOrder(item);
  const showsAll = keepsReleaseOrder && shownGroups.length > 1;

  useEpisodeNavSync({
    item, initialSeason, initialEpisode, firstDownloadedSeason, hasEpisodes, seasonGroups,
    epNum, playingSeason, onEpisodeLeft, setPlayingSeason, setBrowsingSeason, setEpNum,
  });

  const playableJellyfinId = useMemo(
    () => (waitingForEpisodes ? null : resolvePlayableJellyfinId(item, hasEpisodes ? epNum : undefined, playingSeason)),
    [item, waitingForEpisodes, hasEpisodes, epNum, playingSeason]
  );
  const notInstalledTitle = isMovieFormat(item.format) ? 'Movie Not Installed' : 'Episode Not Installed';
  const adjacency = useEpisodeAdjacency(item, hasEpisodes, playingSeason, epNum, showsAll, skipRecaps);

  return {
    seasonGroups,
    shownGroups,
    hasEpisodes,
    waitingForEpisodes,
    playingSeason,
    setPlayingSeason,
    epNum,
    setEpNum,
    browsingSeason,
    setBrowsingSeason,
    setInReleaseOrder,
    showsAll,
    playableJellyfinId,
    notInstalledTitle,
    ...adjacency,
  };
}
