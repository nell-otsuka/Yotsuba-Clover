import fs from 'node:fs';
import path from 'node:path';
import { ANIME_SOURCES, AnimeSource } from '../services/animeLibrary.js';
import { areCollections, Collection } from '../services/collections.js';
import { LIBRARY_USES, LibraryUse } from '../services/mediaLibraries.js';
import { DEFAULT_LANGUAGE, LANGUAGES } from '../utils/languages.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

const QUALITIES = [2160, 1080, 720] as const;
export type Quality = (typeof QUALITIES)[number];

export interface GeneralSettings {
  /** Seconds between automatic banner slides. 0 disables rotation. */
  bannerRotationSec: number;
  /** Finished torrents stay in qBittorrent instead of being removed after the import. */
  keepSeeding: boolean;
  /** Two letters, see LANGUAGES. */
  subtitleLanguage: string;
  /** The resolution the Best release must have. */
  quality: Quality;
  /** Compares subtitle files with the sound, and repairs or replaces those that do not fit. */
  checkSubtitles: boolean;
  /** Only the libraries that an admin changed, by their id in Jellyfin. */
  libraries: Record<string, LibraryUse>;
  /** The collections an admin set up, or null for the usual ones. */
  collections: Collection[] | null;
  /** Whether anime series are one card for each AniList entry, or one for each series. */
  animeSeries: AnimeSource;
  /** The same for anime movies: what AniList or TMDB says about them. */
  animeMovies: AnimeSource;
  /** People connect AniList by signing in there. Otherwise they copy and paste a token. */
  anilistSignIn: boolean;
  /** Where people open the app, like https://yotsuba.example.com. Blank until it is needed. */
  appAddress: string;
  /** False until an admin has been through the first setup. */
  setupDone: boolean;
}

export const DEFAULT_BANNER_ROTATION_SEC = 8;
const MIN_BANNER_ROTATION_SEC = 3;
const MAX_BANNER_ROTATION_SEC = 60;

function isAddress(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 200) return false;
  if (value === '') return true;
  return /^https?:/.test(value) && URL.canParse(value) && new URL(value).origin === value;
}

const isAnimeSource = (value: unknown) => ANIME_SOURCES.includes(value as AnimeSource);
const isBoolean = (value: unknown) => typeof value === 'boolean';

/** Every setting with its check and what to say when a value is wrong. */
const RULES: Record<keyof GeneralSettings, [check: (value: unknown) => boolean, error: string]> = {
  bannerRotationSec: [
    (value) =>
      typeof value === 'number' &&
      Number.isInteger(value) &&
      (value === 0 || (value >= MIN_BANNER_ROTATION_SEC && value <= MAX_BANNER_ROTATION_SEC)),
    `Banner rotation must be 0 (off) or between ${MIN_BANNER_ROTATION_SEC} and ${MAX_BANNER_ROTATION_SEC} seconds`,
  ],
  keepSeeding: [isBoolean, 'Keep Seeding must be on or off'],
  subtitleLanguage: [
    (value) => LANGUAGES.some((l) => l.code === value),
    'Choose a language from the list',
  ],
  quality: [(value) => QUALITIES.includes(value as Quality), 'Choose a quality from the list'],
  checkSubtitles: [isBoolean, 'Check Subtitles must be on or off'],
  libraries: [
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.values(value).every((use) => LIBRARY_USES.includes(use as LibraryUse)),
    'Choose a category from the list',
  ],
  collections: [areCollections, 'At least one collection has to be for everyone'],
  animeSeries: [isAnimeSource, 'Choose AniList or TMDB'],
  animeMovies: [isAnimeSource, 'Choose AniList or TMDB'],
  anilistSignIn: [isBoolean, 'Choose how people connect AniList'],
  appAddress: [isAddress, 'Enter an address like https://yotsuba.example.com'],
  setupDone: [isBoolean, 'The setup must be done or not'],
};
const KEYS = Object.keys(RULES) as (keyof GeneralSettings)[];

/** Stores server-wide settings shared by every signed-in user. */
export class ServerSettingsStore {
  private readonly filePath: string;
  private settings: GeneralSettings;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'settings.json');
    // Servers from before a setting existed
    const isUsed = ['settings.json', 'users.json'].some((f) => fs.existsSync(path.join(dataDir, f)));
    // An admin moves a library that is in use over, after a look at what will change
    const animeSource: AnimeSource = isUsed ? 'tmdb' : 'anilist';
    this.settings = {
      bannerRotationSec: DEFAULT_BANNER_ROTATION_SEC,
      keepSeeding: false,
      subtitleLanguage: DEFAULT_LANGUAGE,
      quality: 1080,
      checkSubtitles: true,
      libraries: {},
      collections: null,
      animeSeries: animeSource,
      animeMovies: animeSource,
      anilistSignIn: false,
      appAddress: '',
      setupDone: isUsed,
    };
    const saved = readJsonFile(this.filePath);
    if (!saved || typeof saved !== 'object') return;
    const raw = saved as Record<string, unknown>;
    for (const key of KEYS) {
      if (RULES[key][0](raw[key])) Object.assign(this.settings, { [key]: raw[key] });
    }
  }

  get(): GeneralSettings {
    return { ...this.settings };
  }

  /** Throws when a value makes no sense, and saves nothing then. */
  update(patch: { [K in keyof GeneralSettings]?: unknown }): GeneralSettings {
    const next = this.get();
    for (const key of KEYS) {
      if (patch[key] === undefined) continue;
      const [check, error] = RULES[key];
      if (!check(patch[key])) throw new Error(error);
      Object.assign(next, { [key]: patch[key] });
    }
    // Saved first, so that a full disk does not leave a change that is gone after a restart
    writeJsonFile(this.filePath, next);
    this.settings = next;
    return this.get();
  }
}
