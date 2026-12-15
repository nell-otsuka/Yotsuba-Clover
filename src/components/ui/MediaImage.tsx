import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  buildRetryImageUrl,
  canRetryImageUrl,
  IMAGE_RETRY_DELAYS_MS,
} from '../../utils/mediaImage';

interface MediaImageProps {
  src?: string | null;
  /** Classes applied to the outer container (size, rounding, positioning). */
  className?: string;
  /** Classes applied to the inner <img> (object-fit, hover scale, opacity tweaks). */
  imgClassName?: string;
  loading?: 'lazy' | 'eager';
  /** Show an animated pulse skeleton while loading or when src is empty. */
  skeleton?: boolean;
  /** Shown when src is empty or failed to load (instead of an empty dark box). */
  fallback?: ReactNode;
}

/**
 * Single canonical image component for all media art (posters, backdrops, stills, thumbnails).
 * Never displays broken alt text or broken-image icons; renders a clean skeleton until loaded
 * and retries transient server-proxied Jellyfin images while metadata scans finish.
 */
export function MediaImage({
  src,
  className = 'h-full w-full',
  imgClassName = 'h-full w-full object-cover',
  loading,
  skeleton = true,
  fallback,
}: MediaImageProps) {
  const cleanSrc = src?.trim() || '';
  const [state, setState] = useState<{
    src: string;
    attempt: number;
    status: 'loading' | 'loaded' | 'failed';
  }>({
    src: cleanSrc,
    attempt: 0,
    status: cleanSrc ? 'loading' : 'failed',
  });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  if (state.src !== cleanSrc) {
    setState({
      src: cleanSrc,
      attempt: 0,
      status: cleanSrc ? 'loading' : 'failed',
    });
  }

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    };
  }, [cleanSrc]);

  const checkCached = useCallback((el: HTMLImageElement | null) => {
    imgRef.current = el;
    if (el && el.complete && el.naturalWidth > 0) {
      setState((prev) => (prev.status === 'loaded' ? prev : { ...prev, status: 'loaded' }));
    }
  }, []);

  const handleLoad = () => {
    setState((prev) => (prev.status === 'loaded' ? prev : { ...prev, status: 'loaded' }));
  };

  const handleError = () => {
    if (canRetryImageUrl(cleanSrc) && state.attempt < IMAGE_RETRY_DELAYS_MS.length) {
      const nextAttempt = state.attempt + 1;
      const delay = IMAGE_RETRY_DELAYS_MS[state.attempt];
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        setState((prev) =>
          prev.src === cleanSrc ? { ...prev, attempt: nextAttempt, status: 'loading' } : prev
        );
      }, delay);
      return;
    }
    setState((prev) => (prev.src === cleanSrc ? { ...prev, status: 'failed' } : prev));
  };

  const resolvedSrc = cleanSrc ? buildRetryImageUrl(cleanSrc, state.attempt) : '';
  const showFallback = Boolean(fallback) && (!cleanSrc || state.status === 'failed');
  const showSkeleton = skeleton && !showFallback && (!cleanSrc || state.status === 'loading');
  const hasPosition = /\b(absolute|fixed|sticky|relative)\b/.test(className);
  const hasBg = /\bbg-/.test(className);
  const hasTransition = /\btransition(?:-[\w[\],]+)?\b/.test(imgClassName);
  const outerClass = [
    hasPosition ? '' : 'relative',
    'block overflow-hidden',
    hasBg ? '' : 'bg-zinc-900',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const innerClass = [imgClassName, hasTransition ? '' : 'transition-opacity duration-200']
    .filter(Boolean)
    .join(' ');

  return (
    <span className={outerClass}>
      {showSkeleton && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 animate-pulse bg-white/[0.06]"
        />
      )}
      {showFallback && fallback}
      {resolvedSrc && state.status !== 'failed' && (
        <img
          ref={checkCached}
          src={resolvedSrc}
          alt=""
          loading={loading}
          onLoad={handleLoad}
          onError={handleError}
          style={state.status === 'loaded' ? undefined : { opacity: 0 }}
          className={innerClass}
        />
      )}
    </span>
  );
}
