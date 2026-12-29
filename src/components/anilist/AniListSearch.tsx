import { useCallback } from 'react';
import type { AniListMedia } from '../../api/anilistApi';
import { describeAniListProblem } from '../../hooks/useAniListSync';
import { aniListDetails, aniListTitle } from '../../utils/anilist';
import { TitleCover, TitleSearch } from '../ui/TitleSearch';

export function AniListCover({ media, size }: { media?: AniListMedia; size: 'sm' | 'md' }) {
  return <TitleCover src={media?.cover} size={size} />;
}

interface AniListSearchProps {
  initialQuery: string;
  onSearch: (q: string) => Promise<AniListMedia[]>;
  onPick: (mediaId: number) => void;
  onBack: () => void;
}

export function AniListSearch({ initialQuery, onSearch, onPick, onBack }: AniListSearchProps) {
  const search = useCallback(
    async (q: string) =>
      (await onSearch(q)).map((media) => ({
        id: String(media.id),
        title: aniListTitle(media),
        details: aniListDetails(media),
        cover: media.cover,
      })),
    [onSearch]
  );
  return (
    <TitleSearch
      label="Search AniList"
      initialQuery={initialQuery}
      onSearch={search}
      describeProblem={describeAniListProblem}
      onPick={(id) => onPick(Number(id))}
      onBack={onBack}
    />
  );
}
