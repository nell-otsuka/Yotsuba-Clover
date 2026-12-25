import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export interface GeneralSettings {
  /** Seconds between automatic banner slides. 0 disables rotation. */
  bannerRotationSec: number;
  /** Finished torrents stay in qBittorrent instead of being removed after the import. */
  keepSeeding: boolean;
}

export const DEFAULT_BANNER_ROTATION_SEC = 8;
const MIN_BANNER_ROTATION_SEC = 3;
const MAX_BANNER_ROTATION_SEC = 60;

function isValidBannerRotationSec(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (value === 0 || (value >= MIN_BANNER_ROTATION_SEC && value <= MAX_BANNER_ROTATION_SEC))
  );
}

const DEFAULTS: GeneralSettings = {
  bannerRotationSec: DEFAULT_BANNER_ROTATION_SEC,
  keepSeeding: false,
};

/** Stores server-wide settings shared by every signed-in user. */
export class ServerSettingsStore {
  private readonly filePath: string;
  private settings: GeneralSettings = { ...DEFAULTS };

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'settings.json');
    this.load();
  }

  private load() {
    const parsed = readJsonFile(this.filePath);
    if (!parsed || typeof parsed !== 'object') return;
    const raw = parsed as Record<string, unknown>;
    if (isValidBannerRotationSec(raw.bannerRotationSec)) {
      this.settings.bannerRotationSec = raw.bannerRotationSec;
    }
    if (typeof raw.keepSeeding === 'boolean') this.settings.keepSeeding = raw.keepSeeding;
  }

  private save() {
    writeJsonFile(this.filePath, this.settings);
  }

  get(): GeneralSettings {
    return { ...this.settings };
  }

  /** Throws when a value makes no sense, and saves nothing then. */
  update(patch: { [K in keyof GeneralSettings]?: unknown }): GeneralSettings {
    const next = this.get();
    if (patch.bannerRotationSec !== undefined) {
      if (!isValidBannerRotationSec(patch.bannerRotationSec)) {
        throw new Error(
          `Banner rotation must be 0 (off) or between ${MIN_BANNER_ROTATION_SEC} and ${MAX_BANNER_ROTATION_SEC} seconds`
        );
      }
      next.bannerRotationSec = patch.bannerRotationSec;
    }
    if (patch.keepSeeding !== undefined) {
      if (typeof patch.keepSeeding !== 'boolean') throw new Error('Keep Seeding must be on or off');
      next.keepSeeding = patch.keepSeeding;
    }
    this.settings = next;
    this.save();
    return this.get();
  }
}
