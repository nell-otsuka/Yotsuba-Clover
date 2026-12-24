import { SavedRoom } from '../types';

/** Same as on the server. */
const MAX_SAVED_ROOMS = 20;
const DEFAULT_PORT = '8999';

function serverKey(server: string): string {
  const address = server.trim().toLowerCase();
  return /:\d+$/.test(address) ? address : `${address}:${DEFAULT_PORT}`;
}

/** Syncplay room names tell capitals apart, server addresses do not. */
export function isSameRoom(
  a: Pick<SavedRoom, 'name' | 'server'>,
  b: Pick<SavedRoom, 'name' | 'server'>
): boolean {
  return a.name.trim() === b.name.trim() && serverKey(a.server) === serverKey(b.server);
}

/** Saves a room at the top of the list, or removes it when it is there already. */
export function toggleSavedRoom(rooms: SavedRoom[], room: SavedRoom): SavedRoom[] {
  const others = rooms.filter((r) => !isSameRoom(r, room));
  if (others.length < rooms.length) return others;
  return [room, ...others].slice(0, MAX_SAVED_ROOMS);
}
