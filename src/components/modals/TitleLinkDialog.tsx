import { X } from 'lucide-react';
import { describeLinkProblem, searchLinkTitles, useAnimeLink } from '../../hooks/useAnimeLink';
import { useLatchedPresence } from '../../hooks/usePresence';
import type { MediaItem } from '../../types';
import { CLOSE_BUTTON_CLASS, SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../ui/overlayClasses';
import { TitleSearch } from '../ui/TitleSearch';
import { ModalShell } from './ModalShell';

interface TitleLinkDialogProps {
  /** The card of an AniList entry. Null while it is closed. */
  item: MediaItem | null;
  onClose: () => void;
  onChanged: (item: MediaItem) => void;
}

async function searchTitles(query: string) {
  const titles = await searchLinkTitles(query);
  return titles.map(({ key, title, year, poster, isMovie }) => ({
    id: key,
    title,
    details: [isMovie ? 'Movie' : 'Series', year].filter(Boolean).map((part) => <span key={part}>{part}</span>),
    cover: poster,
  }));
}

/** Which title on TMDB an AniList entry is, which also says whether it is a movie or a series. */
export function TitleLinkDialog({ item, onClose, onChanged }: TitleLinkDialogProps) {
  const { shown, mounted, closing } = useLatchedPresence(item, 180);
  if (!shown?.entryId || !mounted) return null;
  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="sheet"
      ariaLabel="Change Link"
      panelClassName="flex max-h-[85dvh] w-full flex-col sm:max-w-sm"
    >
      <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5`}>
        <div className="min-w-0 flex-1">
          <h2 className={OVERLAY_TITLE_CLASS}>Change Link</h2>
          <p className="truncate text-xs text-zinc-400">{shown.title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <LinkPicker
        key={shown.id}
        entryId={shown.entryId}
        title={shown.title}
        onPicked={() => {
          onClose();
          onChanged(shown);
        }}
      />
    </ModalShell>
  );
}

function LinkPicker({
  entryId,
  title,
  onPicked,
}: {
  entryId: number;
  title: string;
  onPicked: () => void;
}) {
  const { isByHand, problem, save } = useAnimeLink(entryId, onPicked);

  return (
    <div className="roomy flex flex-col gap-4 overflow-y-auto p-4 text-sm sm:p-5">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p role={problem ? 'alert' : undefined} className="text-xs text-zinc-400">
          {problem || 'Pick the title on TMDB that has its episodes.'}
        </p>
        {isByHand && (
          <button type="button" onClick={() => void save(null)} className={SMALL_BUTTON_CLASS}>
            Use Automatic
          </button>
        )}
      </div>
      <TitleSearch
        label="Search TMDB"
        initialQuery={title}
        onSearch={searchTitles}
        describeProblem={describeLinkProblem}
        onPick={(key) => void save(key)}
      />
    </div>
  );
}
