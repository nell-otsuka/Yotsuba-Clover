import { SliderBar } from '../../components/ui/SliderBar';
import { formatTime } from '../../utils/format';
import type { SkipRange } from '../../utils/skipSegments';
import { TrickplayTooltip } from './TrickplayTooltip';
import { useWatchLive, useWatchPlayer } from './WatchPlayerContext';

export function PlayerTimeline() {
  const { currentUser, stream, skipProgress } = useWatchPlayer();
  const { currentTime, bufferedPct } = useWatchLive();
  const { chosenInfo } = stream;
  const safeDuration = Math.max(1, stream.durationSec);
  const toSec = (pct: number) => (pct / 100) * safeDuration;
  const highlightRanges = [chosenInfo?.recap, chosenInfo?.intro, chosenInfo?.outro]
    .filter((range): range is SkipRange => Boolean(range && range.endSec > range.startSec))
    .map(({ startSec, endSec }) => ({
      startPct: (startSec / safeDuration) * 100,
      widthPct: ((endSec - startSec) / safeDuration) * 100,
    }));
  const trickplay = currentUser.seekThumbnails ? stream.playbackInfo?.trickplay : null;

  return (
    <SliderBar
      ariaLabel="Seek playback"
      valuePct={Math.min(100, (currentTime / safeDuration) * 100)}
      bufferedPct={bufferedPct}
      highlightRanges={highlightRanges}
      onChangePct={(pct) => skipProgress.handleScrub(toSec(pct))}
      onCommitPct={(pct) => skipProgress.handleSeek(toSec(pct))}
      formatTooltip={(pct) => formatTime(toSec(pct))}
      renderTooltip={
        trickplay
          ? (pct) => (
              <TrickplayTooltip
                trickplay={trickplay}
                timeSec={toSec(pct)}
                formattedTime={formatTime(toSec(pct))}
              />
            )
          : undefined
      }
      tooltipHalfWidthPx={trickplay ? 92 : 28}
    />
  );
}
