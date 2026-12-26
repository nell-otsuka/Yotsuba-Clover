/** The one main button of a title: watch it, or get it. */
export const PRIMARY_BUTTON_CLASS =
  'bg-accent text-accent-fg inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors';

/** The same place and size, while there is nothing to do. */
export const IDLE_BUTTON_CLASS =
  'inline-flex h-11 items-center justify-center whitespace-nowrap rounded-xl bg-white/[0.06] px-5 text-sm font-semibold text-zinc-400';

/** What stands beside it. */
export const SECONDARY_BUTTON_CLASS =
  'glass-pill inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-medium text-zinc-200 transition-colors hover:text-white';

/** A small button in a row, a notice or an empty view. */
export const SMALL_BUTTON_CLASS =
  'glass-pill inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium text-zinc-200 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-50 max-sm:h-11';

/** Closes a dialog. */
export const CLOSE_BUTTON_CLASS =
  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white max-sm:h-10 max-sm:w-10';
