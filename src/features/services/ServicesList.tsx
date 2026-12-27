import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, Loader2 } from 'lucide-react';
import type {
  FoundService,
  GeneralSettings,
  ServiceEntry,
  ServiceId,
  ServiceState,
} from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { Services, useServices } from '../../hooks/useServices';
import { useSubtitleAccount } from '../../hooks/useSubtitleAccount';
import type { ServiceHealth } from '../../types';
import { AniListWay } from './AniListWay';
import { ServiceForm } from './ServiceForm';
import { SERVICE_INFO, SERVICE_ORDER } from './serviceInfo';

interface ServicesListProps {
  settings: GeneralSettings;
  onUpdateSettings: (patch: Partial<GeneralSettings>) => void;
  /** After a service was added, changed or removed. */
  onChanged: () => void;
  /** How each service that is on is doing, as on the System page. */
  health: ServiceHealth[];
  /** The service to show first. */
  openFirst?: ServiceId | null;
}

const LIST =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';
const BUTTON =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50';

/** Not a program of the host. */
const isOnline = (id: ServiceId) => id === 'anilist' || id === 'syncplay';

const scrollToService = (id: ServiceId) =>
  document.getElementById(`service-${id}`)?.scrollIntoView({ block: 'center' });

const withoutScheme = (address: string) => address.replace(/^https?:\/\//, '');

/** Every service this host can use. Used by the first setup and by Settings. */
export function ServicesList({
  settings,
  onUpdateSettings,
  onChanged,
  health,
  openFirst = null,
}: ServicesListProps) {
  const { services, found, loadError, save, remove } = useServices(onChanged);
  const [openId, setOpenId] = useState<ServiceId | null>(openFirst);
  const [removeError, setRemoveError] = useState('');
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const hasBazarr = Boolean(services?.find((s) => s.id === 'bazarr')?.isOn);
  const subtitles = useSubtitleAccount(hasBazarr);

  const isLoaded = services !== null;
  useEffect(() => {
    if (!isLoaded || !openFirst) return;
    setOpenId(openFirst);
    scrollToService(openFirst);
  }, [isLoaded, openFirst]);

  if (loadError) return <p className="text-xs text-red-300">{loadError}</p>;
  if (!services) {
    return <Loader2 className="mx-auto h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />;
  }

  /** The login is kept by Bazarr and only the key by Yotsuba, but that is nothing to know about. */
  const readService = (id: ServiceId): ServiceState | undefined => {
    const service = services.find((s) => s.id === id);
    if (id !== 'opensubtitles' || !service) return service;
    if (!hasBazarr) return undefined;
    const username = subtitles.account?.username ?? '';
    return {
      ...service,
      isOn: Boolean(username),
      fields: { ...service.fields, username, password: username && 'set' },
    };
  };

  const readProblem = (id: ServiceId) => {
    if (id === 'opensubtitles') {
      return subtitles.account?.status === 'wrong'
        ? 'Wrong username or password'
        : subtitles.loadError;
    }
    const state = health.find((s) => s.id === id);
    return state?.status === 'warning' ? state.detail : '';
  };

  const removeAndClose = async (work: () => Promise<string>) => {
    const error = await work();
    setRemoveError(error);
    if (!error) setOpenId(null);
  };

  const saveOpenSubtitles = async ({ username, password, apiKey }: ServiceEntry) => {
    const error = apiKey
      ? await save('opensubtitles', { apiKey })
      : apiKey === null
        ? await remove('opensubtitles')
        : '';
    const isSameLogin = !password && username === subtitles.account?.username;
    return error || isSameLogin ? error : subtitles.save(username ?? '', password ?? '');
  };

  const askRemoveOpenSubtitles = () =>
    setQuestion({
      title: 'Remove OpenSubtitles?',
      message: 'Bazarr stops looking for subtitles there. Subtitles you have stay.',
      confirmLabel: 'Remove',
      onConfirm: () =>
        void removeAndClose(async () => {
          const error = await subtitles.remove();
          const hasKey = services.find((s) => s.id === 'opensubtitles')?.fields.apiKey;
          return error || !hasKey ? error : remove('opensubtitles');
        }),
    });

  const askRemove = (id: ServiceId) => {
    if (id === 'opensubtitles') return askRemoveOpenSubtitles();
    const { name } = SERVICE_INFO[id];
    setQuestion({
      title: `Remove ${name}?`,
      message: `What needs it disappears for everyone.${isOnline(id) ? '' : ` ${name} itself stays as it is.`}`,
      confirmLabel: 'Remove',
      onConfirm: () => void removeAndClose(() => remove(id)),
    });
  };

  const open = (id: ServiceId) => {
    setRemoveError('');
    setOpenId((shown) => (shown === id ? null : id));
  };
  const setUp = (id: ServiceId) => {
    flushSync(() => {
      setRemoveError('');
      setOpenId(id);
    });
    scrollToService(id);
  };

  return (
    <div className="flex flex-col gap-5">
      <FoundServices found={found} save={save} onOpen={setOpenId} onSetUp={setUp} />

      <div className={LIST}>
        {SERVICE_ORDER.map((id) => {
          const service = readService(id);
          if (!service) return null;
          const { name, use } = SERVICE_INFO[id];
          const isOpen = openId === id;
          const address = service.fields.address;
          const problem = service.isOn || id === 'opensubtitles' ? readProblem(id) : '';
          return (
            <div key={id} id={`service-${id}`}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => open(id)}
                className="flex h-16 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-white/[0.03]"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    problem ? 'bg-amber-400' : service.isOn ? 'bg-emerald-400' : 'bg-zinc-600'
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate text-xs font-medium ${service.isOn ? 'text-zinc-100' : 'text-zinc-400'}`}
                  >
                    {name}
                    <span className="sr-only">{service.isOn ? ' On' : ' Off'}</span>
                  </span>
                  <span
                    className={`mt-0.5 block truncate text-[11px] ${problem ? 'text-amber-300' : 'text-zinc-500'}`}
                  >
                    {problem || use}
                  </span>
                </span>
                {service.isOn && address && (
                  <span className="hidden max-w-[45%] truncate text-[11px] text-zinc-500 sm:block">
                    {withoutScheme(address)}
                  </span>
                )}
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {isOpen && (
                <>
                  {id === 'anilist' && (
                    <AniListWay
                      settings={settings}
                      needsSecret={service.isOn && service.fields.password !== 'set'}
                      onUpdate={onUpdateSettings}
                    />
                  )}
                  <ServiceForm
                    key={`${service.isOn}`}
                    service={service}
                    foundAt={found?.find((f) => f.id === id)?.address}
                    removeError={removeError}
                    onSave={async (entry) => {
                      setRemoveError('');
                      const error = await (id === 'opensubtitles'
                        ? saveOpenSubtitles(entry)
                        : save(id, entry));
                      if (!error && id !== 'anilist') setOpenId(null);
                      return error;
                    }}
                    onRemove={
                      service.isOn && !service.isFound && id !== 'jellyfin'
                        ? () => askRemove(id)
                        : undefined
                    }
                  />
                </>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </div>
  );
}

interface FoundServicesProps {
  found: FoundService[] | null;
  save: Services['save'];
  onOpen: (id: ServiceId) => void;
  /** Opens it and goes there. */
  onSetUp: (id: ServiceId) => void;
}

/** Services that run nearby. The ones that need nothing else are added with one press. */
function FoundServices({ found, save, onOpen, onSetUp }: FoundServicesProps) {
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
      <div className={LIST}>
        {found.map((service) => (
          <div key={service.id} className="flex h-16 items-center justify-between gap-3 px-4">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-zinc-100">
                {SERVICE_INFO[service.id].name}
              </p>
              <p
                className={`mt-0.5 truncate text-[11px] ${errors[service.id] ? 'text-red-300' : 'text-zinc-500'}`}
              >
                {errors[service.id] || withoutScheme(service.address)}
              </p>
            </div>
            <button
              type="button"
              disabled={isAdding}
              onClick={() => (service.needsMore ? onSetUp(service.id) : void add([service]))}
              className={BUTTON}
            >
              {service.needsMore ? 'Set Up' : 'Add'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
