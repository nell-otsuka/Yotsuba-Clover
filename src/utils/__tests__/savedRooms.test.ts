import { describe, expect, it } from 'vitest';
import { isSameRoom, toggleSavedRoom } from '../savedRooms';

const movie = { name: 'Movie Night', server: 'sync.example.com:8999' };
const anime = { name: 'Anime Night', server: 'sync.example.com:8999' };

describe('saved rooms', () => {
  it('adds a new room at the top and removes one that is saved', () => {
    expect(toggleSavedRoom([movie], anime)).toEqual([anime, movie]);
    expect(toggleSavedRoom([anime, movie], movie)).toEqual([anime]);
  });

  it('treats a missing default port and capitals in the address as the same room', () => {
    expect(isSameRoom(movie, { name: 'Movie Night', server: 'Sync.Example.com' })).toBe(true);
    expect(isSameRoom(movie, { name: 'Movie Night', server: 'sync.example.com:8998' })).toBe(false);
    expect(isSameRoom(movie, { name: 'movie night', server: movie.server })).toBe(false);
  });

  it('keeps the newest twenty', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...movie, name: `Room ${i}` }));
    const next = toggleSavedRoom(many, anime);
    expect(next).toHaveLength(20);
    expect(next[0]).toEqual(anime);
  });
});
