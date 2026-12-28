import { useEffect, useRef, useState } from 'react';
import { anilistApi } from '../api/anilistApi';
import type { AniListEntry, AniListMatchQuery, AniListMedia } from '../api/anilistApi';
import type { ConfirmRequest } from '../components/modals/ConfirmDialog';
import { errorText } from '../utils/apiError';
import { createEntrySaver } from '../utils/entrySaver';
import type { useAniListSync } from './useAniListSync';
import type { NotifyFn } from './useToasts';

/** For a page about the title, where the entry can be changed too. */
export interface EntryEditing {
  /** The page knows already that nothing can be changed before the user picks an entry. */
  isUnsure: boolean;
  /** The title this entry belongs to. */
  itemId: string;
  /** It is the entry of the whole title, so no season is named. */
  isWhole: boolean;
  /** Right after an entry was changed, and again when AniList did not take it. */
  onEntryShown: (media: AniListMedia, entry: AniListEntry | null) => void;
  /** When a changed entry is saved and the dialog is done with it. */
  onEntrySaved: () => void;
}

/** Changes the entry that is shown. What is still to be saved goes on after closing. */
export function useAniListEntry(
  { match, showEntry, reload }: ReturnType<typeof useAniListSync>,
  query: AniListMatchQuery,
  editing: EntryEditing | undefined,
  onNotify: NotifyFn
) {
  const latestRef = useRef({ editing, onNotify });
  latestRef.current = { editing, onNotify };
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const saverRef = useRef<ReturnType<typeof createEntrySaver> | null>(null);
  const media = match?.media;
  const mediaId = media?.id;

  useEffect(
    () => () => {
      saverRef.current?.close();
      saverRef.current = null;
    },
    [mediaId]
  );

  const change = (entry: AniListEntry | null) => {
    if (!media || !mediaId || !editing) return;
    saverRef.current ??= createEntrySaver({
      saved: match.entry ?? null,
      save: (next) =>
        anilistApi.saveEntry(query, mediaId, next, editing.itemId).then((res) => res.entry),
      onShown: (next) => {
        showEntry(media, next);
        latestRef.current.editing?.onEntryShown(media, next);
      },
      onFailed: (err) => {
        latestRef.current.onNotify(
          'Could Not Update AniList',
          errorText(err, 'AniList does not answer'),
          'warning'
        );
        // Some of it may have been saved
        reload();
      },
      onDone: () => latestRef.current.editing?.onEntrySaved(),
    });
    saverRef.current.change(entry);
  };

  return {
    change,
    remove: () =>
      setRequest({
        title: 'Remove From Your List?',
        message: 'Its status, progress, rewatches and score are deleted on AniList.',
        confirmLabel: 'Remove',
        onConfirm: () => change(null),
      }),
    request,
    closeRequest: () => setRequest(null),
  };
}
