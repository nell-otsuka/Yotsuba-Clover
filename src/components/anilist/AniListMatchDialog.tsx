import { useState } from 'react';
import { X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../ui/overlayClasses';
import type { AniListMatchQuery } from '../../api/anilistApi';
import { useAniListEntry } from '../../hooks/useAniListEntry';
import type { EntryEditing } from '../../hooks/useAniListEntry';
import { useAniListSync } from '../../hooks/useAniListSync';
import { useLatchedPresence } from '../../hooks/usePresence';
import type { NotifyFn } from '../../hooks/useToasts';
import { formatSeason } from '../../utils/format';
import { ConfirmDialog } from '../modals/ConfirmDialog';
import { ModalShell } from '../modals/ModalShell';
import { AniListEntryEditor } from './AniListEntryEditor';
import { AniListMatch } from './AniListMatch';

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
  const { shown, mounted, closing } = useLatchedPresence(query, 180);
  const queryKey = query?.key ?? null;
  const [opened, setOpened] = useState({ key: queryKey, count: 0 });
  if (queryKey !== opened.key) {
    setOpened({ key: queryKey, count: opened.count + (queryKey !== null ? 1 : 0) });
  }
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
      <DialogBody key={`${opened.count}:${shown.key}`} query={shown} {...props} />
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
  const { change, remove, request, closeRequest } = useAniListEntry(sync, query, editing, onNotify);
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
