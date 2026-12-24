import { useRef, useState } from 'react';
import { Check, Settings } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { CHAT_COLOR_PRESETS, chatColorForeground, normalizeChatColor } from '../../utils/chatColor';
import { PopoverPanel } from './PopoverPanel';

interface ChatColorSwatchesProps {
  value?: string;
  onChange: (hex: string) => void;
  compact?: boolean;
}

export function ChatColorSwatches({ value, onChange, compact = false }: ChatColorSwatchesProps) {
  const active = normalizeChatColor(value);
  return (
    <div
      className={`grid grid-cols-7 justify-items-center ${compact ? 'gap-1.5' : 'gap-x-2 gap-y-3 py-1 sm:grid-cols-[repeat(14,minmax(0,1fr))]'}`}
    >
      {CHAT_COLOR_PRESETS.map((preset) => {
        const selected = active === preset.hex;
        const fg = chatColorForeground(preset.hex);
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange(preset.hex)}
            title={preset.label}
            aria-label={`Chat color: ${preset.label}`}
            aria-pressed={selected}
            style={{ backgroundColor: preset.hex, color: fg }}
            className={`flex items-center justify-center rounded-full border transition-transform hover:scale-110 ${
              compact ? 'h-5 w-5' : 'h-7 w-7 sm:h-6 sm:w-6'
            } ${
              selected
                ? 'border-transparent ring-2 ring-white ring-offset-2 ring-offset-[#111117]'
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

/** Compact settings button placed to the left of the Syncplay chat input bar. */
export function ChatColorButton({ value, onChange }: ChatColorButtonProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useClickOutside([containerRef], open, () => setOpen(false));
  useEscapeKey(open, () => setOpen(false));

  const active = normalizeChatColor(value);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Chat settings"
        aria-label="Chat settings"
        aria-expanded={open}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-black/50 text-zinc-400 transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-zinc-200"
      >
        <Settings className="h-3.5 w-3.5" />
      </button>

      <PopoverPanel
        open={open}
        direction="up"
        className="absolute bottom-full left-0 z-50 mb-[18px] w-48 origin-bottom-left rounded-xl border border-white/15 bg-[#111117] p-2.5 shadow-2xl"
      >
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Chat color
        </div>
        <ChatColorSwatches
          value={active}
          compact
          onChange={(hex) => {
            onChange(hex);
            setOpen(false);
          }}
        />
      </PopoverPanel>
    </div>
  );
}
