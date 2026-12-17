export interface DocumentPictureInPictureApi {
  window: Window | null;
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

export function getDocumentPip(): DocumentPictureInPictureApi | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi })
    .documentPictureInPicture;
  return api && typeof api.requestWindow === 'function' ? api : null;
}

export function supportsPipToggle(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  return Boolean(getDocumentPip() || document.pictureInPictureEnabled);
}
