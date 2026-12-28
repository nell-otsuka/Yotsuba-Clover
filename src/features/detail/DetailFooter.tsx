import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { MoreLikeThis } from '../../components/media/MoreLikeThis';
import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import type { MediaItem, Trailer } from '../../types';
import { CastStrip } from './CastStrip';
import type {
  DetailViewActions,
  DetailViewCapabilities,
  DetailViewNavigation,
} from './DetailView';
import type { useDetailAniList } from './useDetailAniList';

interface DetailFooterProps {
  item: MediaItem;
  allItems: MediaItem[];
  trailers: Trailer[] | undefined;
  isLoading: boolean;
  aniListState: ReturnType<typeof useDetailAniList>;
  capabilities: DetailViewCapabilities;
  navigation: DetailViewNavigation;
  actions: DetailViewActions;
  stopRequest: ConfirmRequest | null;
  onCloseStop: () => void;
}

export function DetailFooter({
  item,
  allItems,
  trailers,
  isLoading,
  aniListState,
  capabilities,
  navigation,
  actions,
  stopRequest,
  onCloseStop,
}: DetailFooterProps) {
  const matchState = aniListState.aniList.match?.state;
  const dialogQuery =
    aniListState.aniListOpen && aniListState.hasAniList
      ? aniListState.buildQuery(aniListState.aniListOpen.season)
      : null;

  return (
    <>
      <AniListMatchDialog
        query={dialogQuery}
        editing={{
          itemId: item.id,
          isWhole: Boolean(item.joined),
          isUnsure: matchState === 'unsure' || matchState === 'none',
          onEntryShown: aniListState.aniList.showEntry,
          onEntrySaved: actions.onAniListChanged,
        }}
        onClose={() => aniListState.setAniListOpen(null)}
        onMatched={() => {
          aniListState.aniList.reload();
          actions.onAniListChanged();
        }}
        onNotify={actions.onNotify}
      />
      <ConfirmDialog request={stopRequest} onClose={onCloseStop} />
      <div className={isLoading || !trailers ? 'hidden' : 'contents'}>
        <CastStrip cast={item.cast} />
        <MoreLikeThis
          item={item}
          allItems={allItems}
          onOpenItem={navigation.onOpenItem}
          onWatchItem={navigation.onWatchItem}
          onDownload={capabilities.isAdmin ? actions.onOpenReleases : undefined}
          onToggleInCatalog={capabilities.isAdmin ? actions.onToggleInCatalog : undefined}
        />
      </div>
    </>
  );
}
