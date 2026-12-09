import { spawn } from 'node:child_process';
import fs from 'node:fs';

export interface LaunchMpvOptions {
  mpvPath: string;
  streamUrl: string;
  title: string;
  startSec?: number;
  preferOriginalAudio?: boolean;
}

export interface LaunchSyncplayOptions {
  syncplayPath: string;
  mpvPath: string;
  server: string;
  room: string;
  username: string;
  streamUrl: string;
}

export function launchLocalMpv({
  mpvPath,
  streamUrl,
  title,
  startSec = 0,
  preferOriginalAudio = true,
}: LaunchMpvOptions): void {
  if (!mpvPath || !fs.existsSync(mpvPath)) {
    throw new Error(`MPV executable not found at: ${mpvPath || '(not configured)'}`);
  }

  const args = [
    streamUrl,
    `--force-media-title=${title}`,
    '--slang=en,eng,enUS',
    '--sub-visibility=yes',
    `--alang=${preferOriginalAudio ? 'jpn,ja,jp,en,eng' : 'en,eng,jpn,ja'}`,
  ];

  if (startSec > 5) {
    args.push(`--start=${Math.floor(startSec)}`);
  }

  const child = spawn(mpvPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

export function launchLocalSyncplay({
  syncplayPath,
  mpvPath,
  server,
  room,
  username,
  streamUrl,
}: LaunchSyncplayOptions): void {
  if (!syncplayPath || !fs.existsSync(syncplayPath)) {
    throw new Error(`Syncplay executable not found at: ${syncplayPath || '(not configured)'}`);
  }

  const args = [
    '--no-gui',
    '--host',
    server,
    '--name',
    username,
    '--room',
    room,
  ];

  if (mpvPath && fs.existsSync(mpvPath)) {
    args.push('--player-path', mpvPath);
  }

  args.push('--', streamUrl, '--slang=en,eng', '--sub-visibility=yes');

  const child = spawn(syncplayPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}
