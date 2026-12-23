/** Whether the browser exposes the standard HTMLVideoElement Picture-in-Picture API. */
export function supportsPipToggle(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.pictureInPictureEnabled);
}
