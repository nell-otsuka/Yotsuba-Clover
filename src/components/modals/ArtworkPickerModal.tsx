import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, Search, Upload, X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS, SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { ArtworkType, libraryApi, RemoteArtworkOption } from '../../api/libraryApi';
import { useIsOpen } from '../../hooks/useIsOpen';
import { usePresence } from '../../hooks/usePresence';
import type { MediaItem } from '../../types';
import { isMovieFormat } from '../../utils/format';
import { MediaImage } from '../ui/MediaImage';
import { SelectMenu } from '../ui/SelectMenu';
import { ModalShell } from './ModalShell';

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

function labelForLanguage(code: string): string {
  const norm = code.trim().toLowerCase();
  return LANGUAGE_LABELS[norm] || norm.toUpperCase();
}

interface ArtworkPickerModalProps {
  item: MediaItem | null;
  onClose: () => void;
  onApplied: (
    item: MediaItem,
    updated: { poster: string; backdrop: string; artworkBytes?: number }
  ) => void;
  /** Something went wrong after this was closed. */
  onFailed: (item: MediaItem, reason: string) => void;
}

export function ArtworkPickerModal({ item, onClose, onApplied, onFailed }: ArtworkPickerModalProps) {
  const lastItem = useRef(item);
  if (item) lastItem.current = item;
  const { mounted, closing } = usePresence(Boolean(item), 140);
  if (!lastItem.current) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="fullscreen"
      ariaLabelledBy="artwork-picker-title"
      panelClassName="flex h-full w-full max-w-4xl flex-col overflow-hidden border-white/15 bg-surface-elevated shadow-2xl sm:h-[min(88dvh,800px)] sm:rounded-2xl sm:border"
    >
      <ArtworkPicker
        key={lastItem.current.id}
        item={lastItem.current}
        onClose={onClose}
        onApplied={onApplied}
        onFailed={onFailed}
      />
    </ModalShell>
  );
}

