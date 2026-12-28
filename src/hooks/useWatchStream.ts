import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackAudioTrack, PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import type { MediaItem, UserAccount } from '../types';
import { ApiError } from '../utils/apiError';
import { describeFailure, resolveRefreshedSubtitleIndex, versionedSubtitleTrack } from '../utils/playbackHelpers';
import { findSameTrack } from '../utils/trackChoice';
import { loadVideoQuality, resolveVideoQuality, saveVideoQuality } from '../utils/videoQuality';
import { fetchPlaybackInfo, pickPreferredAudioIndex, pickPreferredSubtitleIndex } from './usePlaybackApi';

export interface WatchPickedTracks {
  subtitle?: PlaybackSubtitleTrack | 'off';
  audio?: PlaybackAudioTrack;
}

interface ApplyLoadedInfoParams {
  info: PlaybackInfo;
  playableJellyfinId: string;
  isSubtitleRefresh: boolean;
  preferredSubs: UserAccount['preferredSubs'];
  subtitleCodes: string[];
  originalLanguage: string | undefined;
  prevLoaded: { id: string; info: PlaybackInfo } | null;
  picked: WatchPickedTracks;
  setLiveDurationSec: (fn: (prev: number | null) => number | null) => void;
  setSelectedAudioIdx: (idx: number | undefined) => void;
  setSelectedSubIdx: (fn: (prev: number | null) => number | null) => void;
}

