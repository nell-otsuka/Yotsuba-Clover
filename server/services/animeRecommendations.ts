import { TitleAnswers } from '../utils/titleAnswers.js';
import { askAniList } from './anilistPublic.js';

interface RecommendationNode {
  recommendations: {
    nodes: { rating: number; mediaRecommendation: { id: number; isAdult: boolean } | null }[];
  };
}

const TTL_MS = 24 * 60 * 60_000;
const MAX_ENTRIES = 20;
const QUERY = `query ($ids: [Int]) {
  Page(perPage: 1) {
    media(id_in: $ids, type: ANIME) {
      recommendations(sort: RATING_DESC, perPage: 25) {
        nodes { rating mediaRecommendation { id isAdult } }
      }
    }
  }
}`;

/** What people on AniList recommend to someone who liked an entry, most votes first. */
export class AnimeRecommendations {
  private readonly answers = new TitleAnswers<number[]>(TTL_MS);

  list = (id: number): Promise<number[]> =>
    this.answers.get(String(id), async () => {
      const { media } = await askAniList<RecommendationNode>(QUERY, { ids: [id] });
      return media
        .flatMap(({ recommendations }) => recommendations.nodes)
        .flatMap(({ rating, mediaRecommendation: other }) =>
          other && !other.isAdult && rating > 0 ? [other.id] : []
        )
        .slice(0, MAX_ENTRIES);
    });
}
