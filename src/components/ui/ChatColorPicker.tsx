import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { CHAT_COLOR_PRESETS, chatColorForeground, normalizeChatColor } from '../../utils/chatColor';
import { PopoverPanel } from './PopoverPanel';

const SWATCH_COLUMNS = 7;

function resolveSwatchNavIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current - 1 + count) % count;
  if (key === 'ArrowDown') return (current + SWATCH_COLUMNS) % count;
  if (key === 'ArrowUp') return (current - SWATCH_COLUMNS + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

interface ChatColorSwatchesProps {
  value?: string;
  onChange: (hex: string) => void;
  compact?: boolean;
  autoFocusSelected?: boolean;
}

export function ChatColorSwatches({
  value,
  onChange,
  compact = false,
  autoFocusSelected = false,
}: ChatColorSwatchesProps) {
  const active = normalizeChatColor(value);
  const selectedIndex = Math.max(
    0,
    CHAT_COLOR_PRESETS.findIndex((p) => p.hex === active)
  );
  const [focusedIndex, setFocusedIndex] = useState(selectedIndex);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const hasTakenFocus = useRef(false);
  useEffect(() => {
    // Only when it opens: a color picked later leaves the focus where it is
    if (autoFocusSelected && !hasTakenFocus.current) {
      hasTakenFocus.current = true;
      swatchRefs.current[selectedIndex]?.focus();
    }
  }, [autoFocusSelected, selectedIndex]);

  const handleSwatchKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = resolveSwatchNavIndex(e.key, index, CHAT_COLOR_PRESETS.length);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    setFocusedIndex(next);
    swatchRefs.current[next]?.focus();
  };

  return (
    <div
      role="group"
      aria-label="Chat Color"
      className={`grid grid-cols-7 justify-items-center ${compact ? 'gap-1.5' : 'gap-x-2 gap-y-3 py-1 sm:grid-cols-[repeat(14,minmax(0,1fr))]'}`}
    >
      {CHAT_COLOR_PRESETS.map((preset, index) => {
        const selected = active === preset.hex;
        const fg = chatColorForeground(preset.hex);
        return (
          <button
            key={preset.id}
            ref={(el) => {
              swatchRefs.current[index] = el;
            }}
            type="button"
            tabIndex={index === focusedIndex ? 0 : -1}
            onClick={() => onChange(preset.hex)}
            onFocus={() => setFocusedIndex(index)}
            onKeyDown={(e) => handleSwatchKeyDown(e, index)}
            title={preset.label}
            aria-label={`Chat Color: ${preset.label}`}
            aria-pressed={selected}
            style={{ backgroundColor: preset.hex, color: fg }}
            className={`flex items-center justify-center rounded-full border outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-surface-elevated ${
              compact ? 'h-5 w-5' : 'h-7 w-7 sm:h-6 sm:w-6'
            } ${
              selected
                ? 'border-transparent ring-2 ring-white ring-offset-2 ring-offset-surface-elevated'
                : 'border-white/15'
            }`}
          >
            {selected && <Check className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} strokeWidth={3} />}
          </button>
        );
      })}
    </div>
  );
}

interface ChatColorButtonProps {
  value?: string;
  onChange: (hex: string) => void;
}

/** Compact button placed to the left of the Syncplay chat input bar. */
export function ChatColorButton({ value, onChange }: ChatColorButtonProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useClickOutside([containerRef], open, () => closeMenu(false));
  useEscapeKey(open, () => closeMenu(true));

  const active = normalizeChatColor(value);

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(true);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        onKeyDown={handleTriggerKeyDown}
        title="Chat Color"
        aria-label="Chat Color"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-black/50 text-zinc-400 transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-zinc-200"
      >
        <Palette className="h-3.5 w-3.5" />
      </button>

      <PopoverPanel
        open={open}
        direction="up"
        className="absolute bottom-full left-0 z-50 mb-[18px] w-48 origin-bottom-left rounded-xl border border-white/15 bg-surface-elevated p-2.5 shadow-2xl"
      >
        <div id={panelId} role="dialog" aria-label="Chat Color">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Chat Color
          </div>
          <ChatColorSwatches
            value={active}
            compact
            autoFocusSelected
            onChange={(hex) => {
              onChange(hex);
              closeMenu(true);
            }}
          />
        </div>
      </PopoverPanel>
    </div>
  );
}
