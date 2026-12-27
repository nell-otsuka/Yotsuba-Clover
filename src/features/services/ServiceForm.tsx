import { useId, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { ServiceEntry, ServiceState } from '../../api/settingsApi';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { SERVICE_INFO } from './serviceInfo';

interface ServiceFormProps {
  service: ServiceState;
  /** Where it was found nearby. */
  foundAt?: string;
  /** Why it could not be removed. */
  removeError?: string;
  onSave: (entry: ServiceEntry) => Promise<string>;
  onRemove?: () => void;
}

const INPUT =
  'h-10 w-full min-w-0 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25';

/** What a service needs. It is tried before it is saved. */
export function ServiceForm({
  service,
  foundAt = '',
  removeError = '',
  onSave,
  onRemove,
}: ServiceFormProps) {
  const { fields, hint, name } = SERVICE_INFO[service.id];
  const formId = useId();
  const [entry, setEntry] = useState<ServiceEntry>(() =>
    Object.fromEntries(
      fields.map((field) => {
        const saved = field.isSecret ? '' : (service.fields[field.id] ?? '');
        return [field.id, saved || (field.id === 'address' ? foundAt : '')];
      })
    )
  );
  const [isEdited, setIsEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const change = (id: string, value: string | null) => {
    setError('');
    setIsEdited(true);
    setEntry((shown) => ({ ...shown, [id]: value }));
  };

  const secretPlaceholder = (state = '') =>
    state === 'set' ? 'Saved' : state === 'found' ? 'Found automatically' : '';

  /** A saved secret the service also works without. */
  const canForget = ({ id, isSecret, isOptional }: (typeof fields)[number]) =>
    Boolean(isSecret && isOptional) && service.fields[id] === 'set' && entry[id] !== null;

  const isComplete = fields.every(
    ({ id, isOptional, isToggle, isSecret }) =>
      isOptional || isToggle || isSecret || entry[id]?.trim()
  );

  const shownError = error || removeError;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await onSave(entry));
    setBusy(false);
  };

  return (
    <form
      onSubmit={(e) => void submit(e)}
      autoComplete="off"
      className="flex flex-col gap-3 px-4 pt-2 pb-4"
    >
      {service.isFound && (
        <p className="text-[11px] leading-snug text-zinc-500">
          Found through Docker. Nothing to fill in.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map((field) =>
          field.isToggle ? (
            <div key={field.id} className="flex items-center justify-between gap-3 sm:self-end">
              <span className="text-xs text-zinc-300">{field.label}</span>
              <div className="flex h-10 shrink-0 items-center">
                <ToggleSwitch
                  checked={entry[field.id] === 'true'}
                  onChange={(on) => change(field.id, on ? 'true' : '')}
                  ariaLabel={field.label}
                />
              </div>
            </div>
          ) : (
            <label
              key={field.id}
              htmlFor={`${formId}-${field.id}`}
              className={`flex flex-col gap-1.5 ${fields.length === 1 || (fields.length === 3 && (field.id === 'address' || field.label === 'App Key')) ? 'sm:col-span-2' : ''}`}
            >
              <span className="text-xs font-medium text-zinc-400">{field.label}</span>
              <span className="relative">
                <input
                  id={`${formId}-${field.id}`}
                  type={field.isSecret ? 'password' : 'text'}
                  name={`yotsuba-${service.id}-${field.id}`}
                  autoComplete={field.isSecret ? 'new-password' : 'off'}
                  autoCapitalize="none"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  value={entry[field.id] ?? ''}
                  onChange={(e) => change(field.id, e.target.value)}
                  placeholder={
                    entry[field.id] === null
                      ? 'Removed once you save'
                      : field.isSecret
                        ? secretPlaceholder(service.fields[field.id])
                        : field.placeholder
                  }
                  className={`${INPUT} ${canForget(field) ? 'pr-10' : ''}`}
                />
                {canForget(field) && (
                  <button
                    type="button"
                    onClick={() => change(field.id, null)}
                    title={`Remove ${field.label}`}
                    aria-label={`Remove ${field.label}`}
                    className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-zinc-400 transition-colors hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            </label>
          )
        )}
      </div>
      {!service.isFound && hint && (
        <p className="text-[11px] leading-snug text-zinc-500">{hint}</p>
      )}
      {shownError && (
        <p className="text-xs text-red-300" role="alert">
          {shownError}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <button
          type="submit"
          disabled={busy || !isComplete || (service.isFound && !isEdited)}
          className={`bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50 ${onRemove ? '' : 'col-span-2'}`}
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busy ? 'Checking' : service.isOn ? 'Save' : 'Add'}
        </button>
        {onRemove && (
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            aria-label={`Remove ${name}`}
            className="h-10 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
          >
            Remove
          </button>
        )}
      </div>
    </form>
  );
}
