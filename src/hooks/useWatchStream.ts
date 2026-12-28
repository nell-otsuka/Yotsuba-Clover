import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackAudioTrack, PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import { pickPreferredAudioIndex, pickPreferredSubtitleIndex, playbackApi } from '../api/playbackApi';
import type { MediaItem, UserAccount } from '../types';
import { ApiError } from '../utils/apiError';
import {
  describeFailure,
  resolveRefreshedSubtitleIndex,
  shouldAcceptMediaEvent,
  versionedSubtitleTrack,
} from '../utils/playbackHelpers';
import { findSameTrack } from '../utils/trackChoice';
import { loadVideoQuality, resolveVideoQuality, saveVideoQuality } from '../utils/videoQuality';

/** What the viewer chose by hand. It also counts for the next episode. */
interface PickedTracks {
  subtitle?: PlaybackSubtitleTrack | 'off';
  audio?: PlaybackAudioTrack;
}

interface LoadedStream {
  id: string;
  info: PlaybackInfo;
  audioIdx: number | undefined;
  subIdx: number | null;
}

export interface UseWatchStreamOptions {
  item: MediaItem;
  currentUser: UserAccount;
  subtitleCodes: string[];
  playableJellyfinId: string | null;
  waitingForEpisodes: boolean;
  notInstalledTitle: string;
  subtitlesVersion: number;
  hasEpisodes: boolean;
  playingSeason: number;
  epNum: number;
  episodeDurationMin?: number;
  onStreamReset: (playableJellyfinId: string | null, itemChanged: boolean) => void;
}

/** A new video starts with the tracks picked before, or else the usual ones. */
function startWithTracks(
  id: string,
  info: PlaybackInfo,
  usualSubtitle: number | null,
  picked: PickedTracks,
  originalLanguage: string | undefined
): LoadedStream {
  const sameAudio = picked.audio && findSameTrack(info.audioTracks, picked.audio);
  const sameSub =
    picked.subtitle && picked.subtitle !== 'off' && findSameTrack(info.subtitleTracks, picked.subtitle);
  return {
    id,
    info,
    audioIdx: sameAudio?.index ?? pickPreferredAudioIndex(info.audioTracks, originalLanguage),
    subIdx: picked.subtitle === 'off' ? null : sameSub ? sameSub.index : usualSubtitle,
  };
}

/** The subtitles of the same video changed: what is on screen stays, also when its number moved. */
function keepTracks(prev: LoadedStream, info: PlaybackInfo, usualSubtitle: number | null): LoadedStream {
  const tracks = prev.info.subtitleTracks;
  const key = tracks.find((t) => t.index === prev.subIdx)?.trackKey;
  const hadVisible = tracks.some((t) => !t.hidden);
  return {
    ...prev,
    info,
    subIdx: resolveRefreshedSubtitleIndex(prev.subIdx, info.subtitleTracks, usualSubtitle, key, hadVisible),
  };
}

