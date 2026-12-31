import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';

/** One question to AniList each. The longest series need a few, since many entries are found at once. */
const MAX_STEPS = 10;
const MAX_ENTRIES = 150;
/** Not those that only share characters, or tell the story another way. */
const SAME_STORY = new Set(['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'COMPILATION', 'CONTAINS', 'SUMMARY']);

/** Every season, movie and special of one series. AniList only links those next to each other. */
export class AnimeFamily {
  constructor(
    private readonly deps: {
      ids: Pick<AnimeIds, 'load' | 'listEntries'>;
      links: Pick<AnimeLinks, 'get' | 'listOwn'>;
      facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
    }
  ) {}

  /** With the entry itself. */
  async find(id: number): Promise<number[]> {
    const { ids, links, facts } = this.deps;
    await ids.load();
    const found = new Set<number>();
    let next = [id];
    for (let step = 0; step < MAX_STEPS && next.length > 0 && found.size < MAX_ENTRIES; step += 1) {
      // The others of the same title are known without asking
      const keys = new Set(next.flatMap((entry) => links.get(entry)?.key ?? []));
      const beside = [...keys].flatMap((key) => [...ids.listEntries(key), ...links.listOwn(key)]);
      const fresh = [...new Set([...next, ...beside])].filter((entry) => !found.has(entry));
      fresh.forEach((entry) => found.add(entry));
      await facts.refresh(fresh);
      next = fresh
        .flatMap((entry) => facts.get(entry)?.relations ?? [])
        .filter(({ id: other, type }) => SAME_STORY.has(type) && !found.has(other))
        .map(({ id: other }) => other);
    }
    return [...found];
  }
}
