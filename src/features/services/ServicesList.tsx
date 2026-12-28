import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, Loader2 } from 'lucide-react';
import type {
  GeneralSettings,
  ServiceEntry,
  ServiceId,
  ServiceState,
} from '../../api/settingsApi';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { useServices } from '../../hooks/useServices';
import { useSubtitleAccount } from '../../hooks/useSubtitleAccount';
import type { ServiceHealth } from '../../types';
import { AniListWay } from './AniListWay';
import { FoundServices, SERVICE_LIST_CLASS } from './FoundServices';
import { ServiceForm } from './ServiceForm';
import { SERVICE_INFO, SERVICE_ORDER, withoutScheme } from './serviceInfo';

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

/** Not a program of the host. */
const isOnline = (id: ServiceId) => id === 'anilist' || id === 'syncplay';

const scrollToService = (id: ServiceId) =>
  document.getElementById(`service-${id}`)?.scrollIntoView({ block: 'center' });

function getStatusDotClass(problem: string, isOn: boolean): string {
  if (problem) return 'bg-amber-400';
  return isOn ? 'bg-emerald-400' : 'bg-zinc-600';
}

interface ServiceListRowProps {
  id: ServiceId;
  service: ServiceState;
  problem: string;
  isOpen: boolean;
  foundAt?: string;
  removeError: string;
  settings: GeneralSettings;
  onUpdateSettings: (patch: Partial<GeneralSettings>) => void;
  onToggle: () => void;
  onSave: (entry: ServiceEntry) => Promise<string>;
  onRemove?: () => void;
}

function ServiceListRow({
  id,
  service,
  problem,
  isOpen,
  foundAt,
  removeError,
  settings,
  onUpdateSettings,
  onToggle,
  onSave,
  onRemove,
}: ServiceListRowProps) {
  const { name, use } = SERVICE_INFO[id];
  const address = service.fields.address;
  return (
    <div id={`service-${id}`}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="flex h-16 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-white/[0.03]"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${getStatusDotClass(problem, service.isOn)}`} />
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
            foundAt={foundAt}
            removeError={removeError}
            onSave={onSave}
            onRemove={onRemove}
          />
        </>
      )}
    </div>
  );
}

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

  if (loadError) {
    return (
      <p role="alert" className="text-xs text-red-300">
        {loadError}
      </p>
    );
  }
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

  const askRemove = (id: ServiceId) => {
    if (id === 'opensubtitles') {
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
      return;
    }
    const { name } = SERVICE_INFO[id];
    setQuestion({
      title: `Remove ${name}?`,
      message: `What needs it disappears for everyone.${isOnline(id) ? '' : ` ${name} itself stays as it is.`}`,
      confirmLabel: 'Remove',
      onConfirm: () => void removeAndClose(() => remove(id)),
    });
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

      <div className={SERVICE_LIST_CLASS}>
        {SERVICE_ORDER.map((id) => {
          const service = readService(id);
          if (!service) return null;
          const problem = service.isOn || id === 'opensubtitles' ? readProblem(id) : '';
          const canRemove = service.isOn && !service.isFound && id !== 'jellyfin';
          return (
            <ServiceListRow
              key={id}
              id={id}
              service={service}
              problem={problem}
              isOpen={openId === id}
              foundAt={found?.find((f) => f.id === id)?.address}
              removeError={removeError}
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              onToggle={() => {
                setRemoveError('');
                setOpenId((shown) => (shown === id ? null : id));
              }}
              onSave={async (entry) => {
                setRemoveError('');
                const error = await (id === 'opensubtitles'
                  ? saveOpenSubtitles(entry)
                  : save(id, entry));
                if (!error && id !== 'anilist') setOpenId(null);
                return error;
              }}
              onRemove={canRemove ? () => askRemove(id) : undefined}
            />
          );
        })}
      </div>

      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
