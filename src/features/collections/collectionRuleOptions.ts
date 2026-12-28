export interface Option {
  value: string;
  label: string;
}

/** Everything the library has of something, plus what was chosen before. */
export function listOptions(
  found: (string | undefined)[],
  chosen: string[],
  nameOf = (value: string) => value
): Option[] {
  const values = new Set([...found, ...chosen].filter((value): value is string => Boolean(value)));
  return [...values]
    .map((value) => ({ value, label: nameOf(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export const listFolders = (folders: string[], chosen: string): Option[] => [
  { value: '', label: 'Automatic' },
  ...listOptions(folders, chosen ? [chosen] : []),
];
