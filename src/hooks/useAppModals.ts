import { useCallback, useState } from 'react';
import type { ServiceId } from '../api/settingsApi';
import type { ConfirmRequest } from '../components/modals/ConfirmDialog';
import type { RewatchRequest } from '../components/modals/RewatchDialog';
import type { MediaItem } from '../types';
import type { ReleasePickerRequestData } from './useReleasePickerState';
import type { SubtitlesModalRequestData } from './useSubtitlesModalState';

/** Manages modal, drawer, and overlay state shared across the application shell. */
export function useAppModals() {
  const [openedExternalItem, setOpenedExternalItem] = useState<MediaItem | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [releaseRequest, setReleaseRequest] = useState<ReleasePickerRequestData | null>(null);
  const [collectionsItem, setCollectionsItem] = useState<MediaItem | null>(null);
  const [artworkItem, setArtworkItem] = useState<MediaItem | null>(null);
  const [subtitlesRequest, setSubtitlesRequest] = useState<SubtitlesModalRequestData | null>(null);
  const [subtitlesVersion, setSubtitlesVersion] = useState(0);
  const [serviceToOpen, setServiceToOpen] = useState<ServiceId | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [rewatchRequest, setRewatchRequest] = useState<RewatchRequest | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const bumpSubtitlesVersion = useCallback(() => {
    setSubtitlesVersion((v) => v + 1);
  }, []);

  /** Nothing that was open stays for whoever signs in next. */
  const closeAll = useCallback(() => {
    setOpenedExternalItem(null);
    setMobileNavOpen(false);
    setReleaseRequest(null);
    setCollectionsItem(null);
    setArtworkItem(null);
    setSubtitlesRequest(null);
    setServiceToOpen(null);
    setConfirmRequest(null);
    setRewatchRequest(null);
    setSearchOpen(false);
  }, []);

  const closeTopModal = useCallback((): boolean => {
    if (confirmRequest) setConfirmRequest(null);
    else if (searchOpen) setSearchOpen(false);
    else if (releaseRequest) setReleaseRequest(null);
    else if (artworkItem) setArtworkItem(null);
    else if (subtitlesRequest) setSubtitlesRequest(null);
    else return false;
    return true;
  }, [confirmRequest, searchOpen, releaseRequest, artworkItem, subtitlesRequest]);

  return {
    openedExternalItem,
    setOpenedExternalItem,
    mobileNavOpen,
    setMobileNavOpen,
    releaseRequest,
    setReleaseRequest,
    collectionsItem,
    setCollectionsItem,
    artworkItem,
    setArtworkItem,
    subtitlesRequest,
    setSubtitlesRequest,
    subtitlesVersion,
    bumpSubtitlesVersion,
    serviceToOpen,
    setServiceToOpen,
    confirmRequest,
    setConfirmRequest,
    rewatchRequest,
    setRewatchRequest,
    searchOpen,
    setSearchOpen,
    closeTopModal,
    closeAll,
  };
}

export type AppModalsState = ReturnType<typeof useAppModals>;
