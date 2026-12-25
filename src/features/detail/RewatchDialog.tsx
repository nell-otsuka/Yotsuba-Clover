import { useRef, useState } from 'react';
import { ModalShell } from '../../components/modals/ModalShell';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { usePresence } from '../../hooks/usePresence';

interface RewatchDialogProps {
  open: boolean;
  /** Seasons with something that was seen. */
  seasons: number[];
  /** Whether AniList is told about it. */
  isSynced: boolean;
  /** Plays without starting a rewatch. Missing when that is not what was asked for. */
  onJustPlay?: () => void;
  onStart: (seasons: number[]) => void;
  onClose: () => void;
}

const ALL = 'all';

export function RewatchDialog({
  open,
  seasons,
  isSynced,
  onJustPlay,
  onStart,
  onClose,
}: RewatchDialogProps) {
  const { mounted, closing } = usePresence(open, 140);
  const [choice, setChoice] = useState(ALL);
  const startRef = useRef<HTMLButtonElement>(null);
  const isKnown = choice !== ALL && seasons.includes(Number(choice));
  const chosen = isKnown ? [Number(choice)] : seasons;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabelledBy="rewatch-title"
      ariaDescribedBy="rewatch-message"
      zIndexClass="z-[70]"
      backdropClassName="items-center justify-center p-4"
      panelClassName="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111117] p-5 shadow-2xl"
      initialFocusRef={startRef}
    >
      <h2 id="rewatch-title" className="font-display text-base font-bold text-white">
        Start Rewatch?
      </h2>
      <p id="rewatch-message" className="mt-2 text-sm leading-relaxed text-zinc-300">
        A rewatch starts from the beginning. What you have seen is not lost.
        {isSynced && ' AniList is set to Rewatching.'}
      </p>
      {seasons.length > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-sm text-zinc-300">Seasons</span>
          <SelectMenu
            ariaLabel="Seasons to Rewatch"
            value={isKnown ? choice : ALL}
            options={[
              { value: ALL, label: 'All Seasons' },
              ...seasons.map((season) => ({ value: String(season), label: `Season ${season}` })),
            ]}
            onChange={setChoice}
          />
        </div>
      )}
      <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <button
          type="button"
          onClick={() => {
            onClose();
            onJustPlay?.();
          }}
          className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
        >
          {onJustPlay ? 'Just Play' : 'Cancel'}
        </button>
        <button
          ref={startRef}
          type="button"
          disabled={closing}
          onClick={() => {
            onClose();
            onStart(chosen);
          }}
          className="bg-accent text-accent-fg h-10 rounded-xl px-4 text-xs font-semibold transition-colors"
        >
          Start Rewatch
        </button>
      </div>
    </ModalShell>
  );
}
