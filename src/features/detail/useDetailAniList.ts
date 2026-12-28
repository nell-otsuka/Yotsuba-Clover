import { useState } from 'react';
import type { AniListMatchQuery } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import type { NotifyFn } from '../../hooks/useToasts';
import type { MediaItem } from '../../types';
import { aniListShortLabel, buildAniListQuery } from '../../utils/anilist';
import type { DetailSeasonContext } from './detailHelpers';

const NO_ANILIST_QUERY: AniListMatchQuery = {
  key: '',
  title: '',
  isMovie: false,
  season: 1,
  episode: 1,
};

function shouldEnableAniList(
  item: MediaItem,
  context: DetailSeasonContext,
  aniListConnected: boolean
): boolean {
  if (!aniListConnected || item.category !== 'anime') return false;
  if (context.isMovie || item.episodes?.length === 0) return true;
  // Every season has its own entry, so the page of several seasons has none
  const isSingleScope = !context.isDivided || (context.pageSeason ?? context.onlySeason) !== undefined;
  return (
    isSingleScope &&
    context.seasonGroups.some((g) => g.seasonNum === context.activeSeason && g.seasonNum)
  );
}

interface UseDetailAniListOptions {
  item: MediaItem;
  context: DetailSeasonContext;
  aniListConnected: boolean;
  onNotify: NotifyFn;
}

export function useDetailAniList({
  item,
  context,
  aniListConnected,
  onNotify,
}: UseDetailAniListOptions) {
  const [aniListOpen, setAniListOpen] = useState<{ season: number } | null>(null);
  const hasAniList = shouldEnableAniList(item, context, aniListConnected);

  const buildQuery = (season: number) =>
    buildAniListQuery(
      item,
      context.realGroups,
      season,
      (season === (item.resumeSeason ?? 1) && item.resumeEpisode) ||
        context.seasonGroups.find((g) => g.seasonNum === season)?.episodes[0]?.number ||
        1
    );

  const aniListQuery = hasAniList ? buildQuery(context.activeSeason) : null;
  const aniList = useAniListSync({
    enabled: hasAniList,
    query: aniListQuery ?? NO_ANILIST_QUERY,
    autoSync: false,
    watchedPct: 0,
    fromCopy: true,
    onNotify,
  });

  /** Its line is there from the start, so nothing below it moves. */
  const showsAniList =
    hasAniList ||
    (context.isLoading && aniListConnected && item.category === 'anime' && !context.hasManySeasons);
  const aniListLabel =
    aniListQuery && aniList.match && aniListShortLabel(aniList.match, aniListQuery.isMovie);

  return {
    aniListOpen,
    setAniListOpen,
    hasAniList,
    showsAniList,
    aniListLabel,
    aniList,
    buildQuery,
  };
}
