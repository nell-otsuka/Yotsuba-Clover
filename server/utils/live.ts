/** A value that an admin can change while the server runs, or a fixed one. */
export type Live<T extends string | object> = T | (() => T);

export function readLive<T extends string | object>(value: Live<T>): T {
  return typeof value === 'function' ? (value as () => T)() : value;
}
