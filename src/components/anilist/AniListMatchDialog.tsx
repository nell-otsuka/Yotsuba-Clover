import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../ui/overlayClasses';
import type { AniListEntry, AniListMatchQuery, AniListMedia } from '../../api/anilistApi';
import { saveAniListEntry } from '../../hooks/useAniListAccount';
import { useAniListSync } from '../../hooks/useAniListSync';
import { usePresence } from '../../hooks/usePresence';
import type { NotifyFn } from '../../hooks/useToasts';
import { formatSeason } from '../../utils/format';
import { createEntrySaver } from '../../utils/entrySaver';
import { ConfirmDialog, ConfirmRequest } from '../modals/ConfirmDialog';
import { ModalShell } from '../modals/ModalShell';
import { AniListEntryEditor } from './AniListEntryEditor';
import { AniListMatch } from './AniListMatch';

/** For a page about the title, where the entry can be changed too. */
interface EntryEditing {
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

interface AniListMatchDialogProps {
  /** Null while it is closed. */
  query: AniListMatchQuery | null;
  editing?: EntryEditing;
  onClose: () => void;
  /** After another entry was chosen. */
  onMatched: () => void;
  onNotify: NotifyFn;
}

/** The user's AniList entry of a season, and which one it is, outside of the player. */
export function AniListMatchDialog({ query, ...props }: AniListMatchDialogProps) {
  const lastQueryRef = useRef(query);
  if (query) lastQueryRef.current = query;
  const shown = query ?? lastQueryRef.current;
  const { mounted, closing } = usePresence(Boolean(query), 180);
  if (!shown || !mounted) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={props.onClose}
      variant="sheet"
      ariaLabel="AniList"
      panelClassName="flex max-h-[85dvh] w-full flex-col sm:max-w-sm"
    >
      <DialogBody query={shown} {...props} />
    </ModalShell>
  );
}

function DialogBody({
  query,
  editing,
  onClose,
  onMatched,
  onNotify,
}: AniListMatchDialogProps & { query: AniListMatchQuery }) {
  const [searching, setSearching] = useState(false);
  const sync = useAniListSync({
    enabled: true,
    query,
    autoSync: false,
    watchedPct: 0,
    onNotify,
    onChanged: onMatched,
  });
  const { match } = sync;
  const season = query.isMovie || editing?.isWhole ? undefined : formatSeason(query.season);
  const { change, remove, request, closeRequest } = useEntry(sync, query, editing, onNotify);
  const canEdit = editing && sync.canSync && match?.media && match.scoreFormat;

  return (
    <>
      <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5`}>
        <div className="min-w-0 flex-1">
          <h2 className={OVERLAY_TITLE_CLASS}>
            {editing ? 'AniList' : query.title}
          </h2>
          {!editing && season && <p className="text-xs text-zinc-400">{season}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="roomy min-h-24 flex-1 overflow-y-auto p-4 text-sm sm:p-5">
        <AniListMatch
          sync={sync}
          title={query.title}
          isMovie={query.isMovie}
          season={editing && season}
          searching={searching}
          onSearching={setSearching}
          editor={
            canEdit && (
              <AniListEntryEditor
                key={match.media!.id}
                media={match.media!}
                entry={match.entry ?? null}
                scoreFormat={match.scoreFormat!}
                isMovie={query.isMovie}
                onChange={change}
              />
            )
          }
          editorRows={editing && !editing.isUnsure ? (query.isMovie ? 3 : 4) : 0}
          onRemove={canEdit && match.entry ? remove : undefined}
        />
      </div>
      <ConfirmDialog request={request} onClose={closeRequest} />
    </>
  );
}

/** Changes the entry that is shown. What is still to be saved goes on after closing. */
function useEntry(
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
      save: (next) => saveAniListEntry(query, mediaId, next, editing.itemId),
      onShown: (next) => {
        showEntry(media, next);
        latestRef.current.editing?.onEntryShown(media, next);
      },
      onFailed: (err) => {
        latestRef.current.onNotify(
          'Could Not Update AniList',
          err instanceof Error ? err.message : 'AniList does not answer',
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
