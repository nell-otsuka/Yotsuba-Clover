import type { KeyboardEvent } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { usePortalHost } from '../../hooks/useFullscreenContainer';
import { usePresence } from '../../hooks/usePresence';
import { CONTEXT_MENU_EDGE, CONTEXT_MENU_WIDTH, placeContextMenu } from '../../utils/contextMenu';
import { stepThroughList } from '../../utils/listKeys';
import type { MenuAction } from './ActionMenu';
import { OVERLAY_SURFACE_CLASS, Z_CLASS } from './overlayClasses';
import { SheetPanel } from './SheetPanel';

export interface ContextMenuPayload {
  title: string;
  subtitle?: string;
  actions: MenuAction[];
}

export interface OpenContextMenuArgs extends ContextMenuPayload {
  mode: 'popover' | 'sheet';
  point: { x: number; y: number };
  returnFocusTo: HTMLElement | null;
}

interface ContextMenuHostProps {
  request: OpenContextMenuArgs | null;
  onClose: () => void;
}

function resolveOpenIndex(key: string, current: number, count: number): number | null {
  return stepThroughList(key, Math.max(0, current), count, ['ArrowUp', 'ArrowDown']);
}

function ContextSheetMenu({
  shown,
  open,
  onClose,
}: {
  shown: OpenContextMenuArgs;
  open: boolean;
  onClose: () => void;
}) {
  const menuId = useId();
  return (
    <SheetPanel open={open} title={shown.title} onClose={onClose}>
      {shown.subtitle && <p className="px-3 pb-1.5 text-xs text-zinc-400">{shown.subtitle}</p>}
      <div id={menuId} role="menu" aria-label={shown.title} className="flex flex-col gap-0.5 px-1 pb-1">
        {shown.actions.map(({ label, icon: Icon, onSelect, isDangerous }) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onSelect();
            }}
            className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium outline-none transition-colors ${
              isDangerous
                ? 'text-red-300 hover:bg-red-500/15 focus-visible:bg-red-500/15'
                : 'text-zinc-100 hover:bg-white/10 focus-visible:bg-white/10'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${isDangerous ? '' : 'text-zinc-400'}`} />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
    </SheetPanel>
  );
}

function usePopoverDismiss(
  panelRef: React.RefObject<HTMLDivElement | null>,
  open: boolean,
  close: (restoreFocus: boolean) => void
) {
  useClickOutside([panelRef], open, () => close(false));
  useEscapeKey(open, () => close(true));
  useEffect(() => {
    if (!open) return;
    const onScroll = (event: Event) => {
      if (!panelRef.current?.contains(event.target as Node | null)) close(false);
    };
    const onDismiss = () => close(false);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
    };
  }, [panelRef, open, close]);
}

function ContextPopoverMenu({
  shown,
  open,
  onClose,
}: {
  shown: OpenContextMenuArgs;
  open: boolean;
  onClose: () => void;
}) {
  const { mounted, closing } = usePresence(open, 120);
  const portalHost = usePortalHost(mounted);
  const panelRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [opensUp, setOpensUp] = useState(false);
  const menuId = useId();
  const count = shown.actions.length;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : -1;

  const close = (restoreFocus: boolean) => {
    onClose();
    if (restoreFocus) shown.returnFocusTo?.focus();
  };

  usePopoverDismiss(panelRef, open, close);

  useEffect(() => {
    if (open) setActiveIndex(0);
  }, [open, shown.point.x, shown.point.y, shown.title]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!mounted || !panel) return;
    const width = Math.min(CONTEXT_MENU_WIDTH, window.innerWidth - CONTEXT_MENU_EDGE * 2);
    const placement = placeContextMenu(
      shown.point,
      { width, height: panel.scrollHeight },
      { width: window.innerWidth, height: window.innerHeight }
    );
    Object.assign(panel.style, {
      left: `${placement.left}px`,
      top: `${placement.top}px`,
      maxHeight: `${placement.maxHeight}px`,
      transformOrigin: placement.transformOrigin,
    });
    setOpensUp(placement.opensUp);
  }, [mounted, shown.point, shown.title, shown.actions.length]);

  useEffect(() => {
    if (open && safeIndex >= 0) {
      itemRefs.current[safeIndex]?.focus({ preventScroll: true });
    }
  }, [open, safeIndex, shown.point.x, shown.point.y, shown.title]);

  if (!mounted) return null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      close(false);
      return;
    }
    const next = resolveOpenIndex(event.key, safeIndex, count);
    if (next === null) return;
    event.preventDefault();
    setActiveIndex(next);
  };

  const animClass = opensUp
    ? closing
      ? 'popover-up-exit'
      : 'popover-up-enter'
    : closing
      ? 'popover-down-exit'
      : 'popover-down-enter';

  return createPortal(
    <div
      ref={panelRef}
      onContextMenu={(event) => event.preventDefault()}
      className={`fixed ${Z_CLASS.sheet} w-74 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border p-1.5 ${OVERLAY_SURFACE_CLASS} ${animClass}`}
    >
      <div className="px-3 py-1.5">
        <div className="truncate text-xs font-semibold text-white">{shown.title}</div>
        {shown.subtitle && <div className="truncate text-[11px] text-zinc-400">{shown.subtitle}</div>}
      </div>
      <div className="h-1" />
      <div id={menuId} role="menu" aria-label={shown.title} onKeyDown={handleKeyDown}>
        {shown.actions.map(({ label, icon: Icon, onSelect, isDangerous }, index) => (
          <button
            key={label}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={index === safeIndex ? 0 : -1}
            onClick={() => {
              close(true);
              onSelect();
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs outline-none transition-colors ${
              isDangerous
                ? 'text-red-300 hover:bg-red-500/15 focus-visible:bg-red-500/15'
                : 'text-zinc-200 hover:bg-white/10 focus-visible:bg-white/10'
            }`}
          >
            <Icon className={`h-3.5 w-3.5 shrink-0 ${isDangerous ? '' : 'text-zinc-400'}`} />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
    </div>,
    portalHost
  );
}

/** Renders the active desktop popover or mobile/touch sheet context menu. */
export function ContextMenuHost({ request, onClose }: ContextMenuHostProps) {
  const lastShownRef = useRef<OpenContextMenuArgs | null>(null);
  if (request) lastShownRef.current = request;
  const shown = request ?? lastShownRef.current;
  if (!shown) return null;

  if (shown.mode === 'sheet') {
    return (
      <ContextSheetMenu
        shown={shown}
        open={Boolean(request && request.mode === 'sheet')}
        onClose={onClose}
      />
    );
  }
  return (
    <ContextPopoverMenu
      shown={shown}
      open={Boolean(request && request.mode === 'popover')}
      onClose={onClose}
    />
  );
}
