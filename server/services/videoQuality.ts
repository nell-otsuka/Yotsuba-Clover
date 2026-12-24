import type { JellyfinMediaStreamDto } from './jellyfinClient.js';

export interface VideoQuality {
  id: string;
  label: string;
  /** Data use, for the smaller versions. */
  detail?: string;
}

/** Far above any file. Jellyfin lowers it to suit the source, but shrinks the picture without it. */
const ORIGINAL_BITRATE = 120_000_000;

const STEPS = [
  { id: '1080p', height: 1080, bitrate: 8_000_000 },
  { id: '720p', height: 720, bitrate: 4_000_000 },
  { id: '480p', height: 480, bitrate: 1_500_000 },
  { id: '360p', height: 360, bitrate: 700_000 },
];

/** The same size is only worth offering again when it saves a good part of the data. */
const SAME_SIZE_SAVING = 1.5;

/** The qualities that make sense for a video: Original, then whatever is really smaller. */
export function videoQualities(video: JellyfinMediaStreamDto | undefined): VideoQuality[] {
  // Wide movies are cropped in height, so 1920x800 still counts as 1080p
  const height = Math.max(video?.Height ?? 0, Math.round(((video?.Width ?? 0) * 9) / 16));
  const bitrate = video?.BitRate ?? 0;
  return [
    { id: 'original', label: 'Original' },
    ...STEPS.filter(
      (step) =>
        height > step.height * 1.05 ||
        (height > step.height * 0.95 && bitrate > step.bitrate * SAME_SIZE_SAVING)
    ).map((step) => ({
      id: step.id,
      label: step.id,
      detail: `${step.bitrate / 1_000_000} Mbps`,
    })),
  ];
}

/** Sets what Jellyfin may send for a quality. Original keeps the video as it is when it can. */
export function applyVideoQuality(params: URLSearchParams, qualityId: string | null) {
  const step = STEPS.find((s) => s.id === qualityId);
  params.set('VideoBitrate', String(step?.bitrate ?? ORIGINAL_BITRATE));
  params.set('AllowVideoStreamCopy', String(!step));
  if (step) {
    params.set('MaxWidth', String(Math.round((step.height * 16) / 9)));
    params.set('MaxHeight', String(step.height));
  }
}
