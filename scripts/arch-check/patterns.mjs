const COLOR_TOKEN_FILES = new Set([
  'src/components/ui/overlayClasses.ts',
  'src/components/ui/buttonClasses.ts',
  'src/components/ui/BrandIcon.tsx',
  'src/components/ui/AniListIcon.tsx',
  'src/utils/tokens.ts',
]);

const OVERLAY_BACKDROP_PRIMITIVES = new Set([
  'src/components/ui/overlayClasses.ts',
  'src/components/modals/ModalShell.tsx',
  'src/components/ui/SheetPanel.tsx',
]);

const NATIVE_CONTROL_PRIMITIVES = new Set([
  'src/components/ui/SelectMenu.tsx',
  'src/components/modals/ModalShell.tsx',
  'src/components/ui/SheetPanel.tsx',
  'src/components/ui/PopoverPanel.tsx',
]);

const Z_INDEX_LAYER_FILES = new Set([
  'src/components/ui/overlayClasses.ts',
  'src/components/ui/SheetPanel.tsx',
  'src/components/ui/ToastStack.tsx',
  'src/components/modals/ModalShell.tsx',
  'src/components/layout/Sidebar.tsx',
  'src/components/layout/TopBar.tsx',
]);

const SWIPE_SHEET_FILES = new Set([
  'src/components/ui/SheetPanel.tsx',
  'src/components/modals/ModalShell.tsx',
  'src/components/layout/Sidebar.tsx',
  'src/components/ui/ToastStack.tsx',
  'src/features/watch/StackedRoom.tsx',
  'src/hooks/useSwipeToClose.ts',
  'src/hooks/useSwipeToOpen.ts',
]);

export function isColorTokenFile(rel) {
  return (
    COLOR_TOKEN_FILES.has(rel) ||
    rel.startsWith('src/utils/theme') ||
    rel.startsWith('src/utils/chatColor')
  );
}

export function isOverlayBackdropPrimitive(rel) {
  return OVERLAY_BACKDROP_PRIMITIVES.has(rel);
}

export function isNativeControlPrimitive(rel) {
  return NATIVE_CONTROL_PRIMITIVES.has(rel);
}

export function isZIndexLayerFile(rel) {
  return Z_INDEX_LAYER_FILES.has(rel);
}

export function isSwipeSheetFile(rel) {
  return SWIPE_SHEET_FILES.has(rel);
}

export function isScrollByAllowedFile(rel) {
  return rel === 'src/components/ui/ScrollRow.tsx';
}

export const ARBITRARY_COLOR_CLASS_RE =
  /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|decoration|accent|caret|placeholder)-\[[^\]]*(?:#[0-9a-fA-F]{3,8}|(?:^|[^a-zA-Z0-9])(?:rgba?|hsla?|oklch)\([^)\]]+\))[^\]]*\]/;
export const PLAIN_HEX_LITERAL_RE = /^#[0-9a-fA-F]{3,8}$/;
export const EMBEDDED_HEX_RE = /#[0-9a-fA-F]{3,8}\b/;
export const INLINE_COLOR_FN_RE = /(?:^|[^a-zA-Z0-9])(?:rgba?|hsla?|oklch)\(\s*\d/i;
export const HARDCODED_BRAND_RE =
  /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow)-(?:pink|rose|fuchsia|purple|violet|indigo)-[0-9]{2,3}(?:\/\d+)?\b/;
export const RAW_OVERLAY_BG_RE = /bg-black\/(?:50|60|70|75|80|90|\[0?\.[56789]\d*\])/;
export const BACKDROP_BLUR_RE = /\bbackdrop-blur(?:-[a-z0-9[\].]+)?\b/;
export const FIXED_CLASS_RE = /\bfixed\b/;
export const INSET_ZERO_RE = /\binset-0\b/;
export const INVENTED_SELECTION_RE =
  /(?:^|\s)(?:(?:focus|focus-visible|hover):)?(?:border|ring|outline)-(?:\[var\(--accent\)\]|accent)(?:\/\d+)?(?=$|\s)|(?:^|\s)bg-white\/\[0\.12\](?=$|\s)/;
export const ARBITRARY_Z_RE = /\bz-\[(\d+)\]/g;
export const FOCUS_WITHIN_RE = /\bfocus-within:/;
export const LAYOUT_SHIFT_RE = /\btransition-all\b|\bactive:scale-/;
export const CURSOR_POINTER_RE = /\bcursor-pointer\b/;
export const META_SEP_RE = /[·•]|^\s*\|\s*$/;

export const BOILERPLATE_EXACT_RE =
  /^(?:todo|fixme|fix later|temporary|temp|legacy|needed|workaround|just for now|hack|wip|tbd|placeholder|ignore|not needed|keep as is|later)\b/i;
export const BOILERPLATE_CONTAINS_RE = /\b(?:todo|fixme|wip|tbd|placeholder|just for now)\b/i;
