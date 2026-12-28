import type { ReactNode } from 'react';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { SheetPanel } from '../../components/ui/SheetPanel';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useTouchDevice } from '../../hooks/useMediaQuery';

export type PlayerPopoverId = 'sub' | 'audio' | 'settings' | 'anilist' | null;

export interface TrackOption {
  id: string;
  label: string;
}

interface MenuPanelProps {
  open: boolean;
  title: string;
  onClose: () => void;
  className: string;
  /** Sheets only: room for a list under a text field. */
  tall?: boolean;
  /** Sheets only: the popover has its own row for these. */
  onBack?: () => void;
  action?: ReactNode;
  children: ReactNode;
}

/** A small popover above the controls, or a sheet on phones and tablets. */
export function MenuPanel({
  open,
  title,
  onClose,
  className,
  tall,
  onBack,
  action,
  children,
}: MenuPanelProps) {
  const touch = useTouchDevice();
  if (touch) {
    return (
      <SheetPanel
        open={open}
        title={title}
        tall={tall}
        onClose={onClose}
        onBack={onBack}
        action={action}
        isPlayer
      >
        {children}
      </SheetPanel>
    );
  }
  return (
    <PopoverPanel
      open={open}
      direction="up"
      className={`absolute bottom-14 right-2 z-50 max-h-[min(22rem,60dvh,calc(100%-3.5rem))] max-w-[calc(100vw-1.5rem)] origin-bottom-right rounded-xl border border-white/15 bg-surface-elevated shadow-2xl sm:right-4 ${className}`}
    >
      {children}
    </PopoverPanel>
  );
}

export function ToggleRow({
  label,
  help,
  checked,
  onChange,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-3">
      <span className="min-w-0 text-xs text-zinc-200 pointer-coarse:text-sm">
        {label}
        {help && <span className="block text-[11px] text-zinc-500">{help}</span>}
      </span>
      <ToggleSwitch checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

export function TrackOptionButton({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
        selected ? 'bg-accent text-accent-fg' : 'text-zinc-200 hover:bg-white/10'
      }`}
    >
      <span className="truncate">{label}</span>
    </button>
  );
}

export function MenuTriggerButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-expanded={active}
      className={`flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 transition-colors ${
        active ? 'bg-white/20 text-white' : 'text-zinc-200 hover:bg-white/15 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
