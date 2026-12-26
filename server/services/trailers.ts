export interface RelatedVideo {
  site?: string;
  key?: string;
  name?: string;
  type?: string;
}

/** A few to fall back on, since some may only be watched on YouTube itself. */
const MAX_TRAILERS = 4;
const YOUTUBE_KEY = /^[\w-]{11}$/;

/** YouTube keys of the trailers, best first: real trailers before teasers, dubs last. */
export function pickTrailers(videos: RelatedVideo[] = []): string[] {
  const rank = ({ name = '', type }: RelatedVideo) =>
    (type === 'Trailer' ? 0 : 4) +
    (/\bdub(?:bed)?\b/i.test(name) ? 2 : 0) +
    (/\bofficial\b/i.test(name) ? 0 : 1);
  const keys = videos
    .filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
    .sort((a, b) => rank(a) - rank(b))
    .flatMap((v) => (v.key && YOUTUBE_KEY.test(v.key) ? [v.key] : []));
  return [...new Set(keys)].slice(0, MAX_TRAILERS);
}
