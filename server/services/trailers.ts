export interface RelatedVideo {
  site?: string;
  key?: string;
  name?: string;
  type?: string;
}

export interface TrailerDto {
  /** The id of the video on YouTube. */
  key: string;
  name: string;
}

const MAX_TRAILERS = 12;
const YOUTUBE_KEY = /^[\w-]{11}$/;

/** Every trailer of a title: real trailers before teasers, and dubs after the original language. */
export function listTrailers(videos: RelatedVideo[] = []): TrailerDto[] {
  const rank = ({ name = '', type }: RelatedVideo) =>
    (type === 'Trailer' ? 0 : 2) + (/\bdub(?:bed)?\b/i.test(name) ? 1 : 0);
  const seen = new Set<string>();
  return videos
    .filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
    .sort((a, b) => rank(a) - rank(b))
    .flatMap(({ key = '', name, type = '' }) =>
      YOUTUBE_KEY.test(key) && !seen.has(key) && seen.add(key)
        ? [{ key, name: name?.trim() || type }]
        : []
    )
    .slice(0, MAX_TRAILERS);
}
