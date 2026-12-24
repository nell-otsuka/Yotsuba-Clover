import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';

describe('loadConfig port defaults', () => {
  const originalCwd = process.cwd();
  const originalPort = process.env.PORT;
  const originalDataDir = process.env.YOTSUBA_DATA_DIR;
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-config-'));
    process.chdir(tmpDir);
    delete process.env.PORT;
    delete process.env.YOTSUBA_DATA_DIR;
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }
    if (originalDataDir === undefined) {
      delete process.env.YOTSUBA_DATA_DIR;
    } else {
      process.env.YOTSUBA_DATA_DIR = originalDataDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults to 5175 when PORT is unset', () => {
    expect(loadConfig().port).toBe(5175);
  });

  it('uses PORT from the environment when set', () => {
    process.env.PORT = '5176';
    expect(loadConfig().port).toBe(5176);
  });

  it('uses PORT from .env when PORT is not already in the environment', () => {
    fs.writeFileSync(path.join(tmpDir, '.env'), 'PORT=8099\n', 'utf8');
    expect(loadConfig().port).toBe(8099);
  });

  it('keeps an existing PORT env var over .env', () => {
    fs.writeFileSync(path.join(tmpDir, '.env'), 'PORT=5175\n', 'utf8');
    process.env.PORT = '5176';
    expect(loadConfig().port).toBe(5176);
  });

  it('resolves relative YOTSUBA_DATA_DIR to an absolute path', () => {
    process.env.YOTSUBA_DATA_DIR = path.join('relative', 'data');
    expect(loadConfig().dataDir).toBe(path.resolve(process.cwd(), 'relative', 'data'));
  });
});
