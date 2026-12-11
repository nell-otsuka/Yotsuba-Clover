import fs from 'node:fs';

/** Null when the disk cannot be read. */
export function readDiskSpace(path: string): { freeBytes: number; totalBytes: number } | null {
  try {
    const { blocks, bavail, bsize } = fs.statfsSync(path);
    return { freeBytes: bavail * bsize, totalBytes: blocks * bsize };
  } catch {
    return null;
  }
}
