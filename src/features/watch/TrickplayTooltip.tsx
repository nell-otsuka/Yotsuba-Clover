import type { PlaybackTrickplay } from '../../api/playbackApi';

interface TrickplayTooltipProps {
  trickplay: PlaybackTrickplay;
  timeSec: number;
  formattedTime: string;
}

const PREVIEW_WIDTH_PX = 176;

export function TrickplayTooltip({
  trickplay,
  timeSec,
  formattedTime,
}: TrickplayTooltipProps) {
  const thumbIndex = Math.min(
    Math.max(0, trickplay.thumbnailCount - 1),
    Math.max(0, Math.round((timeSec * 1000) / Math.max(1000, trickplay.intervalMs)))
  );

  const perTile = Math.max(1, trickplay.tileWidth * trickplay.tileHeight);
  const tileIndex = Math.floor(thumbIndex / perTile);
  const offsetInTile = thumbIndex % perTile;
  const col = offsetInTile % trickplay.tileWidth;
  const row = Math.floor(offsetInTile / trickplay.tileWidth);

  const displayH = Math.max(
    72,
    Math.round(PREVIEW_WIDTH_PX * (trickplay.height / Math.max(1, trickplay.width)))
  );
  const tileUrl = `${trickplay.tileBaseUrl}/${tileIndex}.jpg`;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className="overflow-hidden rounded-lg border border-white/20 bg-black shadow-[0_14px_34px_-8px_rgba(0,0,0,0.95)]"
        style={{
          width: `${PREVIEW_WIDTH_PX}px`,
          height: `${displayH}px`,
          backgroundImage: `url("${tileUrl}")`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${trickplay.tileWidth * PREVIEW_WIDTH_PX}px ${trickplay.tileHeight * displayH}px`,
          backgroundPosition: `${-col * PREVIEW_WIDTH_PX}px ${-row * displayH}px`,
        }}
      />
      <div className="rounded-md border border-white/15 bg-surface-elevated/95 px-2 py-0.5 font-mono text-[10px] font-medium text-white shadow-lg">
        {formattedTime}
      </div>
    </div>
  );
}
