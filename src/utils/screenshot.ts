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

/** The current video frame at its own resolution, without anything drawn over it. */
export function captureVideoFrame(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return Promise.reject(new Error('The video is not ready yet'));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Promise.reject(new Error('Screenshots are not supported here'));
  context.drawImage(video, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not take the screenshot'))),
      'image/png'
    );
  });
}
