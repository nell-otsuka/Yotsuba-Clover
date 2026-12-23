/** Jellyfin accepts user ids with or without dashes and in any case. */
export function normalizeUserId(id: string): string {
  return id.replace(/-/g, '').toLowerCase();
}
