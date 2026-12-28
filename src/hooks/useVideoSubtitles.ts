import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackSubtitleTrack } from '../api/playbackApi';
import { cleanCueText, hideSoundDescriptions } from '../utils/subtitles';

/** Subtitles can come late, since Jellyfin first has to take them out of the file. */
const SUBTITLE_RETRIES = 5;
const SUBTITLE_RETRY_MS = 5000;

interface UseVideoSubtitlesOptions {
  selectedSubtitle: PlaybackSubtitleTrack | null;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  resetKey: string;
  onSubtitlesFailed?: () => void;
}

export function useVideoSubtitles({
  selectedSubtitle,
  keepHonorifics,
  keepSoundDescriptions,
  resetKey,
  onSubtitlesFailed,
}: UseVideoSubtitlesOptions) {
  const trackElRef = useRef<HTMLTrackElement | null>(null);
  const onSubtitlesFailedRef = useRef(onSubtitlesFailed);
  onSubtitlesFailedRef.current = onSubtitlesFailed;
  const [cueTexts, setCueTexts] = useState<string[]>([]);
  const [subtitleAttempt, setSubtitleAttempt] = useState(0);

  useEffect(() => {
    setCueTexts([]);
  }, [resetKey]);

  useEffect(() => {
    setSubtitleAttempt(0);
  }, [selectedSubtitle?.vttUrl]);

  // Unified custom subtitle cue listener; track stays 'showing' so browser PiP (Firefox, Safari)
  // detects and renders subtitles while main-page video::cue is hidden via CSS.
  useEffect(() => {
    setCueTexts([]);
    const trackEl = trackElRef.current;
    if (!trackEl || !selectedSubtitle) return;

    const track = trackEl.track;
    track.mode = 'showing';

    const onCueChange = () => {
      const active = track.activeCues;
      if (!active || active.length === 0) {
        setCueTexts([]);
        return;
      }
      const texts: string[] = [];
      for (let i = 0; i < active.length; i++) {
        texts.push((active[i] as VTTCue).text || '');
      }
      setCueTexts(texts);
    };

    let retryTimer: number | undefined;
    const onError = () => {
      if (subtitleAttempt >= SUBTITLE_RETRIES) {
        onSubtitlesFailedRef.current?.();
        return;
      }
      retryTimer = window.setTimeout(() => setSubtitleAttempt((n) => n + 1), SUBTITLE_RETRY_MS);
    };

    track.addEventListener('cuechange', onCueChange);
    trackEl.addEventListener('load', onCueChange);
    trackEl.addEventListener('error', onError);
    onCueChange();

    return () => {
      window.clearTimeout(retryTimer);
      trackEl.removeEventListener('error', onError);
      track.removeEventListener('cuechange', onCueChange);
      trackEl.removeEventListener('load', onCueChange);
      setCueTexts([]);
    };
  }, [selectedSubtitle, subtitleAttempt]);

  const isSdh = Boolean(selectedSubtitle?.isSdh);
  const cueLines = useMemo(() => {
    const lines: string[] = [];
    for (const raw of cueTexts) {
      const text = cleanCueText(raw, keepHonorifics);
      const line = keepSoundDescriptions ? text : hideSoundDescriptions(text, isSdh);
      if (line && !lines.includes(line)) lines.push(line);
    }
    return lines;
  }, [cueTexts, keepHonorifics, keepSoundDescriptions, isSdh]);

  return { trackElRef, cueLines, subtitleAttempt };
}
