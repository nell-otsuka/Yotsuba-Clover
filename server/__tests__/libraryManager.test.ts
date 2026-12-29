import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LibraryManager } from '../services/libraryManager.js';
import { listCollections } from '../services/collections.js';
import { ServerSettingsStore } from '../store/serverSettingsStore.js';

type Query = Record<string, string>;
interface Body {
  Name: string;
  PathInfo: { Path: string };
  LibraryOptions: { PathInfos: { Path: string }[]; EnableTrickplay?: boolean };
}
interface Folder {
  Name: string;
  ItemId?: string;
  CollectionType?: string;
  Locations: string[];
  LibraryOptions?: object;
}

/** Behaves like Jellyfin: the id of a library comes from its name, and is known a bit later. */
class FakeJellyfin {
  folders: Folder[] = [
    {
      Name: 'Shows',
      ItemId: 'id-Shows',
      CollectionType: 'tvshows',
      Locations: ['/media/tv'],
      LibraryOptions: { EnableTrickplay: true, PathInfos: [{ Path: '/media/tv' }] },
    },
    { Name: 'Songs', ItemId: 'id-Songs', CollectionType: 'music', Locations: ['/media/music'] },
  ];
  drives = [{ Name: '/', Path: '/' }];
  gone = new Set<string>();
  moved: string[] = [];
  scans = 0;

  async callLibraries<T>(
    _token: string,
    method: string,
    url: string,
    query: Query = {},
    body?: unknown
  ): Promise<T> {
    return this.answer(`${method} ${url}`, query, body as Body) as T;
  }
  private answer(call: string, query: Query, body: Body): unknown {
    const named = this.folders.find((f) => f.Name === (query.name ?? body?.Name));
    switch (call) {
      case 'GET /Library/VirtualFolders': {
        const shown = this.folders.map((f) => ({ ...f }));
        for (const f of this.folders) f.ItemId ??= `id-${f.Name}`;
        return shown;
      }
      case 'POST /Library/VirtualFolders':
        return void this.folders.push({
          Name: query.name,
          CollectionType: query.collectionType,
          Locations: body.LibraryOptions.PathInfos.map((p) => p.Path),
          LibraryOptions: body.LibraryOptions,
        });
      case 'DELETE /Library/VirtualFolders':
        return void (this.folders = this.folders.filter((f) => f !== named));
      case 'POST /Library/VirtualFolders/Name':
        return void Object.assign(named!, { Name: query.newName, ItemId: undefined });
      case 'POST /Library/VirtualFolders/Paths':
        return void named!.Locations.push(body.PathInfo.Path);
      case 'DELETE /Library/VirtualFolders/Paths':
        return void (named!.Locations = named!.Locations.filter((l) => l !== query.path));
      case 'GET /Environment/Drives':
        return this.drives;
      case 'GET /Environment/ParentPath':
        return query.path === '/media' ? '/' : null;
      default:
        return ['proc', 'media', '.git', 'srv'].map((n) => ({
          Name: n,
          Path: query.path === '/' ? `/${n}` : `${query.path}/${n}`,
        }));
    }
  }
  async refreshLibrary() {
    this.scans += 1;
  }
  async moveLibraryAccess(_token: string, from: string, to: string) {
    this.moved.push(`${from} ${to}`);
  }
  setLibraryGone(id: string, isGone: boolean) {
    if (isGone) this.gone.add(id);
    else this.gone.delete(id);
  }
}

