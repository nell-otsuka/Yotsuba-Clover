import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { MoreLikeThis } from '../../components/media/MoreLikeThis';
import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import type { NotifyFn } from '../../hooks/useToasts';
import type { MediaItem } from '../../types';
import { CastStrip } from './CastStrip';
import type { useDetailAniList } from './useDetailAniList';

interface DetailFooterProps {
  item: MediaItem;
  allItems: MediaItem[];
  /** Everything above has loaded, so nothing here is pushed down later. */
  isReady: boolean;
  aniListState: Pick<
    ReturnType<typeof useDetailAniList>,
    'aniList' | 'aniListOpen' | 'setAniListOpen' | 'hasAniList' | 'buildQuery'
  >;
  onAniListChanged: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  /** Only for people who can change the library, like `onToggleInCatalog`. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
  onNotify: NotifyFn;
  stopRequest: ConfirmRequest | null;
  onCloseStop: () => void;
}

export function DetailFooter({
  item,
  allItems,
  isReady,
  aniListState,
  onAniListChanged,
  onOpenItem,
  onWatchItem,
  onDownload,
  onToggleInCatalog,
  onNotify,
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
          onEntrySaved: onAniListChanged,
        }}
        onClose={() => aniListState.setAniListOpen(null)}
        onMatched={() => {
          aniListState.aniList.reload();
          onAniListChanged();
        }}
        onNotify={onNotify}
      />
      <ConfirmDialog request={stopRequest} onClose={onCloseStop} />
      <div className={isReady ? 'contents' : 'hidden'}>
        <CastStrip cast={item.cast} />
        <MoreLikeThis
          item={item}
          allItems={allItems}
          onOpenItem={onOpenItem}
          onWatchItem={onWatchItem}
          onDownload={onDownload}
          onToggleInCatalog={onToggleInCatalog}
        />
      </div>
    </>
  );
}
