import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { AniListEntry, AniListMatchQuery, anilistApi } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import { usePresence } from '../../hooks/usePresence';
import { NotifyFn } from '../../hooks/useToasts';
import { createEntrySaver } from '../../utils/entrySaver';
import { ConfirmDialog, ConfirmRequest } from '../modals/ConfirmDialog';
import { ModalShell } from '../modals/ModalShell';
import { SelectMenu } from '../ui/SelectMenu';
import { AniListEntryEditor } from './AniListEntryEditor';
import { AniListMatch } from './AniListMatch';

/** For a page about the title, where the entry can be changed too. */
interface EntryEditing {
  /** The title these seasons belong to. */
  itemId: string;
  /** Every season with an entry of its own. */
  seasons: number[];
  onSeason: (season: number) => void;
  /** Shows the entry of another part of the season, by its first episode. */
  onEpisode: (episode: number) => void;
  /** Right after an entry was changed, and again when AniList did not take it. */
  onEntryShown: (mediaId: number, entry: AniListEntry | null) => void;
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
  const { mounted, closing } = usePresence(Boolean(query), 140);
  if (!shown || !mounted) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={props.onClose}
      ariaLabel="AniList"
      backdropClassName="items-center justify-center p-4"
      panelClassName="flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border border-white/15 bg-[#111117] p-5 shadow-2xl"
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
  const { change, remove, request, closeRequest } = useEntry(sync, editing, onNotify);
  const canEdit = editing && sync.canSync && match?.media && match.scoreFormat;

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-bold text-white">
          {editing ? 'AniList' : query.title}
        </h2>
        {editing && editing.seasons.length > 1 && !searching && (
          <SelectMenu
            ariaLabel="Season"
            value={String(query.season)}
            options={editing.seasons.map((n) => ({ value: String(n), label: `Season ${n}` }))}
            onChange={(value) => editing.onSeason(Number(value))}
          />
        )}
        {!editing && !query.isMovie && (
          <span className="shrink-0 text-xs font-medium text-zinc-400">Season {query.season}</span>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="roomy min-h-24 overflow-y-auto text-sm">
        {editing && match?.parts && !searching && (
          // One season here can be several entries on AniList
          <div className="mb-4 grid grid-cols-2 gap-2">
            {match.parts.map((start, i) => {
              const isOpen =
                query.episode >= start &&
                !match.parts!.some((s) => s > start && query.episode >= s);
              return (
                <button
                  key={start}
                  type="button"
                  aria-pressed={isOpen || (i === 0 && query.episode < start)}
                  onClick={() => editing.onEpisode(start)}
                  className="h-9 rounded-xl border border-white/10 bg-white/[0.04] text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 aria-pressed:border-white/30 aria-pressed:bg-white/15 aria-pressed:text-white pointer-coarse:h-10"
                >
                  From Episode {start}
                </button>
              );
            })}
          </div>
        )}
        <AniListMatch
          sync={sync}
          title={query.title}
          isMovie={query.isMovie}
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
          onRemove={canEdit && match.entry ? remove : undefined}
        />
      </div>
      <ConfirmDialog request={request} onClose={closeRequest} />
    </>
  );
}

/** Changes the entry that is shown. What is still to be saved goes on after closing. */
function useEntry(
  { match, showEntry }: ReturnType<typeof useAniListSync>,
  editing: EntryEditing | undefined,
  onNotify: NotifyFn
) {
  const latestRef = useRef({ editing, onNotify });
  latestRef.current = { editing, onNotify };
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const saverRef = useRef<ReturnType<typeof createEntrySaver> | null>(null);
  const mediaId = match?.media?.id;

  useEffect(
    () => () => {
      saverRef.current?.close();
      saverRef.current = null;
    },
    [mediaId]
  );

  const change = (entry: AniListEntry | null) => {
    if (!mediaId || !editing) return;
    saverRef.current ??= createEntrySaver({
      saved: match.entry ?? null,
      save: (next) => anilistApi.saveEntry(mediaId, next, editing.itemId).then((res) => res.entry),
      onShown: (next) => {
        showEntry(mediaId, next);
        latestRef.current.editing?.onEntryShown(mediaId, next);
      },
      onFailed: (err) =>
        latestRef.current.onNotify(
          'Could Not Update AniList',
          err instanceof Error ? err.message : 'AniList is unavailable',
          'warning'
        ),
      onDone: () => latestRef.current.editing?.onEntrySaved(),
    });
    saverRef.current.change(entry);
  };

  return {
    change,
    remove: () =>
      setRequest({
        title: 'Remove From Your List?',
        message: 'Its status, progress and score are deleted on AniList.',
        confirmLabel: 'Remove',
        onConfirm: () => change(null),
      }),
    request,
    closeRequest: () => setRequest(null),
  };
}
