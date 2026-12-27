import type { ReactNode, RefObject } from 'react';
import { usePortrait } from '../../hooks/useMediaQuery';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';

interface StackedRoomProps {
  boxRef: RefObject<HTMLElement | null>;
  /** On touch screens it is part of the player: edge to edge, and fixed under it in portrait. */
  touch: boolean;
  collapsed: boolean;
  onCollapse: () => void;
  children: ReactNode;
}

const DOCKED =
  'z-20 -mx-3.5 -mt-5 border-b border-white/[0.08] bg-surface-dim sm:-mx-7 portrait:sticky portrait:top-[calc(3.5rem+var(--player-height))] portrait:sm:top-[calc(4rem+var(--player-height))]';
/** The rest of the screen, so the message field is always in reach. */
const DOCKED_HEIGHT =
  'h-[max(65dvh,18rem)] portrait:h-[calc(100dvh-3.5rem-var(--player-height))] portrait:min-h-40 portrait:pb-[env(safe-area-inset-bottom)] portrait:sm:h-[calc(100dvh-4rem-var(--player-height))]';

/** The room under the player, where everything is in one column. Collapsed, only its top row stays. */
export function StackedRoom({ boxRef, touch, collapsed, onCollapse, children }: StackedRoomProps) {
  const portrait = usePortrait();
  useScrollLock(touch && portrait && !collapsed);
  useSwipeToClose(boxRef, touch && portrait && !collapsed, () => ['down'], onCollapse);

  return (
    <aside
      ref={boxRef}
      data-collapsed={collapsed}
      className={`group/room relative order-1 scroll-mt-16 flex flex-col overflow-hidden transition-[height] duration-200 ${
        touch ? DOCKED : 'glass-panel z-10 rounded-2xl'
      } ${collapsed ? 'h-[57px] sm:h-[53px]' : touch ? DOCKED_HEIGHT : 'h-[420px] max-h-[65dvh]'}`}
    >
      {children}
    </aside>
  );
}
