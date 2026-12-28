import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

interface NumberStepperProps {
  ariaLabel: string;
  value: number;
  max?: number;
  step?: number;
  /** Shown instead of a number that cannot be typed. */
  valueLabel?: string;
  /** Shown for 0, when that means that there is no number yet. */
  emptyLabel?: string;
  /** What stands behind the number, like `/ 12`. */
  suffix?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

const BUTTON =
  'flex h-full w-9 shrink-0 items-center justify-center text-zinc-300 transition-colors enabled:hover:bg-white/10 enabled:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40 disabled:opacity-35 pointer-coarse:w-11';

/** A number that is changed one by one or typed. */
export function NumberStepper({
  ariaLabel,
  value,
  max = Infinity,
  step = 1,
  valueLabel,
  emptyLabel,
  suffix,
  disabled,
  onChange,
}: NumberStepperProps) {
  // Only while it is typed
  const [draft, setDraft] = useState<string | null>(null);
  const decimals = step < 1 ? 1 : 0;
  const isEmpty = draft === null && value === 0 && emptyLabel !== undefined;
  const text = draft ?? (isEmpty ? '' : String(value));
  const set = (next: number) => {
    const fitting = Number(Math.max(0, Math.min(max, next)).toFixed(decimals));
    if (fitting !== value) onChange(fitting);
  };
  const finish = () => {
    const typed = draft?.trim().replace(',', '.');
    if (typed && Number.isFinite(Number(typed))) set(Number(typed));
    setDraft(null);
  };

  return (
    <div className="flex h-8 items-center overflow-hidden rounded-xl pointer-coarse:h-10 border border-white/10 bg-surface-field">
      <button
        type="button"
        aria-label={`Lower ${ariaLabel}`}
        disabled={disabled || value <= 0}
        onClick={() => set(value - step)}
        className={BUTTON}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1 text-xs font-medium tabular-nums text-zinc-200">
        {valueLabel ? (
          <span>{valueLabel}</span>
        ) : (
          <>
            <input
              aria-label={ariaLabel}
              inputMode={decimals ? 'decimal' : 'numeric'}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              disabled={disabled}
              value={text}
              placeholder={emptyLabel}
              size={Math.max(1, text.length || (emptyLabel?.length ?? 0))}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={finish}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="field-sizing-content rounded bg-transparent text-center text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-white/40 placeholder:text-zinc-400 pointer-coarse:text-base"
            />
            {suffix && !isEmpty && <span className="text-zinc-400">{suffix}</span>}
          </>
        )}
      </div>
      <button
        type="button"
        aria-label={`Raise ${ariaLabel}`}
        disabled={disabled || value >= max}
        onClick={() => set(value + step)}
        className={BUTTON}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
