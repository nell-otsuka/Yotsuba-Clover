import { RefreshCw } from 'lucide-react';
import type { DesktopUpdate } from '../../hooks/useDesktopUpdate';

export function DesktopAppSection({ update }: { update: DesktopUpdate }) {
  const { app, checking, check } = update;
  if (!app) return null;

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Updates</h2>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs text-zinc-200">Version</div>
          <div className="truncate text-[11px] text-zinc-500">{app.version}</div>
        </div>
        {app.canUpdate && (
          <button
            type="button"
            onClick={() => void check()}
            disabled={checking}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-400 ${checking ? 'animate-spin' : ''}`} />
            Check for Updates
          </button>
        )}
      </div>
    </section>
  );
}
