import { GenreTags } from '../../components/media/GenreTags';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import type { MediaItem } from '../../types';
import { formatSeason } from '../../utils/format';
import type { SeasonGroup } from '../../utils/seasons';

interface DetailHeroInfoProps {
  item: MediaItem;
  shown: MediaItem;
  seasonGroup: SeasonGroup | undefined;
  isDivided: boolean;
  showsAll: boolean;
  showsAniList: boolean;
  hasAniList: boolean;
  aniListLabel: string | false | null | undefined;
  aniListMatchState: string | undefined;
  onOpenAniList: () => void;
}

export function DetailHeroInfo({
  item,
  shown,
  seasonGroup,
  isDivided,
  showsAll,
  showsAniList,
  hasAniList,
  aniListLabel,
  aniListMatchState,
  onOpenAniList,
}: DetailHeroInfoProps) {
  return (
    <div className="self-center md:self-auto">
      <MediaMetaBar item={shown} />

      <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
        {item.title}
      </h1>
      {(seasonGroup || (isDivided && showsAll)) && (
        <p className="mt-1 font-display text-lg font-bold tracking-tight text-zinc-300 sm:text-2xl">
          {seasonGroup ? formatSeason(seasonGroup.seasonNum) : 'All Episodes'}
        </p>
      )}

      <GenreTags genres={item.genres} className="mt-3" />

      {showsAniList && (
        <button
          type="button"
          disabled={!hasAniList}
          onClick={onOpenAniList}
          className={`relative mt-3 block whitespace-nowrap text-xs font-medium transition-colors after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:text-white hover:underline underline-offset-4 pointer-coarse:underline ${
            aniListMatchState === 'unsure' ? 'text-amber-200' : 'text-zinc-100'
          }`}
        >
          {/* The place is kept until AniList answered */}
          {['AniList', aniListLabel].filter(Boolean).join(': ')}
        </button>
      )}
    </div>
  );
}
