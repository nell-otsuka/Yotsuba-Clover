import { useEffect, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { ArtworkType, RemoteArtworkOption } from '../api/libraryApi';

interface ArtworkOptionsTarget {
  canEdit: boolean;
  jellyfinId?: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  tab: ArtworkType;
  query: string;
}

interface ArtworkApplyTarget {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  jellyfinId?: string;
  type: ArtworkType;
}

function fetchArtworkOptions(target: Omit<ArtworkOptionsTarget, 'canEdit'>) {
  if (target.query) {
    return libraryApi.searchArtwork(target.query, target.tab);
  }
  if (target.jellyfinId) {
    return libraryApi.getRemoteImages(target.jellyfinId, target.tab);
  }
  return libraryApi.getTmdbRemoteImages(
    target.mediaType,
    target.tmdbId,
    target.tab,
    target.title
  );
}

/** Applies a chosen remote artwork URL to a library or TMDB item. */
export function applyRemoteArtwork(
  target: ArtworkApplyTarget,
  imageUrl: string,
  providerName?: string
) {
  return libraryApi.applyArtwork({ ...target, imageUrl, providerName });
}

/** Applies a user-uploaded artwork data URL to a library or TMDB item. */
export function applyUploadedArtwork(target: ArtworkApplyTarget, dataUrl: string) {
  return libraryApi.applyArtwork({ ...target, dataUrl });
}

/** Loads remote artwork choices and tracks provider and language filters. */
export function useArtworkOptions(target: ArtworkOptionsTarget) {
  const { canEdit, jellyfinId, mediaType, tmdbId, title, tab, query } = target;
  const [images, setImages] = useState<RemoteArtworkOption[]>([]);
  const [providers, setProviders] = useState<string[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('All');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canEdit) {
      setLoading(false);
      setImages([]);
      setProviders([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedProvider('All');
    setSelectedLanguage('all');
    void fetchArtworkOptions({ jellyfinId, mediaType, tmdbId, title, tab, query })
      .then((res) => {
        if (cancelled) return;
        setImages(res.images);
        setProviders(res.providers);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setImages([]);
        setProviders([]);
        setError(err instanceof Error ? err.message : 'Could not load artwork options');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit, jellyfinId, mediaType, tmdbId, title, tab, query]);

  return {
    images,
    providers,
    selectedProvider,
    setSelectedProvider,
    selectedLanguage,
    setSelectedLanguage,
    loading,
    error,
    setError,
  };
}
