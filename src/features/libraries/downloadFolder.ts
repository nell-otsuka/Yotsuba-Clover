const plain = (path: string) => path.replace(/[\\/]+$/, '');

/** The folder of Sonarr or Radarr that is one of these too, so downloads land there. Blank if none. */
export function findDownloadFolder(known: string[] | undefined, folders: string[]): string {
  return known?.find((path) => folders.some((folder) => plain(folder) === plain(path))) ?? '';
}
