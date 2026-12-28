import { ExternalLink, Loader2 } from 'lucide-react';
import { useAniListConnectState } from '../../hooks/useAniListConnectState';
import type { NotifyFn } from '../../hooks/useToasts';
import type { UserAccount } from '../../types';

interface AniListConnectProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

const PRIMARY =
  'bg-accent text-accent-fg inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-50';

/** Connects an AniList account, the way the host chose. */
export function AniListConnect({ currentUser, onUpdateUser, onNotify }: AniListConnectProps) {
  const {
    config,
    isAway,
    tokenInput,
    setTokenInput,
    busy,
    isWaiting,
    inputRef,
    signIn,
    pasteToken,
    openTokenPage,
  } = useAniListConnectState({ currentUser, onUpdateUser, onNotify });

  if (!config) {
    return (
      <div className="flex h-10 items-center justify-center">
        {isAway ? (
          <p className="text-xs text-amber-300" role="status">
            Yotsuba does not answer
          </p>
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
        )}
      </div>
    );
  }

  if (config.signsIn) {
    return (
      <div className="flex flex-col gap-2.5">
        <button type="button" disabled={busy} onClick={() => void signIn()} className={PRIMARY}>
          {isWaiting ? 'Open AniList Again' : 'Connect AniList'}
        </button>
        {isWaiting && (
          <p className="text-center text-xs text-zinc-400" role="status">
            Approve Yotsuba on AniList, then come back here.
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={pasteToken} autoComplete="off" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-400">Access Token</span>
        <button
          type="button"
          onClick={openTokenPage}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
        >
          Get Token on AniList
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input
          ref={inputRef}
          type="password"
          name="anilist-oauth-token"
          aria-label="Access Token"
          autoComplete="new-password"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore="true"
          data-bwignore="true"
          data-form-type="other"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="Paste it here"
          className="h-10 rounded-xl sm:flex-1 border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
        <button type="submit" disabled={busy || !tokenInput.trim()} className={PRIMARY}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Connect AniList
        </button>
      </div>
      {!config.authorizeUrl && (
        <p className="text-[11px] text-zinc-500">
          {currentUser.role === 'admin'
            ? 'To get a token, first add AniList under Settings, Services.'
            : 'Ask your admin to add AniList under Settings, Services.'}
        </p>
      )}
    </form>
  );
}
