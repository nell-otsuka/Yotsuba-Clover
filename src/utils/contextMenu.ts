export const CONTEXT_MENU_WIDTH = 296;
export const CONTEXT_MENU_EDGE = 8;
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP_PX = 10;

export interface MenuPoint {
  x: number;
  y: number;
}

export interface MenuSize {
  width: number;
  height: number;
}

export interface ContextMenuPlacement {
  left: number;
  top: number;
  maxHeight: number;
  opensUp: boolean;
  transformOrigin: string;
}

/** Places a context menu inside the viewport, flipping left or upward near edges. */
export function placeContextMenu(
  point: MenuPoint,
  size: MenuSize,
  viewport: MenuSize
): ContextMenuPlacement {
  const maxWidth = Math.max(0, viewport.width - CONTEXT_MENU_EDGE * 2);
  const width = Math.min(size.width, maxWidth);
  const flipsLeft = point.x + width > viewport.width - CONTEXT_MENU_EDGE;
  const rawLeft = flipsLeft ? point.x - width : point.x;
  const maxLeft = Math.max(CONTEXT_MENU_EDGE, viewport.width - width - CONTEXT_MENU_EDGE);
  const left = Math.min(maxLeft, Math.max(CONTEXT_MENU_EDGE, rawLeft));

  const below = Math.max(0, viewport.height - point.y - CONTEXT_MENU_EDGE);
  const above = Math.max(0, point.y - CONTEXT_MENU_EDGE);
  const opensUp = size.height > below && above > below;
  const availableHeight = opensUp ? above : below;
  const height = Math.min(size.height, availableHeight);
  const rawTop = opensUp ? point.y - height : point.y;
  const maxTop = Math.max(CONTEXT_MENU_EDGE, viewport.height - height - CONTEXT_MENU_EDGE);
  const top = Math.min(maxTop, Math.max(CONTEXT_MENU_EDGE, rawTop));
  const originX = flipsLeft && rawLeft >= CONTEXT_MENU_EDGE ? 'right' : 'left';

  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.round(Math.max(120, availableHeight)),
    opensUp,
    transformOrigin: `${opensUp ? 'bottom' : 'top'} ${originX}`,
  };
}

/** Resolves pointer coordinates, falling back to the target center for keyboard context events. */
export function resolveContextPoint(event: {
  clientX: number;
  clientY: number;
  currentTarget: EventTarget | null;
}): MenuPoint {
  if (event.clientX !== 0 || event.clientY !== 0) {
    return { x: event.clientX, y: event.clientY };
  }
  if (event.currentTarget instanceof Element) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  return { x: CONTEXT_MENU_EDGE, y: CONTEXT_MENU_EDGE };
}

/** Returns true when an event target lives inside an editable form control. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}