function ArtworkPicker({
  item,
  onClose,
  onApplied,
  onFailed,
}: ArtworkPickerModalProps & { item: MediaItem }) {
  const isOpen = useIsOpen();
  const fail = (err: unknown, fallback: string) => {
    const reason = err instanceof Error ? err.message : fallback;
    if (isOpen.current) setError(reason);
    else onFailed(item, reason);
  };
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<ArtworkType>('Primary');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [images, setImages] = useState<RemoteArtworkOption[]>([]);
  const [providers, setProviders] = useState<string[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('All');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
  const [loading, setLoading] = useState(true);
  const [applyingUrl, setApplyingUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const jellyfinId = item.jellyfinId;
  const mediaType: 'movie' | 'tv' = isMovieFormat(item.format) ? 'movie' : 'tv';
  const canEdit = Boolean(jellyfinId) || item.tmdbId > 0;

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchText.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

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
    const request = query
      ? libraryApi.searchArtwork(query, tab)
      : jellyfinId
        ? libraryApi.getRemoteImages(jellyfinId, tab)
        : libraryApi.getTmdbRemoteImages(mediaType, item.tmdbId, tab, item.title);
    request
      .then((res) => {
        if (cancelled) return;
        setImages(res.images);
        setProviders(res.providers);
      })
      .catch((err) => {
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
  }, [canEdit, jellyfinId, mediaType, item.tmdbId, item.title, tab, query]);

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const { language } of images) {
      if (language !== undefined) set.add(language);
    }
    return Array.from(set).sort((a, b) => {
      if (a === '') return -1;
      if (b === '') return 1;
      if (a === 'en') return -1;
      if (b === 'en') return 1;
      return labelForLanguage(a).localeCompare(labelForLanguage(b));
    });
  }, [images]);

  const filtered = useMemo(() => {
    return images.filter((img) => {
      if (selectedProvider !== 'All' && img.provider !== selectedProvider) return false;
      if (selectedLanguage !== 'all' && img.language !== selectedLanguage) return false;
      return true;
    });
  }, [images, selectedProvider, selectedLanguage]);

  const resetFilters = () => {
    setSelectedProvider('All');
    setSelectedLanguage('all');
  };

  const applyRemote = async (img: RemoteArtworkOption) => {
    if (!canEdit || applyingUrl || uploading) return;
    setApplyingUrl(img.url);
    setError(null);
    try {
      const updated = await libraryApi.applyArtwork({
        tmdbId: item.tmdbId,
        mediaType,
        jellyfinId,
        type: tab,
        imageUrl: img.url,
        providerName: img.provider,
      });
      onApplied(item, updated);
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
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError(UPLOAD_RULE);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(UPLOAD_RULE);
      return;
    }
    setUploading(true);
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const updated = await libraryApi.applyArtwork({
          tmdbId: item.tmdbId,
          mediaType,
          jellyfinId,
          type: tab,
          dataUrl,
        });
        onApplied(item, updated);
      } catch (err) {
        fail(err, 'Could not upload artwork');
      } finally {
        setUploading(false);
      }
    };
    reader.onerror = () => {
      setUploading(false);
      setError('Could not read the selected image');
    };
    reader.readAsDataURL(file);
  };

  return (
    <>
      <header className="px-4 pt-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <MediaImage
            src={item.poster}
            className="h-12 w-8 shrink-0 rounded-md border border-white/10"
          />
          <div className="min-w-0 flex-1">
            <h2
              id="artwork-picker-title"
              className="truncate font-display text-base font-bold text-white"
            >
              {item.title}
            </h2>
            <p className="truncate text-xs text-zinc-400">Change Artwork</p>
          </div>

          <div className="hidden items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:flex">
            <button
              type="button"
              onClick={() => setTab('Primary')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'Primary' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Cover
            </button>
            <button
              type="button"
              onClick={() => setTab('Backdrop')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'Backdrop'
                  ? 'bg-accent text-accent-fg'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Background
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={CLOSE_BUTTON_CLASS}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid w-full grid-cols-2 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:hidden">
          <button
            type="button"
            onClick={() => setTab('Primary')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'Primary' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Cover
          </button>
          <button
            type="button"
            onClick={() => setTab('Backdrop')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'Backdrop' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Background
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] p-4 sm:p-5 pointer-fine:sm:pr-3.5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              enterKeyHint="search"
              aria-label="Search artwork"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search another title..."
              className="h-8 w-full rounded-xl border border-white/10 bg-surface-field pl-9 pr-8 text-xs text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-white/25 pointer-coarse:h-10"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  setQuery('');
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {(providers.length > 1 || languages.length > 1) && (
            <div className="flex gap-2 max-sm:order-last max-sm:w-full">
              {providers.length > 1 && (
                <SelectMenu
                  ariaLabel="Filter by site"
                  align="left"
                  fullWidth
                  value={selectedProvider}
                  options={[
                    { value: 'All', label: 'All Sites' },
                    ...providers.map((p) => ({ value: p, label: p })),
                  ]}
                  onChange={setSelectedProvider}
                />
              )}

              {languages.length > 1 && (
                <SelectMenu
                  ariaLabel="Filter by language"
                  fullWidth
                  value={selectedLanguage}
                  options={[
                    { value: 'all', label: 'All Languages' },
                    ...languages.map((code) => ({ value: code, label: labelForLanguage(code) })),
                  ]}
                  onChange={setSelectedLanguage}
                />
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            aria-label="Upload Image"
            title="Upload Image"
            disabled={uploading || Boolean(applyingUrl)}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50 pointer-coarse:h-10"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span className="sm:hidden">Upload</span>
            <span className="max-sm:hidden">{uploading ? 'Uploading...' : 'Upload Image'}</span>
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {error}
          </p>
        )}

        {loading ? (
          <div
            className={`grid gap-3 ${
              tab === 'Primary'
                ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5'
                : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {Array.from({ length: tab === 'Primary' ? 10 : 6 }).map((_, idx) => (
              <div
                key={idx}
                className={`animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.04] ${
                  tab === 'Primary' ? 'aspect-[2/3]' : 'aspect-video'
                }`}
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          images.length > 0 ? (
            <div className="flex flex-col items-center gap-3 py-16">
              <p className="text-sm text-zinc-300">No artwork matches these filters</p>
              <button type="button" onClick={resetFilters} className={SMALL_BUTTON_CLASS}>
                Reset Filters
              </button>
            </div>
          ) : error ? null : (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
              <ImageIcon className="h-7 w-7 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">No Artwork Found</p>
            </div>
          )
        ) : (
          <div
            className={`grid gap-3 ${
              tab === 'Primary'
                ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5'
                : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {filtered.map((img) => {
              const isApplying = applyingUrl === img.url;
              return (
                <button
                  key={`${img.provider}-${img.url}`}
                  type="button"
                  disabled={Boolean(applyingUrl) || uploading}
                  onClick={() => void applyRemote(img)}
                  className="group relative overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-left transition-colors hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-60"
                >
                  <MediaImage
                    src={img.thumbnailUrl}
                    className={tab === 'Primary' ? 'aspect-[2/3] w-full' : 'aspect-video w-full'}
                    imgClassName="h-full w-full object-cover transition-[scale,opacity] duration-500 ease-out group-hover:scale-[1.04]"
                  />

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-2 pt-6">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-zinc-200">
                      <span className="truncate">{img.provider}</span>
                      {img.width > 0 && img.height > 0 && (
                        <span className="shrink-0 tabular-nums text-zinc-400">
                          {img.width}x{img.height}
                        </span>
                      )}
                    </div>
                    {(img.caption || img.language !== undefined) && (
                      <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                        {img.caption ?? labelForLanguage(img.language ?? '')}
                      </div>
                    )}
                  </div>

                  {isApplying && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/65 backdrop-blur-[2px]">
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
