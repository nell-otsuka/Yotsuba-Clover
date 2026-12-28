import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { FoundService, ServiceId } from '../../api/settingsApi';
import type { Services } from '../../hooks/useServices';
import { SERVICE_INFO } from './serviceInfo';

export const SERVICE_LIST_CLASS =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';

const BUTTON_CLASS =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50';

export const withoutScheme = (address: string) => address.replace(/^https?:\/\//, '');

interface FoundServicesProps {
  found: FoundService[] | null;
  save: Services['save'];
  onOpen: (id: ServiceId) => void;
  /** Opens it and goes there. */
  onSetUp: (id: ServiceId) => void;
}

/** Services that run nearby. The ones that need nothing else are added with one press. */
export function FoundServices({ found, save, onOpen, onSetUp }: FoundServicesProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<ServiceId, string>>>({});
  if (!found) {
    return (
      <p className="flex h-8 items-center gap-2 text-xs text-zinc-400" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Looking for services nearby
      </p>
    );
  }
  if (found.length === 0) return null;
  const ready = found.filter((service) => !service.needsMore);

  const add = async (services: FoundService[]) => {
    setIsAdding(true);
    for (const { id, address } of services) {
      const error = await save(id, { address });
      setErrors((shown) => ({ ...shown, [id]: error }));
      if (error) onOpen(id);
    }
    setIsAdding(false);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex h-8 items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-white">Found Nearby</h2>
        {ready.length > 1 && (
          <button
            type="button"
            disabled={isAdding}
            onClick={() => void add(ready)}
            className="bg-accent text-accent-fg inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold disabled:opacity-50"
          >
            {isAdding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Add All
          </button>
        )}
      </div>
      <div className={SERVICE_LIST_CLASS}>
        {found.map((service) => (
          <div key={service.id} className="flex h-16 items-center justify-between gap-3 px-4">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-zinc-100">
                {SERVICE_INFO[service.id].name}
              </p>
              <p
                role={errors[service.id] ? 'alert' : undefined}
                className={`mt-0.5 truncate text-[11px] ${errors[service.id] ? 'text-red-300' : 'text-zinc-500'}`}
              >
                {errors[service.id] || withoutScheme(service.address)}
              </p>
            </div>
            <button
              type="button"
              disabled={isAdding}
              onClick={() => (service.needsMore ? onSetUp(service.id) : void add([service]))}
              className={BUTTON_CLASS}
            >
              {service.needsMore ? 'Set Up' : 'Add'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
