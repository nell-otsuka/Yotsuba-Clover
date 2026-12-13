import fs from 'node:fs';
import path from 'node:path';

/** The version in package.json, which sits one folder above both server/ and dist-server/. */
export const APP_VERSION: string = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '..', 'package.json'), 'utf8')
).version;
