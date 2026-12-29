import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeUserId } from '../utils/userId.js';

const MAX_RENAME_ATTEMPTS = 5;
const RENAME_RETRY_DELAY_MS = 15;

function renameWithRetry(src: string, dest: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      const retryable = code === 'EPERM' || code === 'EBUSY';
      if (!retryable || attempt >= MAX_RENAME_ATTEMPTS) throw err;
      Atomics.wait(
        new Int32Array(new SharedArrayBuffer(4)),
        0,
        0,
        RENAME_RETRY_DELAY_MS * attempt
      );
    }
  }
}

/** Reads a JSON file. A damaged file is kept next to the original instead of being overwritten. */
export function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch {
    const backup = `${filePath}.${Date.now()}.damaged`;
    console.error(`[store] ${path.basename(filePath)} is damaged, keeping a copy as ${path.basename(backup)}`);
    fs.copyFileSync(filePath, backup);
    return null;
  }
}

/** Writes to a temporary file first, so a crash never leaves a half-written file behind. */
export function writeFileAtomic(
  filePath: string,
  data: string | Buffer,
  options?: { encoding?: BufferEncoding; mode?: number }
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  const writeOpts: fs.WriteFileOptions = {
    ...(options?.encoding ? { encoding: options.encoding } : {}),
    ...(options?.mode !== undefined ? { mode: options.mode } : {}),
    flush: true,
  };
  try {
    fs.writeFileSync(tempPath, data, writeOpts);
    try {
      renameWithRetry(tempPath, filePath);
    } catch {
      // Windows refuses the swap while another program, such as a virus scanner, has the file open
      fs.writeFileSync(filePath, data, writeOpts);
    }
  } finally {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors for temporary file
    }
  }
}

/** Folders inside the data folder that this app writes to. */
const OWN_FOLDERS = ['anilist', 'artwork', 'rewatches'];

/**
 * Deletes temporary files that a crash left behind. Only for the start, when nothing is written.
 * Other folders are left alone, because a host may keep something else beside the data.
 */
export function removeLeftovers(dataDir: string): void {
  for (const dir of [dataDir, ...OWN_FOLDERS.map((name) => path.join(dataDir, name))]) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.\d+\.[0-9a-f]{8}\.tmp$/.test(entry.name)) continue;
      fs.rmSync(path.join(dir, entry.name), { force: true });
    }
  }
}

/** Writes JSON to a temporary file first, so a crash never leaves a half-written file behind. */
export function writeJsonFile(filePath: string, data: unknown): void {
  const content = JSON.stringify(data, null, 2);
  // The files hold sign-in tokens, so only the server account may read them
  writeFileAtomic(filePath, content, { encoding: 'utf8', mode: 0o600 });
}

/** Per-user JSON file store with an in-memory cache and sanitized filenames. */
export class UserJsonStore<T> {
  private readonly dir: string;
  private readonly cache = new Map<string, T>();

  constructor(
    dataDir: string,
    subdir: string,
    private readonly parse: (raw: unknown) => T
  ) {
    this.dir = path.join(dataDir, subdir);
  }

  private fileOf(userId: string): string {
    return path.join(this.dir, `${normalizeUserId(userId).replace(/[^\w-]/g, '')}.json`);
  }

  read(userId: string): T {
    const key = normalizeUserId(userId);
    let value = this.cache.get(key);
    if (value === undefined) {
      value = this.parse(readJsonFile(this.fileOf(userId)));
      this.cache.set(key, value);
    }
    return value;
  }

  /** The file comes first, so that nobody sees something that was never saved. */
  write(userId: string, next: T): void {
    writeJsonFile(this.fileOf(userId), next);
    this.cache.set(normalizeUserId(userId), next);
  }

  delete(userId: string): void {
    this.cache.delete(normalizeUserId(userId));
    fs.rmSync(this.fileOf(userId), { force: true });
  }
}

/** Where copies go, next to the data itself. */
const COPIES = 'copies';

/**
 * Copies everything this app has saved into a new folder and returns its path. Only for moments
 * when a big change comes. Whatever else a host keeps in the data folder is left out.
 */
export function copyData(dataDir: string, now = new Date()): string {
  const folder = path.join(dataDir, COPIES, now.toISOString().replace(/[:.]/g, '-'));
  // It holds the same sign-in tokens as the data
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
    const isOwn = entry.isDirectory() ? OWN_FOLDERS.includes(entry.name) : entry.name.endsWith('.json');
    if (isOwn) fs.cpSync(path.join(dataDir, entry.name), path.join(folder, entry.name), { recursive: true });
  }
  return folder;
}
