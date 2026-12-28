import type { ServerSettingsStore } from '../store/serverSettingsStore.js';
import { sleep } from '../utils/sleep.js';
import type { Collection } from './collections.js';
import { JellyfinClient, JellyfinError } from './jellyfinClient.js';
import { LibraryUse, MediaLibrary, readLibraries } from './mediaLibraries.js';

export interface ManagedLibrary extends MediaLibrary {
  /** As Jellyfin sees them. */
  folders: string[];
}

export interface FolderListing {
  /** Blank for the list of drives. */
  path: string;
  /** One level up, or null at the top. */
  parent: string | null;
  folders: { name: string; path: string }[];
}

interface VirtualFolder {
  Name: string;
  /** Missing for a moment after a library was made or renamed. */
  ItemId?: string;
  CollectionType?: string;
  Locations?: string[];
  LibraryOptions?: Record<string, unknown>;
}

interface DirectoryEntry {
  Name: string;
  Path: string;
}

const TYPES: Record<MediaLibrary['type'], string> = {
  movies: 'movies',
  tv: 'tvshows',
  mixed: 'mixed',
};
const MAX_NAME = 60;
/** What Jellyfin cannot keep in the name of a library. */
const BAD_NAME = /[\\/:*?"<>|]/;
/** Folders of the system itself, which never hold media. */
const SYSTEM_FOLDERS =
  /^\/(bin|boot|cache|config|dev|etc|jellyfin|lib\d*|proc|root|run|sbin|sys|tmp|usr|var)$/;
const HIDDEN_NAMES = /^([.$@#]|System Volume Information$|Recovery$)/;

const trimPath = (path: string) => path.replace(/(?<=[^\\/:])[\\/]+$/, '');
const samePath = (a: string, b: string) => trimPath(a) === trimPath(b);
const nameOf = (path: string) => trimPath(path).split(/[\\/]/).pop() || path;

/** A page with nothing but this library, which makes no sense without it. */
const isPageOf = ({ libraries, added }: Collection, id: string) =>
  libraries.length === 1 && libraries[0] === id && added.length === 0;

/** Makes and changes the libraries of Jellyfin. Never touches a file. */
export class LibraryManager {
  constructor(
    private readonly jellyfin: Pick<
      JellyfinClient,
      'callLibraries' | 'refreshLibrary' | 'moveLibraryAccess' | 'setLibraryGone'
    >,
    private readonly settings: ServerSettingsStore,
    private readonly waitMs = 500
  ) {}

  private read(token: string): Promise<VirtualFolder[]> {
    return this.jellyfin.callLibraries<VirtualFolder[]>(token, 'GET', '/Library/VirtualFolders');
  }

  /** The movie and series libraries, by name. */
  async list(token: string): Promise<ManagedLibrary[]> {
    const all = (await this.read(token)).filter((folder) => folder.ItemId);
    for (const { ItemId } of all) this.jellyfin.setLibraryGone(ItemId!, false);
    const libraries = readLibraries(
      all.map(({ Name, ItemId, CollectionType }) => ({
        Id: ItemId!,
        Name,
        CollectionType: CollectionType === 'mixed' ? undefined : CollectionType,
      })),
      this.settings.get().libraries
    );
    return libraries
      .map((library) => ({
        ...library,
        folders: all.find((folder) => folder.ItemId === library.id)?.Locations ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** What is inside a folder. Without one, where Jellyfin starts. */
  async browse(token: string, path: string): Promise<FolderListing> {
    const drives = path
      ? []
      : await this.jellyfin.callLibraries<DirectoryEntry[]>(token, 'GET', '/Environment/Drives');
    const shown = drives.some((drive) => drive.Path === '/') ? '/' : path;
    if (!shown) {
      return {
        path: '',
        parent: null,
        folders: drives.map((drive) => ({ name: drive.Name, path: drive.Path })),
      };
    }
    const [entries, parent] = await Promise.all([
      this.jellyfin
        .callLibraries<DirectoryEntry[]>(token, 'GET', '/Environment/DirectoryContents', {
          path: shown,
          includeDirectories: 'true',
        })
        .catch(() => {
          throw new Error('Jellyfin cannot open this folder');
        }),
      this.jellyfin
        .callLibraries<string | null>(token, 'GET', '/Environment/ParentPath', { path: shown })
        .catch(() => null),
    ]);
    return {
      path: shown,
      parent: shown === '/' ? null : (parent ?? ''),
      folders: entries
        .filter(({ Name, Path }) => !SYSTEM_FOLDERS.test(Path) && !HIDDEN_NAMES.test(Name))
        .map(({ Name, Path }) => ({ name: Name, path: Path }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    };
  }

  /** Returns the id of the new library. */
  async create(
    token: string,
    library: { name: string; type: MediaLibrary['type']; use: LibraryUse; folders: string[] }
  ): Promise<string> {
    const all = await this.read(token);
    const name = this.checkName(library.name, all);
    this.checkFolders(library.folders, all);
    const type = TYPES[library.type];
    // Works like the others of its kind, for example with the same preview pictures
    const alike = all.find((folder) => folder.CollectionType === type)?.LibraryOptions;
    await this.jellyfin.callLibraries(
      token,
      'POST',
      '/Library/VirtualFolders',
      { name, collectionType: type, refreshLibrary: 'true' },
      {
        LibraryOptions: {
          ...(alike ?? { EnableRealtimeMonitor: true }),
          PathInfos: library.folders.map((path) => ({ Path: path })),
        },
      }
    );
    const id = await this.waitForId(token, name);
    // Always said, since its name alone could make it anime
    this.setUse(id, library.use);
    return id;
  }

  async update(
    token: string,
    id: string,
    next: { name: string; use: LibraryUse; folders: string[] }
  ) {
    const all = await this.read(token);
    const library = this.find(all, id);
    const others = all.filter((folder) => folder !== library);
    const name = this.checkName(next.name, others);
    this.checkFolders(next.folders, others);
    const before = library.Locations ?? [];
    const added = next.folders.filter((path) => !before.some((old) => samePath(old, path)));
    const removed = before.filter((old) => !next.folders.some((path) => samePath(old, path)));

    // Before the name, whose new id takes it along
    this.setUse(id, next.use);
    // New folders first, so the library is never empty in between
    for (const path of added) {
      await this.jellyfin.callLibraries(
        token,
        'POST',
        '/Library/VirtualFolders/Paths',
        { refreshLibrary: 'false' },
        { Name: library.Name, PathInfo: { Path: path } }
      );
    }
    for (const path of removed) {
      await this.jellyfin.callLibraries(token, 'DELETE', '/Library/VirtualFolders/Paths', {
        name: library.Name,
        path,
        refreshLibrary: 'false',
      });
    }
    if (name !== library.Name) await this.rename(token, id, library.Name, name);
    else if (added.length > 0 || removed.length > 0) await this.jellyfin.refreshLibrary(token);
  }

  /** The files stay, and so does what was watched. */
  async remove(token: string, id: string) {
    const library = this.find(await this.read(token), id);
    await this.jellyfin.callLibraries(token, 'DELETE', '/Library/VirtualFolders', {
      name: library.Name,
      refreshLibrary: 'true',
    });
    this.jellyfin.setLibraryGone(id, true);
    const { collections } = this.settings.get();
    if (collections) {
      const left = collections.filter((collection) => !isPageOf(collection, id));
      if (left.length !== collections.length) {
        this.settings.update({ collections: left.some((c) => c.shownTo === null) ? left : null });
      }
    }
  }

  /** Jellyfin gives a renamed library a new id, so everything that knew the old one follows. */
  private async rename(token: string, id: string, from: string, to: string) {
    await this.jellyfin.callLibraries(token, 'POST', '/Library/VirtualFolders/Name', {
      name: from,
      newName: to,
      refreshLibrary: 'true',
    });
    const newId = await this.waitForId(token, to);
    if (newId === id) return;
    const { libraries, collections } = this.settings.get();
    const { [id]: use, ...rest } = libraries;
    this.settings.update({
      libraries: { ...rest, [newId]: use },
      collections:
        collections?.map((collection) => ({
          ...collection,
          name: isPageOf(collection, id) && collection.name === from ? to : collection.name,
          libraries: collection.libraries.map((entry) => (entry === id ? newId : entry)),
        })) ?? null,
    });
    this.jellyfin.setLibraryGone(id, true);
    await this.jellyfin.moveLibraryAccess(token, id, newId);
  }

  private setUse(id: string, use: LibraryUse) {
    this.settings.update({ libraries: { ...this.settings.get().libraries, [id]: use } });
  }

  /** While Jellyfin still looks for the titles of a new library. */
  async isScanning(token: string): Promise<boolean> {
    const tasks = await this.jellyfin.callLibraries<{ Key: string; State: string }[]>(
      token,
      'GET',
      '/ScheduledTasks'
    );
    return tasks.some(({ Key, State }) => Key === 'RefreshLibrary' && State !== 'Idle');
  }

  private async waitForId(token: string, name: string): Promise<string> {
    for (let i = 0; i < 40; i++) {
      const id = (await this.read(token)).find((folder) => folder.Name === name)?.ItemId;
      if (id) {
        // The same name gives the same id again
        this.jellyfin.setLibraryGone(id, false);
        return id;
      }
      await sleep(this.waitMs);
    }
    throw new Error('Jellyfin is still working on it. Look again in a minute');
  }

  private find(all: VirtualFolder[], id: string): VirtualFolder {
    const library = all.find((folder) => folder.ItemId === id);
    if (!library) throw new JellyfinError('This library is gone', 404);
    return library;
  }

  /** Jellyfin would quietly turn a name that exists into "Name2". */
  private checkName(typed: string, others: VirtualFolder[]): string {
    const name = typed.trim();
    if (!name || name.length > MAX_NAME) throw new Error('Enter a name');
    if (BAD_NAME.test(name)) throw new Error('A name cannot have \\ / : * ? " < > |');
    if (others.some((folder) => folder.Name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`There already is a library called ${name}`);
    }
    return name;
  }

  private checkFolders(folders: string[], others: VirtualFolder[]) {
    if (folders.length === 0) throw new Error('Add a folder');
    for (const path of folders) {
      const owner = others.find((folder) => folder.Locations?.some((l) => samePath(l, path)));
      if (owner) throw new Error(`${nameOf(path)} is already in ${owner.Name}`);
    }
  }
}
