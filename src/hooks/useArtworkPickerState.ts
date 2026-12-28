import type { ChangeEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArtworkType, RemoteArtworkOption } from '../api/libraryApi';
import type { MediaItem } from '../types';
import { isMovieFormat } from '../utils/format';
import {
  applyRemoteArtwork,
  applyUploadedArtwork,
  useArtworkOptions,
} from './useArtworkPicker';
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

interface UseArtworkPickerStateArgs {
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

interface UploadArtworkArgs {
  file: File;
  target: { tmdbId: number; mediaType: 'movie' | 'tv'; jellyfinId?: string; type: ArtworkType };
  setUploading: (busy: boolean) => void;
  setError: (err: string | null) => void;
  onSuccess: (updated: ArtworkUpdatedPayload) => void;
  onFail: (err: unknown, fallback: string) => void;
}

function readAndUploadArtwork({ file, target, setUploading, setError, onSuccess, onFail }: UploadArtworkArgs) {
  const problem = validateImageFile(file);
  if (problem) {
    setError(problem);
    return;
  }
  setUploading(true);
  setError(null);
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      onSuccess(await applyUploadedArtwork(target, dataUrl));
    } catch (err) {
      onFail(err, 'Could not upload artwork');
    } finally {
      setUploading(false);
    }
  };
  reader.onerror = () => {
    setUploading(false);
    setError('Could not read the selected image');
  };
  reader.readAsDataURL(file);
}

/** Manages tabs, search debounce, filters, remote selection, and uploads for ArtworkPickerModal. */
export function useArtworkPickerState({ item, onApplied, onFailed }: UseArtworkPickerStateArgs) {
  const isOpen = useIsOpen();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<ArtworkType>('Primary');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [applyingUrl, setApplyingUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const jellyfinId = item.jellyfinId;
  const mediaType: 'movie' | 'tv' = isMovieFormat(item.format) ? 'movie' : 'tv';
  const canEdit = Boolean(jellyfinId) || item.tmdbId > 0;
  const options = useArtworkOptions({ canEdit, jellyfinId, mediaType, tmdbId: item.tmdbId, title: item.title, tab, query });
  const target = { tmdbId: item.tmdbId, mediaType, jellyfinId, type: tab };

  const fail = (err: unknown, fallback: string) => {
    const reason = err instanceof Error ? err.message : fallback;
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
      onApplied(item, await applyRemoteArtwork(target, img.url, img.provider));
    } catch (err) {
      fail(err, 'Could not apply artwork');
    } finally {
      setApplyingUrl(null);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEdit || applyingUrl || uploading) return;
    readAndUploadArtwork({
      file,
      target,
      setUploading,
      setError: options.setError,
      onSuccess: (updated) => onApplied(item, updated),
      onFail: fail,
    });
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