describe('LibraryManager', () => {
  let dir: string;
  let settings: ServerSettingsStore;
  let jellyfin: FakeJellyfin;
  let manager: LibraryManager;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libraries-'));
    settings = new ServerSettingsStore(dir);
    jellyfin = new FakeJellyfin();
    manager = new LibraryManager(jellyfin, settings, 0);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const make = (name: string, folder: string) =>
    manager.create('t', { name, type: 'tv', use: 'anime', folders: [folder] });

  it('lists only movie and series libraries, with their folders', async () => {
    expect(await manager.list('t')).toEqual([
      { id: 'id-Shows', name: 'Shows', type: 'tv', use: 'normal', folders: ['/media/tv'] },
    ]);
  });

  it('makes a library that works like the others of its kind', async () => {
    expect(await make(' Cartoons ', '/media/cartoons')).toBe('id-Cartoons');
    expect(jellyfin.folders.at(-1)?.LibraryOptions).toEqual({
      EnableTrickplay: true,
      PathInfos: [{ Path: '/media/cartoons' }],
    });
    expect((await manager.list('t'))[0]).toMatchObject({ name: 'Cartoons', use: 'anime' });
  });

  it('refuses a name or a folder that is taken', async () => {
    await expect(make('shows', '/media/new')).rejects.toThrow('already is a library');
    await expect(make('New', '/media/tv/')).rejects.toThrow('tv is already in Shows');
    await expect(make('A/B', '/media/new')).rejects.toThrow('A name cannot have');
    expect(jellyfin.folders).toHaveLength(2);
  });

  it('keeps what was chosen for a library when its new name gives it a new id', async () => {
    const [page] = listCollections(null, ['tv'], 'u');
    settings.update({
      libraries: { 'id-Shows': 'anime' },
      collections: [{ ...page, libraries: ['id-Shows'] }],
    });
    await manager.update('t', 'id-Shows', {
      name: 'Series',
      use: 'anime',
      folders: ['/media/tv', '/media/b'],
    });
    expect(settings.get().libraries).toEqual({ 'id-Series': 'anime' });
    expect(settings.get().collections?.[0].libraries).toEqual(['id-Series']);
    expect(jellyfin.moved).toEqual(['id-Shows id-Series']);
    expect(jellyfin.gone).toEqual(new Set(['id-Shows']));
    expect((await manager.list('t'))[0].folders).toEqual(['/media/tv', '/media/b']);
  });

  it('renames and removes the page of a library together with it', async () => {
    const [page] = listCollections(null, ['tv'], 'u');
    const own = { ...page, id: 'shows', name: 'Shows', libraries: ['id-Shows'] };
    settings.update({ collections: [page, own, { ...own, id: 'mine', name: 'Mine' }] });
    const names = () => settings.get().collections?.map(({ name }) => name);
    await manager.update('t', 'id-Shows', {
      name: 'Series',
      use: 'normal',
      folders: ['/media/tv'],
    });
    expect(names()).toEqual([page.name, 'Series', 'Mine']);
    await manager.remove('t', 'id-Series');
    expect(names()).toEqual([page.name]);
  });

  it('gives everyone the usual pages back when the last page for everyone goes, and keeps private ones', async () => {
    const [page] = listCollections(null, ['tv'], 'u');
    const own = { ...page, id: 'shows', name: 'Shows', libraries: ['id-Shows'], shownTo: null };
    settings.update({ collections: [own] });
    await manager.remove('t', 'id-Shows');
    expect(settings.get().collections).toBeNull();

    await make('Shows', '/media/tv');
    const privatePage = { ...page, id: 'priv', name: 'Private', libraries: ['other'], shownTo: ['u'] };
    settings.update({ collections: [own, privatePage] });
    await manager.remove('t', 'id-Shows');
    const pages = settings.get().collections;
    expect(listCollections(pages, [], 'u').map(({ name }) => name)).toEqual(['Anime', 'Movies', 'TV Shows', 'Private']);
    expect(listCollections(pages, [], 'they').map(({ name }) => name)).not.toContain('Private');
  });

  it('only scans when folders changed', async () => {
    await manager.update('t', 'id-Shows', { name: 'Shows', use: 'normal', folders: ['/media/tv'] });
    expect(jellyfin.scans).toBe(0);
    await manager.update('t', 'id-Shows', { name: 'Shows', use: 'normal', folders: ['/media/b'] });
    expect(jellyfin.scans).toBe(1);
  });

  it('hides a removed library at once, until one with the same name is made', async () => {
    await manager.remove('t', 'id-Shows');
    expect(jellyfin.gone.has('id-Shows')).toBe(true);
    await make('Shows', '/media/tv');
    expect(jellyfin.gone.has('id-Shows')).toBe(false);
  });

  it('shows folders without the ones of the system', async () => {
    expect(await manager.browse('t', '')).toEqual({
      path: '/',
      parent: null,
      folders: [
        { name: 'media', path: '/media' },
        { name: 'srv', path: '/srv' },
      ],
    });
    expect((await manager.browse('t', '/media')).parent).toBe('/');
    jellyfin.drives = [{ Name: 'D:\\', Path: 'D:\\' }];
    expect(await manager.browse('t', '')).toEqual({
      path: '',
      parent: null,
      folders: [{ name: 'D:\\', path: 'D:\\' }],
    });
    expect((await manager.browse('t', 'D:\\')).parent).toBe('');
  });
});
