import type { ChangeEvent, RefObject } from 'react';
import { Image as ImageIcon, Loader2, Search, Upload, X } from 'lucide-react';
import type { ArtworkType, RemoteArtworkOption } from '../../api/libraryApi';
import { labelForArtworkLanguage } from '../../hooks/useArtworkPicker';
import { moveBetweenTabs } from '../../utils/listKeys';
import { SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { MediaImage } from '../ui/MediaImage';
import { SelectMenu } from '../ui/SelectMenu';

export function ArtworkTabSwitch({
  tab,
  onChange,
  className,
}: {
  tab: ArtworkType;
  onChange: (tab: ArtworkType) => void;
  className: string;
}) {
  const buttonClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
      active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
    }`;
  return (
    <div
      role="tablist"
      aria-label="Artwork type"
      onKeyDown={moveBetweenTabs}
      className={`items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 ${className}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'Primary'}
        tabIndex={tab === 'Primary' ? 0 : -1}
        onClick={() => onChange('Primary')}
        className={buttonClass(tab === 'Primary')}
      >
        Cover
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'Backdrop'}
        tabIndex={tab === 'Backdrop' ? 0 : -1}
        onClick={() => onChange('Backdrop')}
        className={buttonClass(tab === 'Backdrop')}
      >
        Background
      </button>
    </div>
  );
}

interface ArtworkToolbarProps {
  search: { text: string; onChange: (text: string) => void; onClear: () => void };
  providers: string[];
  languages: string[];
  selectedProvider: string;
  selectedLanguage: string;
  upload: {
    uploading: boolean;
    busy: boolean;
    fileInputRef: RefObject<HTMLInputElement | null>;
    onFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  };
  onSelectProvider: (provider: string) => void;
  onSelectLanguage: (lang: string) => void;
}

export function ArtworkToolbar({
  search,
  providers,
  languages,
  selectedProvider,
  selectedLanguage,
  upload,
  onSelectProvider,
  onSelectLanguage,
}: ArtworkToolbarProps) {
  return (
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
          value={search.text}
          onChange={(e) => search.onChange(e.target.value)}
          placeholder="Search another title..."
          className="h-8 w-full rounded-xl border border-white/10 bg-surface-field pl-9 pr-8 text-xs text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-white/25 pointer-coarse:h-9 pointer-coarse:pr-9"
        />
        {search.text && (
          <button
            type="button"
            onClick={search.onClear}
            aria-label="Clear search"
            className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white pointer-coarse:h-8 pointer-coarse:w-8"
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
              onChange={onSelectProvider}
            />
          )}
          {languages.length > 1 && (
            <SelectMenu
              ariaLabel="Filter by language"
              fullWidth
              value={selectedLanguage}
              options={[
                { value: 'all', label: 'All Languages' },
                ...languages.map((code) => ({ value: code, label: labelForArtworkLanguage(code) })),
              ]}
              onChange={onSelectLanguage}
            />
          )}
        </div>
      )}

      <input
        ref={upload.fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={upload.onFileChange}
        className="hidden"
      />
      <button
        type="button"
        aria-label="Upload Image"
        title="Upload Image"
        disabled={upload.uploading || upload.busy}
        onClick={() => upload.fileInputRef.current?.click()}
        className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50 pointer-coarse:h-9"
      >
        {upload.uploading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Upload className="h-3.5 w-3.5 text-zinc-400" />
        )}
        <span className="sm:hidden">Upload</span>
        <span className="max-sm:hidden">{upload.uploading ? 'Uploading...' : 'Upload Image'}</span>
      </button>
    </div>
  );
}

interface ArtworkGridProps {
  tab: ArtworkType;
  loading: boolean;
  error: string | null;
  totalCount: number;
  items: RemoteArtworkOption[];
  applyingUrl: string | null;
  uploading: boolean;
  onResetFilters: () => void;
  onApply: (img: RemoteArtworkOption) => void;
}

export function ArtworkGrid({
  tab,
  loading,
  error,
  totalCount,
  items,
  applyingUrl,
  uploading,
  onResetFilters,
  onApply,
}: ArtworkGridProps) {
  const isPrimary = tab === 'Primary';
  const gridClass = isPrimary
    ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5'
    : 'grid-cols-1 sm:grid-cols-2';
  const ratioClass = isPrimary ? 'aspect-[2/3]' : 'aspect-video';

  if (loading) {
    return (
      <div className={`grid gap-3 ${gridClass}`}>
        {Array.from({ length: isPrimary ? 10 : 6 }).map((_, idx) => (
          <div
            key={idx}
            className={`animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.04] ${ratioClass}`}
          />
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    if (totalCount > 0) {
      return (
        <div className="flex flex-col items-center gap-3 py-16">
          <p className="text-sm text-zinc-300">No artwork matches these filters</p>
          <button type="button" onClick={onResetFilters} className={SMALL_BUTTON_CLASS}>
            Reset Filters
          </button>
        </div>
      );
    }
    if (error) return null;
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <ImageIcon className="h-7 w-7 text-zinc-600" />
        <p className="text-sm font-medium text-zinc-300">No Artwork Found</p>
      </div>
    );
  }

  return (
    <div className={`grid gap-3 ${gridClass}`}>
      {items.map((img) => {
        const isApplying = applyingUrl === img.url;
        return (
          <button
            key={`${img.provider}-${img.url}`}
            type="button"
            disabled={Boolean(applyingUrl) || uploading}
            onClick={() => onApply(img)}
            className="group relative overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-left transition-colors hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-60"
          >
            <MediaImage
              src={img.thumbnailUrl}
              className={`${ratioClass} w-full`}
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
                  {img.caption ?? labelForArtworkLanguage(img.language ?? '')}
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
  );
}
