import fs from 'node:fs';

export interface DiskSpace {
  freeBytes: number;
  totalBytes: number;
}

/** Null when the disk cannot be read. */
export function readDiskSpace(path: string): DiskSpace | null {
  try {
    const { blocks, bavail, bsize } = fs.statfsSync(path);
    return { freeBytes: bavail * bsize, totalBytes: blocks * bsize };
  } catch {
    return null;
  }
}