function useStreamLoader(options: UseWatchStreamOptions) {
  const { currentUser, playableJellyfinId, waitingForEpisodes, notInstalledTitle, subtitlesVersion } = options;
  const { preferredSubs } = currentUser;
  const [loaded, setLoaded] = useState<LoadedStream | null>(null);
  const [loadingStream, setLoadingStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [liveDurationSec, setLiveDurationSec] = useState<number | null>(null);
  const [bufferedPct, setBufferedPct] = useState(0);
  const pickedTracksRef = useRef<PickedTracks>({});
  const prevRef = useRef({ itemId: null as string | null, subtitlesVersion, retryNonce });
  const latestRef = useRef({ options, loadedId: null as string | null });
  latestRef.current = { options, loadedId: loaded?.id ?? null };

  useEffect(() => {
    const prev = prevRef.current;
    const isRefresh =
      Boolean(playableJellyfinId) &&
      prev.itemId === playableJellyfinId &&
      prev.retryNonce === retryNonce &&
      prev.subtitlesVersion !== subtitlesVersion &&
      latestRef.current.loadedId === playableJellyfinId;
    const itemChanged = prev.itemId !== playableJellyfinId;
    prevRef.current = { itemId: playableJellyfinId, subtitlesVersion, retryNonce };
    if (!isRefresh) {
      latestRef.current.options.onStreamReset(playableJellyfinId, itemChanged);
      setLiveDurationSec(null);
      setBufferedPct(0);
      setStreamError(null);
    }
    if (!playableJellyfinId) {
      setLoaded(null);
      setLoadingStream(waitingForEpisodes);
      if (!waitingForEpisodes) setStreamError(notInstalledTitle);
      return;
    }
    let cancelled = false;
    if (!isRefresh) setLoadingStream(true);
    playbackApi
      .getInfo(playableJellyfinId)
      .then((info) => {
        if (cancelled) return;
        const { item, subtitleCodes } = latestRef.current.options;
        const usualSubtitle = pickPreferredSubtitleIndex(info.subtitleTracks, preferredSubs, subtitleCodes);
        const originalLanguage = item.language || (item.category === 'anime' ? 'ja' : undefined);
        const started = startWithTracks(
          playableJellyfinId, info, usualSubtitle, pickedTracksRef.current, originalLanguage
        );
        setLoaded((current) => (isRefresh && current ? keepTracks(current, info, usualSubtitle) : started));
        setStreamError(null);
        if (info.durationSec > 0) setLiveDurationSec((sec) => (isRefresh && sec !== null ? sec : info.durationSec));
      })
      .catch((err: unknown) => {
        if (cancelled || isRefresh) return;
        setLoaded(null);
        setStreamError(describeFailure(err instanceof ApiError ? err.status : undefined));
      })
      .finally(() => { if (!cancelled && !isRefresh) setLoadingStream(false); });
    return () => { cancelled = true; };
  }, [playableJellyfinId, waitingForEpisodes, notInstalledTitle, preferredSubs, subtitlesVersion, retryNonce]);

  /** False for what the last video still says while the next one loads. */
  const acceptsEvent = useCallback((eventItemId?: string) => {
    const { options: { playableJellyfinId: wantedId }, loadedId } = latestRef.current;
    return shouldAcceptMediaEvent(wantedId, loadedId, eventItemId);
  }, []);
  const retryStream = useCallback(() => setRetryNonce((n) => n + 1), []);
  return {
    loaded, setLoaded, pickedTracksRef, loadingStream, streamError, liveDurationSec,
    setLiveDurationSec, bufferedPct, setBufferedPct, acceptsEvent, retryStream,
  };
}

function useTrackOptions(info: PlaybackInfo | null) {
  const subOptions = useMemo(() => {
    const visible = info?.subtitleTracks.filter((t) => !t.hidden) ?? [];
    return visible.length === 0
      ? []
      : [{ id: 'off', label: 'Off' }, ...visible.map((t) => ({ id: String(t.index), label: t.label }))];
  }, [info]);
  const audioOptions = useMemo(
    () => (info?.audioTracks ?? []).map((t) => ({ id: String(t.index), label: t.label })),
    [info]
  );
  return { subOptions, audioOptions };
}

function resolveStartSec(options: UseWatchStreamOptions, chosenInfo: PlaybackInfo | null, durationSec: number) {
  if (chosenInfo) return chosenInfo.resumeSec;
  const { item, hasEpisodes, epNum, playingSeason } = options;
  const matchesResume =
    !hasEpisodes || (epNum === item.resumeEpisode && (item.resumeSeason ?? 1) === playingSeason);
  const resumeSec = (item.resumeMinutes ?? 0) * 60;
  if (!resumeSec || !matchesResume) return 0;
  return Math.max(0, durationSec > 0 ? Math.min(durationSec - 30, resumeSec) : resumeSec);
}

export function useWatchStream(options: UseWatchStreamOptions) {
  const { subtitlesVersion, playableJellyfinId } = options;
  const { loaded, setLoaded, pickedTracksRef, liveDurationSec, ...loader } = useStreamLoader(options);
  const [chosenQuality, setChosenQuality] = useState(loadVideoQuality);
  const playbackInfo = loaded?.info ?? null;
  const selectedAudioIdx = loaded?.audioIdx;
  const selectedSubIdx = loaded?.subIdx ?? null;

  const selectedSubtitleObj = useMemo(() => {
    const track = playbackInfo?.subtitleTracks.find((t) => t.index === selectedSubIdx);
    return track ? versionedSubtitleTrack(track, subtitlesVersion) : null;
  }, [playbackInfo, selectedSubIdx, subtitlesVersion]);

  const selectSub = useCallback((id: string) => {
    const subIdx = id === 'off' ? null : Number(id);
    setLoaded((current) => current && { ...current, subIdx });
    pickedTracksRef.current.subtitle =
      subIdx === null ? 'off' : playbackInfo?.subtitleTracks.find((t) => t.index === subIdx);
  }, [playbackInfo, setLoaded, pickedTracksRef]);
  const selectAudio = useCallback((id: string) => {
    const audioIdx = Number(id);
    setLoaded((current) => current && { ...current, audioIdx });
    pickedTracksRef.current.audio = playbackInfo?.audioTracks.find((t) => t.index === audioIdx);
  }, [playbackInfo, setLoaded, pickedTracksRef]);
  const selectQuality = useCallback((id: string) => {
    setChosenQuality(id);
    saveVideoQuality(id);
  }, []);

  const chosenInfo = loaded?.id === playableJellyfinId ? playbackInfo : null;
  const durationSec = liveDurationSec ?? (options.episodeDurationMin || options.item.runtimeMin || 0) * 60;

  return {
    ...loader,
    ...useTrackOptions(playbackInfo),
    playbackInfo,
    chosenInfo,
    durationSec,
    startSec: resolveStartSec(options, chosenInfo, durationSec),
    pickedTracksRef,
    selectedAudioIdx,
    selectedSubIdx,
    selectedSubtitleObj,
    activeSubId: selectedSubIdx === null ? 'off' : String(selectedSubIdx),
    activeAudioId: String(selectedAudioIdx ?? playbackInfo?.audioTracks[0]?.index ?? ''),
    quality: resolveVideoQuality(chosenQuality, playbackInfo?.qualities ?? []),
    selectSub,
    selectAudio,
    selectQuality,
  };
}
