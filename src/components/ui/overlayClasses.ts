/** Dimmed backdrop behind modals, sheets, and the mobile navigation drawer. */
export const OVERLAY_BACKDROP_CLASS = 'bg-black/75 backdrop-blur-md';

/** Elevated panel surface shared by modals, sheets, and popovers. */
export const OVERLAY_SURFACE_CLASS = 'border-white/15 bg-surface-elevated text-white shadow-2xl';

/** Header bar inside modals and bottom sheets. */
export const OVERLAY_HEADER_CLASS =
  'flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5';

/** Primary heading inside modal and sheet headers. */
export const OVERLAY_TITLE_CLASS =
  'min-w-0 flex-1 truncate font-display text-base font-bold text-white';

/** Canonical stacking order for layout, player chrome, overlays, and toasts. */
export const Z_CLASS = {
  playerGrid: 'z-[25]',
  playerHeader: 'z-[35]',
  topBar: 'z-[45]',
  drawer: 'z-[55]',
  modal: 'z-[60]',
  dialog: 'z-[70]',
  sheet: 'z-[70]',
  toast: 'z-[80]',
} as const;

/** Dark frosted badge/pill/control surfaces floating over posters or video. */
export const MEDIA_FROST_BADGE_CLASS = 'bg-black/80 backdrop-blur-md';
export const MEDIA_FROST_PILL_CLASS = 'bg-black/75 backdrop-blur-md';
export const MEDIA_FROST_CONTROL_CLASS = 'bg-black/70 backdrop-blur-md';
