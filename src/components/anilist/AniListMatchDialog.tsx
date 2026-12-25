import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AniListMatchQuery } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import { usePresence } from '../../hooks/usePresence';
import { NotifyFn } from '../../hooks/useToasts';
import { ModalShell } from '../modals/ModalShell';
import { AniListMatch } from './AniListMatch';

interface AniListMatchDialogProps {
  /** Null while it is closed. */
  query: AniListMatchQuery | null;
  onClose: () => void;
  /** After another entry was chosen. */
  onChanged: () => void;
  onNotify: NotifyFn;
}

/** Shows which AniList entry belongs to a season, outside of the player. */
export function AniListMatchDialog({
  query,
  onClose,
  onChanged,
  onNotify,
}: AniListMatchDialogProps) {
  const lastQueryRef = useRef(query);
  if (query) lastQueryRef.current = query;
  const shown = query ?? lastQueryRef.current;
  const { mounted, closing } = usePresence(Boolean(query), 140);
  if (!shown || !mounted) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabel="AniList"
      backdropClassName="items-center justify-center p-4"
      panelClassName="flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border border-white/15 bg-[#111117] p-5 shadow-2xl"
    >
      <DialogBody query={shown} onClose={onClose} onChanged={onChanged} onNotify={onNotify} />
    </ModalShell>
  );
}

function DialogBody({
  query,
  onClose,
  onChanged,
  onNotify,
}: AniListMatchDialogProps & { query: AniListMatchQuery }) {
  const [searching, setSearching] = useState(false);
  const sync = useAniListSync({
    enabled: true,
    query,
    autoSync: false,
    watchedPct: 0,
    onNotify,
    onChanged,
  });

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate font-display text-base font-bold text-white">
          {query.title}
          {!query.isMovie && query.season > 1 && ` · Season ${query.season}`}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white pointer-coarse:h-10 pointer-coarse:w-10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="roomy min-h-24 overflow-y-auto text-sm">
        <AniListMatch
          sync={sync}
          title={query.title}
          isMovie={query.isMovie}
          searching={searching}
          onSearching={setSearching}
        />
      </div>
    </>
  );
}
