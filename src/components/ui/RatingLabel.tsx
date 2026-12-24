import { Star } from 'lucide-react';

interface RatingLabelProps {
  rating: number;
  /** Only known for scores from TMDB. */
  votes?: number;
  /** Names the source beside the score, where there is room. */
  showSource?: boolean;
  className?: string;
}

export function RatingLabel({ rating, votes, showSource, className = '' }: RatingLabelProps) {
  return (
    <span
      title={votes ? `TMDB, ${votes.toLocaleString('en-US')} votes` : undefined}
      className={`inline-flex shrink-0 items-center gap-[0.3em] ${className}`}
    >
      <Star className="h-[1em] w-[1em] fill-current" />
      {rating.toFixed(1)}
      {showSource && votes ? <span className="font-normal text-zinc-400">TMDB</span> : null}
    </span>
  );
}
