import type { DesktopUpdate } from '../../hooks/useDesktopUpdate';
import { usePresence } from '../../hooks/usePresence';
import { Z_CLASS } from '../ui/overlayClasses';
import { ModalShell } from './ModalShell';

const RELEASES_URL = 'https://github.com/nell-otsuka/Yotsuba-Clover/releases/tag/v';

interface UpdateDialogProps {
  update: DesktopUpdate;
  /** Waits until the video is closed. */
  watching: boolean;
}

export function UpdateDialog({ update, watching }: UpdateDialogProps) {
  const { version, asking, progress, later, install } = update;
  const installing = progress !== null;
  const { mounted, closing } = usePresence(asking && !watching, 140);

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={() => {
        if (!installing) later();
      }}
      variant="center"
      ariaIds={{ labelledBy: 'update-title' }}
      zIndexClass={Z_CLASS.dialog}
      panelClassName="w-full max-w-sm rounded-2xl border border-white/15 bg-surface-elevated p-5 shadow-2xl"
    >
      <h2 id="update-title" className="font-display text-base font-bold text-white">
        Update Available
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-zinc-300">
        Version {version} is ready. The app restarts.{' '}
        <a
          href={`${RELEASES_URL}${version}`}
          target="_blank"
          rel="noreferrer"
          className="whitespace-nowrap text-zinc-100 underline underline-offset-4 transition-colors hover:text-white"
        >
          What's New
        </a>
      </p>
      {/* Same height in both states, so the dialog does not move */}
      <div className="mt-5 flex h-10 items-center">
        {installing ? (
          <div className="flex w-full flex-col gap-2">
            <div className="flex justify-between text-xs tabular-nums text-zinc-400">
              <span>{progress < 100 ? 'Downloading' : 'Installing'}</span>
              <span>{progress}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Update"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="bg-accent h-full rounded-full transition-[width] duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button
              type="button"
              onClick={later}
              className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
            >
              Later
            </button>
            <button
              type="button"
              onClick={() => void install()}
              className="bg-accent text-accent-fg h-10 rounded-xl px-4 text-xs font-semibold transition-opacity hover:opacity-90"
            >
              Update
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
