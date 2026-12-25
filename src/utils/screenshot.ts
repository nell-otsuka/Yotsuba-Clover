function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `14m05s`, or `1h02m05s` past the first hour. */
export function formatShotTime(sec: number): string {
  if (!Number.isFinite(sec)) return '0m00s';
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}h${pad(m)}m${pad(s)}s` : `${m}m${pad(s)}s`;
}

export interface ShotEpisode {
  season: number;
  number: number;
  multiSeason: boolean;
}

/** `<title> - E01 - 14m05s.png`, `<title> - S02E01 - ...` for shows with more seasons, or `<title> - 14m05s.png`. */
export function screenshotFileName(title: string, sec: number, episode?: ShotEpisode): string {
  const parts = [title.trim() || 'Screenshot'];
  if (episode) {
    const ep = `E${pad(episode.number)}`;
    parts.push(episode.multiSeason ? `S${pad(episode.season)}${ep}` : ep);
  }
  parts.push(formatShotTime(sec));
  return `${parts.join(' - ')}.png`;
}

/** Hands the picture to the browser, which puts it with the other downloads. */
export function downloadPicture(png: Blob, fileName: string): void {
  const url = URL.createObjectURL(png);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ');
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const FRAME_WAIT_MS = 4000;

/** Resolves once the video has a picture. While it loads or seeks, a copy of it would be empty. */
function frameReady(video: HTMLVideoElement): Promise<void> {
  const ready = () => video.readyState >= video.HAVE_CURRENT_DATA && !video.seeking;
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const events = ['loadeddata', 'seeked', 'canplay'];
    const finish = (settle: () => void) => {
      window.clearTimeout(timer);
      for (const event of events) video.removeEventListener(event, check);
      settle();
    };
    const check = () => {
      if (ready()) finish(resolve);
    };
    const timer = window.setTimeout(
      () => finish(() => reject(new Error('The Video Is Still Loading'))),
      FRAME_WAIT_MS
    );
    for (const event of events) video.addEventListener(event, check);
  });
}

/** The current video frame at its own resolution, without anything drawn over it. */
export async function captureVideoFrame(video: HTMLVideoElement): Promise<Blob> {
  await frameReady(video);
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new Error('The Video Is Still Loading');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Screenshots Are Not Supported Here');
  // WebKit on Linux sometimes copies nothing. A real frame is never see-through.
  const giveUpAt = Date.now() + FRAME_WAIT_MS;
  context.drawImage(video, 0, 0, width, height);
  while (context.getImageData(0, 0, 1, 1).data[3] === 0) {
    if (Date.now() > giveUpAt) throw new Error('Could Not Take the Screenshot');
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    context.drawImage(video, 0, 0, width, height);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could Not Take the Screenshot'))),
      'image/png'
    );
  });
}
