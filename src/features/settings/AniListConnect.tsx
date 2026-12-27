import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import type { AniListConfigResponse } from '../../api/anilistApi';
import {
  connectAniList,
  getAniListConfig,
  startAniListSignIn,
} from '../../hooks/useAniListAccount';
import type { NotifyFn } from '../../hooks/useToasts';
import type { UserAccount } from '../../types';
import { isTauriRuntime } from '../../utils/tauriDesktop';

interface AniListConnectProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

const CHECK_MS = 3000;
const PRIMARY =
  'bg-accent text-accent-fg inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-50';

/** Connects an AniList account, the way the host chose. */
export function AniListConnect({ currentUser, onUpdateUser, onNotify }: AniListConnectProps) {
  const [config, setConfig] = useState<AniListConfigResponse | null>(null);
  const [isAway, setIsAway] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [busy, setBusy] = useState(false);
  /** AniList is open, maybe in another browser, and this page looks for the answer. */
  const [isWaiting, setIsWaiting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const loaded = await getAniListConfig();
        if (active) setConfig(loaded);
      } catch {
        if (!active) return;
        setIsAway(true);
        retry = setTimeout(() => void load(), CHECK_MS);
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(retry);
    };
  }, []);

  const showConnected = (username: string) => {
    onUpdateUser(currentUser.id, { anilistConnected: true, anilistUsername: username });
    onNotify('AniList Connected', `@${username}`, 'success');
  };
  const showConnectedRef = useRef(showConnected);
  showConnectedRef.current = showConnected;

  useEffect(() => {
    if (!isWaiting) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      const found = await getAniListConfig().catch(() => null);
      if (active && found?.username) {
        active = false;
        setIsWaiting(false);
        showConnectedRef.current(found.username);
      }
    };
    const timer = setInterval(() => void check(), CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [isWaiting]);

  const connect = async (run: () => Promise<void>) => {
    setBusy(true);
    try {
      await run();
    } catch (err) {
      onNotify(
        'Could Not Connect AniList',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    connect(async () => {
      const { url, appAddress } = await startAniListSignIn();
      setIsWaiting(true);
      // The desktop app opens AniList in the browser. At another address of the same server, this
      // page has to stay open too, because AniList comes back to the main address.
      const staysOpen = isTauriRuntime() || window.location.origin !== appAddress;
      const opened = staysOpen && window.open(url, '_blank');
      if (opened) opened.opener = null;
      else if (!isTauriRuntime()) window.location.assign(url);
    });

  const pasteToken = (e: React.FormEvent) => {
    e.preventDefault();
    const token = tokenInput.trim();
    if (!token) return;
    void connect(async () => {
      const { username } = await connectAniList(token);
      showConnected(username);
    });
  };

  const openTokenPage = () => {
    window.open(config?.authorizeUrl || 'https://anilist.co/settings/developer', '_blank');
    window.addEventListener('focus', () => inputRef.current?.focus(), { once: true });
  };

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
