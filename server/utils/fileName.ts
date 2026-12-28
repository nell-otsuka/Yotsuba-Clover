import path from 'node:path';

/** The name of a file on another computer, which can write its paths the Windows or the Linux way. */
export function fileNameOf(filePath: string): string {
  return path.posix.basename(filePath.replaceAll('\\', '/'));
}
