import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { anilistApi } from '../../api/anilistApi';
import { ApiError } from '../../api/client';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { NotifyFn } from '../../hooks/useToasts';
import { UserAccount } from '../../types';
import { AniListHistoryRow } from './AniListHistoryRow';

interface AniListSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

export function AniListSection({
  currentUser,
  onUpdateUser,
  onLibraryChanged,
  onNotify,
}: AniListSectionProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusListenerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (focusListenerRef.current) {
        window.removeEventListener('focus', focusListenerRef.current);
        focusListenerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (currentUser.anilistConnected) return;
    let active = true;
    anilistApi
      .getConfig()
      .then((cfg) => {
        if (active) setAuthorizeUrl(cfg.authorizeUrl);
      })
      .catch(() => {
        // Fallback to AniList developer settings link
      });
    return () => {
      active = false;
    };
  }, [currentUser.anilistConnected]);

  const openAniListPopup = () => {
    const targetUrl = authorizeUrl || 'https://anilist.co/settings/developer';
    const w = 540;
    const h = 720;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
    const popup = window.open(
      targetUrl,
      'yotsuba-anilist-oauth',
      `popup=yes,width=${w},height=${h},left=${left},top=${top},noopener=no`
    );
    if (!popup) {
      window.open(targetUrl, '_blank', 'noreferrer');
    }
    if (focusListenerRef.current) {
      window.removeEventListener('focus', focusListenerRef.current);
    }
    const onFocusBack = () => {
      inputRef.current?.focus();
      window.removeEventListener('focus', onFocusBack);
      if (focusListenerRef.current === onFocusBack) focusListenerRef.current = null;
    };
    focusListenerRef.current = onFocusBack;
    window.addEventListener('focus', onFocusBack);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setBusy(true);
    try {
      const res = await anilistApi.connect(tokenInput.trim());
      onUpdateUser(currentUser.id, {
        anilistConnected: true,
        anilistUsername: res.username,
      });
      setTokenInput('');
      onNotify('AniList Connected', `Connected as @${res.username}`, 'success');
    } catch (err) {
      onNotify(
        'Could Not Connect AniList',
        err instanceof Error ? err.message : 'Check your access token',
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await anilistApi.disconnect();
      onUpdateUser(currentUser.id, {
        anilistConnected: false,
        anilistUsername: undefined,
        anilistHistory: false,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onUpdateUser(currentUser.id, {
          anilistConnected: false,
          anilistUsername: undefined,
        });
        return;
      }
      onNotify(
        'Could Not Disconnect AniList',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <p className="text-xs text-zinc-400">
        Keeps your anime list on AniList up to date with what you watch here.
      </p>

      {!currentUser.anilistConnected ? (
        <form
          onSubmit={(e) => void handleConnect(e)}
          autoComplete="off"
          className="flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-zinc-400">Access Token</span>
            <button
              type="button"
              onClick={openAniListPopup}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
            >
              {authorizeUrl ? 'Authorize on AniList' : 'Get token on AniList'}
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              ref={inputRef}
              type="password"
              name="anilist-oauth-token"
              autoComplete="new-password"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste your AniList access token..."
              className="h-10 flex-1 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
            <button
              type="submit"
              disabled={busy || !tokenInput.trim()}
              className="bg-accent text-accent-fg inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Connect AniList
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">Saved on your server.</p>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="font-semibold text-white">@{currentUser.anilistUsername}</span>
              <span className="text-[11px] text-zinc-500">Connected</span>
            </div>
            <button
              disabled={busy}
              onClick={() => void handleDisconnect()}
              className="h-8 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
            >
              Disconnect
            </button>
          </div>

          <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <SettingRow
              title="Update Progress Automatically"
              help="When you finish an episode or movie"
            >
              <ToggleSwitch
                checked={currentUser.anilistAutoSync}
                onChange={(next) => onUpdateUser(currentUser.id, { anilistAutoSync: next })}
                ariaLabel="Update Progress Automatically"
              />
            </SettingRow>
            <AniListHistoryRow
              currentUser={currentUser}
              onUpdateUser={onUpdateUser}
              onLibraryChanged={onLibraryChanged}
              onNotify={onNotify}
            />
          </div>
        </>
      )}
    </section>
  );
}
