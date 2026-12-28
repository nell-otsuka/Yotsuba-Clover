import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AniListConfigResponse } from '../api/anilistApi';
import {
  connectAniList,
  getAniListConfig,
  startAniListSignIn,
} from './useAniListAccount';
import type { NotifyFn } from './useToasts';
import type { UserAccount } from '../types';
import { isTauriRuntime } from '../utils/tauriDesktop';

const CHECK_MS = 3000;

interface UseAniListConnectStateArgs {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

function useAniListInitialConfig() {
  const [config, setConfig] = useState<AniListConfigResponse | null>(null);
  const [isAway, setIsAway] = useState(false);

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

  return { config, isAway };
}

function useAniListWaitPolling(isWaiting: boolean, onFound: (username: string) => void) {
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  useEffect(() => {
    if (!isWaiting) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      const found = await getAniListConfig().catch(() => null);
      if (active && found?.username) {
        active = false;
        onFoundRef.current(found.username);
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
}

export function useAniListConnectState({
  currentUser,
  onUpdateUser,
  onNotify,
}: UseAniListConnectStateArgs) {
  const { config, isAway } = useAniListInitialConfig();
  const [tokenInput, setTokenInput] = useState('');
  const [busy, setBusy] = useState(false);
  /** AniList is open, maybe in another browser, and this page looks for the answer. */
  const [isWaiting, setIsWaiting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const showConnected = (username: string) => {
    onUpdateUser(currentUser.id, { anilistConnected: true, anilistUsername: username });
    onNotify('AniList Connected', `@${username}`, 'success');
  };

  useAniListWaitPolling(isWaiting, (username) => {
    setIsWaiting(false);
    showConnected(username);
  });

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

  const pasteToken = (e: FormEvent) => {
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

  return {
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
  };
}
