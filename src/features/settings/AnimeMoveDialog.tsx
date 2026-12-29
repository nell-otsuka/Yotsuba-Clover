import { Loader2 } from 'lucide-react';
import { ModalShell } from '../../components/modals/ModalShell';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { useAnimeReport } from '../../hooks/useAnimeReport';
import { useLatchedPresence } from '../../hooks/usePresence';
import { type MoveSummary, summarizeMove } from './animeMove';
import type { AnimeSetting } from './AnimeSettings';

interface AnimeMoveDialogProps {
  /** Which setting changes to AniList. Null while it is closed. */
  setting: AnimeSetting | null;
  saving: boolean;
  onClose: () => void;
  onConfirm: (setting: AnimeSetting) => void;
}

/** What will change in the library, before it does. */
export function AnimeMoveDialog({ setting, saving, onClose, onConfirm }: AnimeMoveDialogProps) {
  const { shown, mounted, closing } = useLatchedPresence(setting, 140);
  const { report, problem } = useAnimeReport(setting !== null);

  if (!shown || !mounted) return null;
  const summary = report && summarizeMove(report, shown);

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={saving ? () => {} : onClose}
      variant="center"
      ariaLabel="Use AniList"
      panelClassName="flex max-h-[85dvh] w-full max-w-md flex-col rounded-2xl border border-white/15 bg-surface-elevated p-5 shadow-2xl"
    >
      <h2 className="font-display text-base font-bold text-white">
        {shown === 'animeSeries' ? 'Use AniList for Anime Series?' : 'Use AniList for Anime Movies?'}
      </h2>
      {/* Always the same height, whatever is found */}
      <div className="mt-3 h-56 shrink overflow-y-auto text-sm text-zinc-300 [scrollbar-gutter:stable]">
        {problem && <p role="alert">{problem}</p>}
        {!summary && !problem && (
          <div className="flex items-center gap-2 text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking the library
          </div>
        )}
        {summary && <Summary summary={summary} />}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-zinc-400">
        What is watched stays watched. Everything saved is copied first, and you can switch back.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <button type="button" onClick={onClose} disabled={saving} className={SECONDARY_BUTTON_CLASS}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onConfirm(shown)}
          disabled={!report || saving || closing}
          className={`${PRIMARY_BUTTON_CLASS} disabled:opacity-50`}
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" />}
          Use AniList
        </button>
      </div>
    </ModalShell>
  );
}

function Summary({ summary: { headline, problems } }: { summary: MoveSummary }) {
  return (
    <div className="flex flex-col gap-4">
      <p>{headline}</p>
      {problems.map(({ title, help, lines }) => (
        <div key={title}>
          <h3 className="text-xs font-semibold text-white">{title}</h3>
          <p className="mt-0.5 text-xs text-zinc-500">{help}</p>
          <ul className="mt-1.5 flex flex-col gap-1 text-xs text-zinc-300">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
