import type { ChangeEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { ArtworkType, RemoteArtworkOption } from '../api/libraryApi';
import type { MediaItem } from '../types';
import { errorText } from '../utils/apiError';
import { mediaTypeOf } from '../utils/format';
import { readFileAsDataUrl } from '../utils/readFile';
import { useIsOpen } from './useIsOpen';

const SEARCH_DELAY_MS = 500;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const UPLOAD_RULE = 'Use a PNG, JPEG or WebP image under 6 MB';

const LANGUAGE_LABELS: Record<string, string> = {
  '': 'No Text',
  en: 'English',
  ja: 'Japanese',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  ko: 'Korean',
  zh: 'Chinese',
  ru: 'Russian',
};

export function labelForArtworkLanguage(code: string): string {
  const norm = code.trim().toLowerCase();
  return LANGUAGE_LABELS[norm] || norm.toUpperCase();
}

export interface ArtworkUpdatedPayload {
  poster: string;
  backdrop: string;
  artworkBytes?: number;
}

interface UseArtworkPickerArgs {
  item: MediaItem;
  onApplied: (item: MediaItem, updated: ArtworkUpdatedPayload) => void;
  onFailed: (item: MediaItem, reason: string) => void;
}

function validateImageFile(file: File): string | null {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return UPLOAD_RULE;
  if (file.size > MAX_UPLOAD_BYTES) return UPLOAD_RULE;
  return null;
}

function listArtworkLanguages(images: RemoteArtworkOption[]): string[] {
  const set = new Set<string>();
  for (const { language } of images) {
    if (language !== undefined) set.add(language);
  }
  return Array.from(set).sort((a, b) => {
    if (a === '') return -1;
    if (b === '') return 1;
    if (a === 'en') return -1;
    if (b === 'en') return 1;
    return labelForArtworkLanguage(a).localeCompare(labelForArtworkLanguage(b));
  });
}

function filterArtworkImages(
  images: RemoteArtworkOption[],
  provider: string,
  language: string
): RemoteArtworkOption[] {
  return images.filter(
    (img) =>
      (provider === 'All' || img.provider === provider) &&
      (language === 'all' || img.language === language)
  );
}

interface ArtworkOptionsTarget {
  canEdit: boolean;
  jellyfinId?: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  tab: ArtworkType;
  query: string;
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

/** Loads remote artwork choices and tracks provider and language filters. */
function useArtworkOptions(target: ArtworkOptionsTarget) {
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
        setError(errorText(err, 'Could not load artwork options'));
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

/** Manages tabs, search debounce, filters, remote selection, and uploads for ArtworkPickerModal. */
export function useArtworkPicker({ item, onApplied, onFailed }: UseArtworkPickerArgs) {
  const isOpen = useIsOpen();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<ArtworkType>('Primary');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [applyingUrl, setApplyingUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const jellyfinId = item.jellyfinId;
  const mediaType = mediaTypeOf(item.format);
  const canEdit = Boolean(jellyfinId) || item.tmdbId > 0;
  const options = useArtworkOptions({ canEdit, jellyfinId, mediaType, tmdbId: item.tmdbId, title: item.title, tab, query });
  const target = { tmdbId: item.tmdbId, entryId: item.entryId, mediaType, jellyfinId, type: tab };

  const fail = (err: unknown, fallback: string) => {
    const reason = errorText(err, fallback);
    if (isOpen.current) options.setError(reason);
    else onFailed(item, reason);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchText.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const languages = useMemo(() => listArtworkLanguages(options.images), [options.images]);
  const filtered = useMemo(
    () => filterArtworkImages(options.images, options.selectedProvider, options.selectedLanguage),
    [options.images, options.selectedProvider, options.selectedLanguage]
  );

  const applyRemote = async (img: RemoteArtworkOption) => {
    if (!canEdit || applyingUrl || uploading) return;
    setApplyingUrl(img.url);
    options.setError(null);
    try {
      const choice = { ...target, imageUrl: img.url, providerName: img.provider };
      onApplied(item, await libraryApi.applyArtwork(choice));
    } catch (err) {
      fail(err, 'Could not apply artwork');
    } finally {
      setApplyingUrl(null);
    }
  };

  const upload = async (file: File) => {
    const problem = validateImageFile(file);
    options.setError(problem);
    if (problem) return;
    setUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file).catch(() =>
        Promise.reject(new Error('Could not read the selected image'))
      );
      onApplied(item, await libraryApi.applyArtwork({ ...target, dataUrl }));
    } catch (err) {
      fail(err, 'Could not upload artwork');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEdit || applyingUrl || uploading) return;
    void upload(file);
  };

  return {
    tab, setTab, searchText, setSearchText,
    clearSearch: () => { setSearchText(''); setQuery(''); },
    applyingUrl, uploading, fileInputRef, languages, filtered,
    resetFilters: () => { options.setSelectedProvider('All'); options.setSelectedLanguage('all'); },
    applyRemote, handleFileChange,
    ...options,
  };
}
