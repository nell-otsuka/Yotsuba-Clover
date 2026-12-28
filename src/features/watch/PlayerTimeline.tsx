import type { PlaybackTrickplay } from '../../api/playbackApi';
import { SliderBar } from '../../components/ui/SliderBar';
import { formatTime } from '../../utils/format';
import { TrickplayTooltip } from './TrickplayTooltip';

export interface PlayerTimelineState {
  currentTime: number;
  durationSec: number;
  bufferedPct?: number;
  recapStart?: number;
  recapEnd?: number;
  introStart?: number;
  introEnd?: number;
  outroStart?: number;
  outroEnd?: number;
  trickplay?: PlaybackTrickplay | null;
  showSeekThumbnails?: boolean;
  onSeekSec: (sec: number) => void;
  onScrubSec?: (sec: number) => void;
}

function pushRange(
  ranges: { startPct: number; widthPct: number }[],
  start: number | undefined,
  end: number | undefined,
  safeDuration: number
) {
  if (start !== undefined && end !== undefined && end > start) {
    ranges.push({
      startPct: (start / safeDuration) * 100,
      widthPct: ((end - start) / safeDuration) * 100,
    });
  }
}

export function PlayerTimeline({ timeline }: { timeline: PlayerTimelineState }) {
  const safeDuration = Math.max(1, timeline.durationSec);
  const progressPct = Math.min(100, (timeline.currentTime / safeDuration) * 100);
  const highlightRanges: { startPct: number; widthPct: number }[] = [];
  pushRange(highlightRanges, timeline.recapStart, timeline.recapEnd, safeDuration);
  pushRange(highlightRanges, timeline.introStart, timeline.introEnd, safeDuration);
  pushRange(highlightRanges, timeline.outroStart, timeline.outroEnd, safeDuration);

  const hasThumbnails = Boolean(timeline.showSeekThumbnails !== false && timeline.trickplay);

  return (
    <SliderBar
      ariaLabel="Seek playback"
      valuePct={progressPct}
      bufferedPct={timeline.bufferedPct ?? 0}
      highlightRanges={highlightRanges}
      onChangePct={(pct) => (timeline.onScrubSec ?? timeline.onSeekSec)((pct / 100) * safeDuration)}
      onCommitPct={timeline.onScrubSec ? (pct) => timeline.onSeekSec((pct / 100) * safeDuration) : undefined}
      formatTooltip={(pct) => formatTime((pct / 100) * safeDuration)}
      renderTooltip={
        hasThumbnails && timeline.trickplay
          ? (pct) => {
              const sec = (pct / 100) * safeDuration;
              return (
                <TrickplayTooltip
                  trickplay={timeline.trickplay!}
                  timeSec={sec}
                  formattedTime={formatTime(sec)}
                />
              );
            }
          : undefined
      }
      tooltipHalfWidthPx={hasThumbnails ? 92 : 28}
    />
  );
}
