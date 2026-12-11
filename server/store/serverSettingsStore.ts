import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export interface GeneralSettings {
  /** Seconds between automatic banner slides. 0 disables rotation. */
  bannerRotationSec: number;
}

export const DEFAULT_BANNER_ROTATION_SEC = 8;
export const MIN_BANNER_ROTATION_SEC = 3;
export const MAX_BANNER_ROTATION_SEC = 60;

export function isValidBannerRotationSec(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (value === 0 || (value >= MIN_BANNER_ROTATION_SEC && value <= MAX_BANNER_ROTATION_SEC))
  );
}

const DEFAULTS: GeneralSettings = {
  bannerRotationSec: DEFAULT_BANNER_ROTATION_SEC,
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
  }

  private save() {
    writeJsonFile(this.filePath, this.settings);
  }

  get(): GeneralSettings {
    return { ...this.settings };
  }

  update(patch: Partial<GeneralSettings>): GeneralSettings {
    if (patch.bannerRotationSec !== undefined) {
      if (!isValidBannerRotationSec(patch.bannerRotationSec)) {
        throw new Error(
          `Banner rotation must be 0 (off) or between ${MIN_BANNER_ROTATION_SEC} and ${MAX_BANNER_ROTATION_SEC} seconds`
        );
      }
      this.settings.bannerRotationSec = patch.bannerRotationSec;
    }
    this.save();
    return this.get();
  }
}
