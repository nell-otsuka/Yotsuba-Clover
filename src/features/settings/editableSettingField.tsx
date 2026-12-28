import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

interface EditableDraft {
  value: string;
  onChange: (next: string) => void;
  onBlur: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * Manages a local text draft that commits trimmed edits on blur/Enter and
 * reverts cleanly on Escape without triggering a save.
 */
export function useEditableSettingDraft(
  resetKey: string,
  committedValue: string,
  onCommit: (trimmed: string) => string | void
): EditableDraft {
  const cancelingRef = useRef(false);
  const [draft, setDraft] = useState(committedValue);

  useEffect(() => {
    setDraft(committedValue);
  }, [resetKey, committedValue]);

  const onBlur = () => {
    if (cancelingRef.current) {
      cancelingRef.current = false;
      return;
    }
    const trimmed = draft.trim();
    const resolved = onCommit(trimmed);
    if (typeof resolved === 'string' && resolved !== draft) {
      setDraft(resolved);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      cancelingRef.current = true;
      setDraft(committedValue);
      e.currentTarget.blur();
    }
  };

  return {
    value: draft,
    onChange: setDraft,
    onBlur,
    onKeyDown,
  };
}

interface EditableSettingFieldArgs {
  label: string;
  draft: EditableDraft;
  className?: string;
  inputClassName?: string;
  hint?: string;
}

export function renderEditableSettingField({
  label,
  draft,
  className = '',
  inputClassName = 'text-sm',
  hint,
}: EditableSettingFieldArgs) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`.trim()}>
      <span className="text-xs font-medium text-zinc-400">{label}</span>
      <input
        type="text"
        autoComplete="off"
        data-lpignore="true"
        data-1p-ignore="true"
        value={draft.value}
        onChange={(e) => draft.onChange(e.target.value)}
        onBlur={draft.onBlur}
        onKeyDown={draft.onKeyDown}
        className={`h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-white outline-none focus:border-white/25 ${inputClassName}`}
      />
      {hint && <span className="text-[11px] text-zinc-500">{hint}</span>}
    </label>
  );
}
