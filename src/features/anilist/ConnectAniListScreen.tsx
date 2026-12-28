import { Loader2 } from 'lucide-react';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { useWaitingAniList } from '../../hooks/useWaitingAniList';

/** Ends a sign-in on AniList in a browser that is not signed in to Yotsuba, like from the desktop app. */
export function ConnectAniListScreen() {
  const { step, busy, confirm } = useWaitingAniList();

  const title = {
    loading: 'Connect AniList',
    ask: 'Connect AniList',
    done: 'AniList Connected',
    problem: 'Could Not Connect AniList',
  }[step.kind];

  return (
    <div className="flex min-h-dvh items-center justify-center bg-obsidian px-4 text-zinc-100">
      <main className="glass-panel flex w-full max-w-md flex-col items-center gap-6 rounded-3xl p-7 text-center shadow-2xl">
        <div className="flex flex-col items-center">
          <BrandIcon className="h-10 w-10 text-brand" />
          <h1 className="mt-3 font-display text-xl font-bold text-white">{title}</h1>
          {step.kind === 'done' && (
            <p className="mt-1 text-sm text-zinc-400">You can close this page and go back.</p>
          )}
          {step.kind === 'problem' && <p className="mt-1 text-sm text-zinc-400">{step.text}</p>}
        </div>

        {step.kind === 'loading' && (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
        )}

        {step.kind === 'ask' && (
          <>
            <dl className="grid w-full grid-cols-2 divide-x divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02] py-3">
              <div className="flex min-w-0 flex-col gap-0.5 px-3">
                <dt className="text-xs text-zinc-500">AniList</dt>
                <dd className="truncate text-sm font-semibold text-white">
                  @{step.account.anilistName}
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 px-3">
                <dt className="text-xs text-zinc-500">Yotsuba</dt>
                <dd className="truncate text-sm font-semibold text-white">
                  {step.account.username}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-zinc-400">
              {step.account.username} will be able to change this list.
              <br />
              Not you? Close this page.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-black transition-colors hover:bg-zinc-200 disabled:opacity-50"
            >
              Connect
            </button>
          </>
        )}

        {step.kind === 'problem' && (
          <a
            href="/settings/anilist"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-black transition-colors hover:bg-zinc-200"
          >
            Open Yotsuba
          </a>
        )}
      </main>
    </div>
  );
}
