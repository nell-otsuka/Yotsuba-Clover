import type { JellyfinMediaStreamDto } from './jellyfinClient.js';

export interface VideoQuality {
  id: string;
  label: string;
  /** Data use. */
  detail?: string;
}

/** Far above any file. Jellyfin lowers it to suit the source, but shrinks the picture without it. */
const ORIGINAL_BITRATE = 120_000_000;

/** `bitrate` is the most a size gets. Jellyfin shrinks the picture when its own estimate is not above `keepsAbove`. */
const STEPS = [
  { id: '1080p', height: 1080, bitrate: 8_000_000, keepsAbove: 6_000_000 },
  { id: '720p', height: 720, bitrate: 4_000_000, keepsAbove: 3_000_000 },
  { id: '480p', height: 480, bitrate: 1_500_000, keepsAbove: 1_100_000 },
  { id: '360p', height: 360, bitrate: 700_000, keepsAbove: 365_000 },
];
type Step = (typeof STEPS)[number];

/** Usual picture sizes, to name the original by. */
const SIZES = [
  { height: 2160, name: '4K' },
  ...[1440, 1080, 720, 576, 480, 360].map((height) => ({ height, name: `${height}p` })),
];

function formatMbps(bitrate: number): string {
  const mbps = bitrate / 1_000_000;
  return `${mbps >= 10 ? Math.round(mbps) : Math.round(mbps * 10) / 10} Mbps`;
}

/** The same size again is only worth offering when it saves a good part of the data. */
const SAVING = 1.25;
/** Some files are a few lines short of their size. */
const NEARLY = 0.95;

/** What the size and rate of a version depend on. */
export interface SourceVideo {
  height: number;
  bitrate: number;
}

export function readSourceVideo(video: JellyfinMediaStreamDto | undefined): SourceVideo {
  return {
    // Wide movies are cropped in height, so 1920x800 still counts as 1080p
    height: Math.max(video?.Height ?? 0, Math.round(((video?.Width ?? 0) * 9) / 16)),
    bitrate: video?.BitRate ?? 0,
  };
}

/** How Jellyfin rates a bitrate before it decides on the size of the picture. */
function estimate(bitrate: number): number {
  if (bitrate > 3_000_000) return bitrate;
  return (
    bitrate * (bitrate <= 500_000 ? 4 : bitrate <= 1_000_000 ? 3 : bitrate <= 2_000_000 ? 2.5 : 2)
  );
}

/** A smaller picture gets as much less data, but enough to keep its size and never more than the original. */
function bitrateOf(step: Step, { height, bitrate }: SourceVideo): number {
  if (!bitrate) return step.bitrate;
  let rate = Math.min(step.bitrate, Math.round((bitrate * step.height) / height));
  while (rate < bitrate && estimate(rate) <= step.keepsAbove) rate += 10_000;
  return Math.min(rate, bitrate);
}

/** The qualities that make sense for a video: Original, then every smaller size. */
export function videoQualities(source: SourceVideo): VideoQuality[] {
  const { height, bitrate } = source;
  const size = SIZES.find((s) => height > s.height * NEARLY)?.name ?? (height ? `${height}p` : '');
  const isOffered = (step: Step) =>
    height * NEARLY > step.height ||
    (height > step.height * NEARLY && bitrate > step.bitrate * SAVING);
  return [
    {
      id: 'original',
      label: size ? `${size} Original` : 'Original',
      detail: bitrate >= 50_000 ? formatMbps(bitrate) : undefined,
    },
    ...STEPS.filter(isOffered).map((step) => ({
      id: step.id,
      label: step.id,
      detail: formatMbps(bitrateOf(step, source)),
    })),
  ];
}

/** Sets what Jellyfin may send for a quality. Original keeps the video as it is when it can. */
export function applyVideoQuality(
  params: URLSearchParams,
  qualityId: string | null,
  source: SourceVideo
) {
  const step = STEPS.find((s) => s.id === qualityId);
  params.set('VideoBitrate', String(step ? bitrateOf(step, source) : ORIGINAL_BITRATE));
  params.set('AllowVideoStreamCopy', String(!step));
  if (step) {
    params.set('MaxWidth', String(Math.round((step.height * 16) / 9)));
    params.set('MaxHeight', String(step.height));
  }
}

/** The address of a stream says what its video is like, so a quality means the same as in the list. */
export function writeSourceVideo(params: URLSearchParams, source: SourceVideo) {
  params.set('source', `${source.height}x${source.bitrate}`);
}

export function takeSourceVideo(params: URLSearchParams): SourceVideo {
  const [height, bitrate] = (params.get('source') ?? '').split('x').map(Number);
  params.delete('source');
  return { height: height || 0, bitrate: (height && bitrate) || 0 };
}
