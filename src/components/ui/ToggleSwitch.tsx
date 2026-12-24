interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}

export function ToggleSwitch({ checked, onChange, ariaLabel, disabled }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-40 ${
        checked ? 'bg-accent' : 'bg-white/15'
      }`}
    >
      <div
        className={`h-5 w-5 rounded-full transition-transform ${
          checked ? 'translate-x-4 bg-black' : 'translate-x-0 bg-zinc-400'
        }`}
      />
    </button>
  );
}