function applyLoadedInfo(p: ApplyLoadedInfoParams) {
  const usualSubtitle = pickPreferredSubtitleIndex(p.info.subtitleTracks, p.preferredSubs, p.subtitleCodes);
  if (p.isSubtitleRefresh) {
    const prevTracks = p.prevLoaded?.id === p.playableJellyfinId ? p.prevLoaded.info.subtitleTracks : [];
    const prevHadVisible = prevTracks.some((t) => !t.hidden);
    p.setLiveDurationSec((prev) => (prev === null && p.info.durationSec > 0 ? p.info.durationSec : prev));
    p.setSelectedSubIdx((prevSub) => {
      const prevKey = prevSub !== null ? prevTracks.find((t) => t.index === prevSub)?.trackKey : undefined;
      return resolveRefreshedSubtitleIndex(prevSub, p.info.subtitleTracks, usualSubtitle, prevKey, prevHadVisible);
    });
    return;
  }
  if (p.info.durationSec > 0) p.setLiveDurationSec(() => p.info.durationSec);
  const sameAudio = p.picked.audio && findSameTrack(p.info.audioTracks, p.picked.audio);
  p.setSelectedAudioIdx(sameAudio?.index ?? pickPreferredAudioIndex(p.info.audioTracks, p.originalLanguage));
  const sameSub = p.picked.subtitle && p.picked.subtitle !== 'off' && findSameTrack(p.info.subtitleTracks, p.picked.subtitle);
  const nextSub = p.picked.subtitle === 'off' ? null : sameSub ? sameSub.index : usualSubtitle;
  p.setSelectedSubIdx(() => nextSub);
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

function useStreamTrackSelectors(
  playbackInfo: PlaybackInfo | null,
  subtitlesVersion: number,
  selectedAudioIdx: number | undefined,
  selectedSubIdx: number | null,
  setSelectedAudioIdx: (idx: number | undefined) => void,
  setSelectedSubIdx: (idx: number | null) => void
) {
  const [chosenQuality, setChosenQuality] = useState(loadVideoQuality);
  const pickedTracksRef = useRef<WatchPickedTracks>({});
  const subOptions = useMemo(() => {
    const visible = playbackInfo?.subtitleTracks.filter((t) => !t.hidden) ?? [];
    return visible.length === 0
      ? []
      : [{ id: 'off', label: 'Off' }, ...visible.map((t) => ({ id: String(t.index), label: t.label }))];
  }, [playbackInfo]);
  const audioOptions = useMemo(
    () => (playbackInfo?.audioTracks ?? []).map((t) => ({ id: String(t.index), label: t.label })),
    [playbackInfo]
  );
  const selectedSubtitleObj = useMemo(() => {
    if (!playbackInfo || selectedSubIdx === null) return null;
    const track = playbackInfo.subtitleTracks.find((t) => t.index === selectedSubIdx);
    return track ? versionedSubtitleTrack(track, subtitlesVersion) : null;
  }, [playbackInfo, selectedSubIdx, subtitlesVersion]);
  const quality = resolveVideoQuality(chosenQuality, playbackInfo?.qualities ?? []);
  const activeSubId = selectedSubIdx === null ? 'off' : String(selectedSubIdx);
  const activeAudioId =
    selectedAudioIdx !== undefined ? String(selectedAudioIdx) : String(playbackInfo?.audioTracks[0]?.index ?? '');

  const selectSub = useCallback((id: string) => {
    const index = id === 'off' ? null : Number(id);
    setSelectedSubIdx(index);
    pickedTracksRef.current.subtitle = index === null ? 'off' : playbackInfo?.subtitleTracks.find((t) => t.index === index);
  }, [playbackInfo, setSelectedSubIdx]);

  const selectAudio = useCallback((id: string) => {
    const index = Number(id);
    setSelectedAudioIdx(index);
    pickedTracksRef.current.audio = playbackInfo?.audioTracks.find((t) => t.index === index);
  }, [playbackInfo, setSelectedAudioIdx]);

  const selectQuality = useCallback((id: string) => {
    setChosenQuality(id);
    saveVideoQuality(id);
  }, []);

  const clearPickedTracks = useCallback(() => {
    pickedTracksRef.current = {};
  }, []);

  return {
    pickedTracksRef, clearPickedTracks, subOptions, audioOptions,
    selectedSubtitleObj, quality, activeSubId, activeAudioId,
    selectSub, selectAudio, selectQuality,
  };
}

function useLoaderRefs(
  options: UseWatchStreamOptions,
  loaded: { id: string; info: PlaybackInfo } | null,
  retryNonce: number
) {
  const { item, subtitleCodes, playableJellyfinId, subtitlesVersion, onStreamReset } = options;
  const playableJellyfinIdRef = useRef<string | null>(playableJellyfinId);
  const loadedRef = useRef(loaded);
  const loadedIdRef = useRef<string | null>(loaded?.id ?? null);
  const subtitleCodesRef = useRef(subtitleCodes);
  const originalLanguageRef = useRef<string | undefined>(undefined);
  const onStreamResetRef = useRef(onStreamReset);
  const prevRef = useRef({ itemId: null as string | null, subtitlesVersion, retryNonce });
  const refs = useMemo(
    () => ({ playableJellyfinIdRef, loadedRef, loadedIdRef, subtitleCodesRef, originalLanguageRef, onStreamResetRef, prevRef }),
    []
  );
  refs.playableJellyfinIdRef.current = playableJellyfinId;
  refs.loadedRef.current = loaded;
  refs.loadedIdRef.current = loaded?.id ?? null;
  refs.subtitleCodesRef.current = subtitleCodes;
  refs.originalLanguageRef.current = item.language || (item.category === 'anime' ? 'ja' : undefined);
  refs.onStreamResetRef.current = onStreamReset;
  return refs;
}

function useStreamLoader(
  options: UseWatchStreamOptions,
  pickedTracksRef: { current: WatchPickedTracks },
  setSelectedAudioIdx: (idx: number | undefined) => void,
  setSelectedSubIdx: (fn: (prev: number | null) => number | null) => void
) {
  const { currentUser, playableJellyfinId, waitingForEpisodes, notInstalledTitle, subtitlesVersion } = options;
  const [loaded, setLoaded] = useState<{ id: string; info: PlaybackInfo } | null>(null);
  const [loadingStream, setLoadingStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamRetryNonce, setStreamRetryNonce] = useState(0);
  const [liveDurationSec, setLiveDurationSec] = useState<number | null>(null);
  const [bufferedPct, setBufferedPct] = useState(0);
  const refs = useLoaderRefs(options, loaded, streamRetryNonce);

  useEffect(() => {
    const prev = refs.prevRef.current;
    const isRefresh =
      Boolean(playableJellyfinId) &&
      prev.itemId === playableJellyfinId &&
      prev.retryNonce === streamRetryNonce &&
      prev.subtitlesVersion !== subtitlesVersion &&
      refs.loadedIdRef.current === playableJellyfinId;
    const itemChanged = prev.itemId !== playableJellyfinId;
    refs.prevRef.current = { itemId: playableJellyfinId, subtitlesVersion, retryNonce: streamRetryNonce };
    if (!isRefresh) {
      refs.onStreamResetRef.current(playableJellyfinId, itemChanged);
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
    fetchPlaybackInfo(playableJellyfinId)
      .then((info) => {
        if (cancelled) return;
        setLoaded({ id: playableJellyfinId, info });
        setStreamError(null);
        applyLoadedInfo({
          info, playableJellyfinId, isSubtitleRefresh: isRefresh,
          preferredSubs: currentUser.preferredSubs, subtitleCodes: refs.subtitleCodesRef.current,
          originalLanguage: refs.originalLanguageRef.current, prevLoaded: refs.loadedRef.current,
          picked: pickedTracksRef.current, setLiveDurationSec, setSelectedAudioIdx, setSelectedSubIdx,
        });
      })
      .catch((err: unknown) => {
        if (!cancelled && !isRefresh) {
          setLoaded(null);
          setStreamError(describeFailure(err instanceof ApiError ? err.status : undefined));
        }
      })
      .finally(() => { if (!cancelled && !isRefresh) setLoadingStream(false); });
    return () => { cancelled = true; };
  }, [playableJellyfinId, waitingForEpisodes, notInstalledTitle, currentUser.preferredSubs, subtitlesVersion, streamRetryNonce, pickedTracksRef, setSelectedAudioIdx, setSelectedSubIdx, refs]);

  const retryStream = useCallback(() => setStreamRetryNonce((n) => n + 1), []);
  return {
    loaded, loadingStream, streamError, liveDurationSec, setLiveDurationSec,
    bufferedPct, setBufferedPct, playableJellyfinIdRef: refs.playableJellyfinIdRef, loadedIdRef: refs.loadedIdRef, retryStream,
  };
}

export function useWatchStream(options: UseWatchStreamOptions) {
  const [selectedAudioIdx, setSelectedAudioIdx] = useState<number | undefined>(undefined);
  const [selectedSubIdx, setSelectedSubIdx] = useState<number | null>(null);
  const pickedRef = useRef<WatchPickedTracks>({});
  const loader = useStreamLoader(options, pickedRef, setSelectedAudioIdx, setSelectedSubIdx);
  const tracks = useStreamTrackSelectors(
    loader.loaded?.info ?? null,
    options.subtitlesVersion,
    selectedAudioIdx,
    selectedSubIdx,
    setSelectedAudioIdx,
    setSelectedSubIdx
  );
  pickedRef.current = tracks.pickedTracksRef.current;
  const clearPickedTracks = useCallback(() => {
    tracks.clearPickedTracks();
    pickedRef.current = tracks.pickedTracksRef.current;
  }, [tracks.clearPickedTracks, tracks.pickedTracksRef]);

  const chosenInfo = loader.loaded?.id === options.playableJellyfinId ? loader.loaded.info : null;
  const durationSec = loader.liveDurationSec ?? (options.episodeDurationMin || options.item.runtimeMin || 0) * 60;
  const matchesResume =
    !options.hasEpisodes ||
    (options.epNum === options.item.resumeEpisode && (options.item.resumeSeason ?? 1) === options.playingSeason);
  const resumeSec = options.item.resumeMinutes ?? 0;
  const startSec = chosenInfo
    ? chosenInfo.resumeSec
    : resumeSec && matchesResume
      ? Math.max(0, durationSec > 0 ? Math.min(durationSec - 30, resumeSec * 60) : resumeSec * 60)
      : 0;

  return {
    playbackInfo: loader.loaded?.info ?? null,
    chosenInfo,
    loadingStream: loader.loadingStream,
    streamError: loader.streamError,
    liveDurationSec: loader.liveDurationSec,
    setLiveDurationSec: loader.setLiveDurationSec,
    bufferedPct: loader.bufferedPct,
    setBufferedPct: loader.setBufferedPct,
    selectedAudioIdx,
    selectedSubIdx,
    playableJellyfinIdRef: loader.playableJellyfinIdRef,
    loadedIdRef: loader.loadedIdRef,
    retryStream: loader.retryStream,
    durationSec,
    startSec,
    ...tracks,
    clearPickedTracks,
  };
}
