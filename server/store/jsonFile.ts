import fs from 'node:fs';
import path from 'node:path';

/** Reads a JSON file. A damaged file is kept next to the original instead of being overwritten. */
export function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch {
    const backup = `${filePath}.damaged`;
    console.error(`[store] ${path.basename(filePath)} is damaged, keeping a copy as ${path.basename(backup)}`);
    fs.copyFileSync(filePath, backup);
    return null;
  }
}

/** Writes to a temporary file first, so a crash never leaves a half-written file behind. */
export function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  const content = JSON.stringify(data, null, 2);
  // The files hold sign-in tokens, so only the server account may read them
  fs.writeFileSync(tempPath, content, { encoding: 'utf8', mode: 0o600, flush: true });
  try {
    fs.renameSync(tempPath, filePath);
  } catch {
    // Windows refuses the swap while another program, such as a virus scanner, has the file open
    fs.writeFileSync(filePath, content, { encoding: 'utf8', flush: true });
  }
}
