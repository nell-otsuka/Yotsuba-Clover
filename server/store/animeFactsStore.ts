import path from 'node:path';
import { ANILIST_PAGE, askAniList } from '../services/anilistPublic.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

const DAY_MS = 24 * 60 * 60_000;
const WEEK_MS = 7 * DAY_MS;
const RETRY_MS = 5 * 60_000;

interface FuzzyDay {
  year: number | null;
  month: number | null;
  day: number | null;
}

interface FactsNode {
  id: number;
  format: string | null;
  status: string | null;
  episodes: number | null;
  duration: number | null;
  countryOfOrigin: string | null;
  averageScore: number | null;
  description: string | null;
  genres: string[] | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  startDate: FuzzyDay;
  endDate: FuzzyDay;
  coverImage: { extraLarge: string | null } | null;
  bannerImage: string | null;
  studios: { nodes: { name: string }[] } | null;
  relations: {
    edges: { relationType: string; node: { id: number; type: string; format: string | null; isAdult: boolean } }[];
  } | null;
}

export interface AnimeRelation {
  id: number;
  /** How AniList calls it, like `SEQUEL`. */
  type: string;
}

/** What AniList says about one entry. */
export interface AnimeFacts {
  id: number;
  title: string;
  romaji?: string;
  native?: string;
  format: string;
  status: string;
  /** Missing while nobody knows how many there will be. */
  episodes?: number;
  runtimeMin?: number;
  /** Two letters, like `JP`. */
  country?: string;
  /** Out of ten. */
  rating: number;
  overview: string;
  genres: string[];
  studios: string[];
  /** Only as much as is known: `2026`, `2026-04` or `2026-04-01`. */
  startDate: string;
  endDate: string;
  poster: string;
  backdrop: string;
  relations: AnimeRelation[];
  refreshedAt: string;
}

const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format status episodes duration countryOfOrigin averageScore description(asHtml: false) genres
      title { romaji english native } startDate { year month day } endDate { year month day }
      coverImage { extraLarge } bannerImage studios(isMain: true) { nodes { name } }
      relations { edges { relationType(version: 2) node { id type format isAdult } } }
    }
  }
}`;

function toDay({ year, month, day }: FuzzyDay): string {
  if (!year) return '';
  const parts = [month, month && day].filter((part): part is number => Boolean(part));
  return [String(year), ...parts.map((part) => String(part).padStart(2, '0'))].join('-');
}

/** Descriptions have simple HTML in them, also when plain text is asked for. */
const toPlainText = (text: string) =>
  text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Without manga, music, adult titles and shared characters. */
const readRelations = ({ relations }: FactsNode): AnimeRelation[] =>
  (relations?.edges ?? [])
    .filter(
      ({ node, relationType }) =>
        node.type === 'ANIME' && node.format !== 'MUSIC' && !node.isAdult && relationType !== 'CHARACTER'
    )
    .map(({ relationType, node }) => ({ id: node.id, type: relationType }));

function readNamesAndPictures({ title, coverImage, bannerImage }: FactsNode) {
  const poster = coverImage?.extraLarge ?? '';
  return {
    title: title.english || title.romaji || title.native || 'Untitled',
    romaji: title.romaji ?? undefined,
    native: title.native ?? undefined,
    poster,
    backdrop: bannerImage || poster,
  };
}

function readFacts(node: FactsNode): AnimeFacts {
  return {
    id: node.id,
    ...readNamesAndPictures(node),
    format: node.format ?? '',
    status: node.status ?? '',
    episodes: node.episodes ?? undefined,
    runtimeMin: node.duration ?? undefined,
    country: node.countryOfOrigin ?? undefined,
    rating: (node.averageScore ?? 0) / 10,
    overview: toPlainText(node.description ?? ''),
    genres: node.genres ?? [],
    studios: node.studios?.nodes.map(({ name }) => name) ?? [],
    startDate: toDay(node.startDate),
    endDate: toDay(node.endDate),
    relations: readRelations(node),
    refreshedAt: new Date().toISOString(),
  };
}

/** A finished anime hardly changes, one that airs or is still to come does. */
function isStale(facts: AnimeFacts | undefined): boolean {
  if (!facts) return true;
  const keptMs = facts.status === 'FINISHED' || facts.status === 'CANCELLED' ? WEEK_MS : DAY_MS;
  return !(Date.now() - Date.parse(facts.refreshedAt) < keptMs);
}

/** Keeps what AniList says about entries, for everyone on this server. */
export class AnimeFactsStore {
  private readonly filePath: string;
  private readonly facts: Map<number, AnimeFacts>;
  private readonly running = new Map<number, Promise<void>>();
  private readonly retryAt = new Map<number, number>();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'anime-facts.json');
    const saved = (readJsonFile(this.filePath) ?? {}) as Record<string, AnimeFacts>;
    this.facts = new Map(Object.entries(saved).map(([id, facts]) => [Number(id), facts]));
  }

  get(id: number): AnimeFacts | undefined {
    return this.facts.get(id);
  }

  /** Loads what is missing or old. What is known stays when AniList does not answer. */
  async refresh(ids: Iterable<number>): Promise<void> {
    const now = Date.now();
    const wanted = [...new Set(ids)];
    const due = wanted.filter(
      (id) => !this.running.has(id) && (this.retryAt.get(id) ?? 0) <= now && isStale(this.facts.get(id))
    );
    for (let i = 0; i < due.length; i += ANILIST_PAGE) {
      const page = due.slice(i, i + ANILIST_PAGE);
      const work = this.load(page).finally(() => page.forEach((id) => this.running.delete(id)));
      for (const id of page) this.running.set(id, work);
    }
    await Promise.all(new Set(wanted.flatMap((id) => this.running.get(id) ?? [])));
  }

  private async load(ids: number[]): Promise<void> {
    try {
      const { media } = await askAniList<FactsNode>(QUERY, { ids });
      for (const node of media) this.facts.set(node.id, readFacts(node));
      // An entry that is gone is not asked for again and again
      const found = new Set(media.map(({ id }) => id));
      for (const id of ids) if (!found.has(id)) this.retryAt.set(id, Date.now() + DAY_MS);
      writeJsonFile(this.filePath, Object.fromEntries(this.facts));
    } catch (err) {
      for (const id of ids) this.retryAt.set(id, Date.now() + RETRY_MS);
      console.warn('[anime facts]', err instanceof Error ? err.message : err);
    }
  }
}
