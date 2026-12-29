import { DiskSpace, readDiskSpace } from '../utils/diskSpace.js';
import { arrRequest, ArrSource } from './arrRequest.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import { Live, readLive } from '../utils/live.js';

const REFRESH_MS = 60_000;
const SOURCES: ArrSource[] = ['sonarr', 'radarr'];

interface ArrDisk {
  path: string;
  freeSpace: number;
  totalSpace: number;
}

/** Free space of the media disk: from STORAGE_PATH, or from Sonarr and Radarr when it is not set. */
export class StorageSpace {
  private known: DiskSpace | null = null;
  private readAt = 0;
  private changes = 0;

  constructor(
    private readonly storagePath: Live<string>,
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader
  ) {}

  /** Null when nobody knows it. */
  read(): DiskSpace | null {
    const storagePath = readLive(this.storagePath);
    if (storagePath) return readDiskSpace(storagePath);
    if (Date.now() - this.readAt >= REFRESH_MS) {
      this.readAt = Date.now();
      void this.refresh().catch(() => {});
    }
    return this.known;
  }

  /** After a service was added, changed or removed. */
  forget(): void {
    this.changes++;
    this.known = null;
    this.readAt = 0;
  }

  async refresh(): Promise<void> {
    const { changes } = this;
    const keys = await this.keyLoader.ensureKeys();
    const disks = await Promise.all(
      SOURCES.filter((s) => this.urls[s] && keys[s]).map((s) => this.readDisks(s, keys[s]))
    );
    // A small extra disk must not stop downloads to the big one
    const [biggest] = disks.flat().sort((a, b) => b.totalBytes - a.totalBytes);
    if (changes === this.changes) this.known = biggest ?? null;
  }

  private async readDisks(source: ArrSource, key: string): Promise<DiskSpace[]> {
    const ask = <T>(path: string) => arrRequest<T>(`${this.urls[source]}/api/v3/${path}`, key);
    const [folders, disks] = await Promise.all([
      ask<{ path: string }[]>('rootfolder'),
      ask<ArrDisk[]>('diskspace'),
    ]);
    return folders.flatMap((folder) => {
      const [disk] = disks
        .filter((d) => folder.path.startsWith(d.path))
        .sort((a, b) => b.path.length - a.path.length);
      return disk ? [{ freeBytes: disk.freeSpace, totalBytes: disk.totalSpace }] : [];
    });
  }
}
